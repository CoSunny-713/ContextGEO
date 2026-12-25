import { Hono, type Context } from "hono";
import { z } from "zod";
import { brandRates, categoryInsights, isEngineId, compareTotals, DEFAULT_TIER_PLAN, detectCompetitors, isGenericTerm, isUsable, MEASUREMENT_SPEC, nameIdentity, RANKS, displayTitle, observe, pointsToPromotion, type InsightInput, type RankId } from "@geo/core";
import { randomToken, saltedHash, sha256Hex } from "./crypto";
import type { Env } from "./env";
import { normalizeDomainInput } from "./fetcher";
import { injectMeta, reportMeta } from "./og";
import { MailNotConfigured, type MailSender } from "./mail";
import { hitRateLimit, RATE_RULES, siteKey } from "./ratelimit";
import { parsePageInput, runReadiness } from "./readiness";
import { runScreening } from "./screening";
import { brandDiagnosis, categoryCitedSnippets, engineComparison, categoryDiagnosis, categoryTopQueries, scoreWindowSize, genericContext, identityOf, provisionalScore, rescoreCategory, rescoreCompany, scoreHistory, scoredDocsPassed, searchStoredAnswers, toStored, weeklyMentions } from "./scoring";
import { verifyTurnstile } from "./turnstile";
import { siteHasToken, VERIFY_FILE_PATH, VERIFY_META_NAME } from "./siteverify";
import { sourceGapForCompany } from "./sources";
import type { RunRequest } from "./engine";

export interface AppDeps {
  mail: MailSender;
  fetcher: typeof fetch;
  startMeasurement: (env: Env, req: RunRequest) => Promise<string>;
  budgetStatus: (env: Env) => Promise<unknown>;
  now?: () => number;
}

const SCREEN_CACHE_MS = 24 * 3600 * 1000;

/** 주장 범위 (레드팀 2-7): 화면·카드 첫머리에 "Claude API 기준"을 붙인다. 앱 답변이 아니다. */
const BASIS_LABEL = {
  engine: "Claude API",
  model: MEASUREMENT_SPEC.model,
  specVersion: MEASUREMENT_SPEC.version,
  // 검색 횟수를 밝힌다: '결과에 없음' 진단은 답변당 이 횟수의 검색 결과만 본 것이다 (2026-12-08 리서치 레드팀)
  text: `Claude API 기준 (웹 검색 답변당 최대 ${MEASUREMENT_SPEC.webSearchMaxUses}회) · AI 생성 답변 분석 · Claude 앱이나 다른 AI의 답변과 다를 수 있음`,
} as const;
const SITE_CHALLENGE_TTL_MS = 7 * 24 * 3600 * 1000;
const MAGIC_LINK_TTL_MS = 30 * 60 * 1000;

type C = Context<{ Bindings: Env }>;

/** 확인 링크·사이트 코드에 같이 둔, 요청한 사람이 고른 값 */
interface Pending { name: string | null; aliases_json: string | null; category_id: number | null; consent_marketing: number | null }

function clientIp(c: C): string | null {
  return c.req.header("cf-connecting-ip") ?? null;
}

function bearer(c: C): string | null {
  const h = c.req.header("authorization");
  const m = h ? /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(h) : null;
  return m ? m[1]! : null;
}

async function jsonBody(c: C): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return null;
  }
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

const RegisterBody = z.object({
  domain: z.string().max(253),
  name: z.string().trim().min(1).max(60),
  aliases: z.array(z.string().trim().min(2).max(60)).max(5).default([]),
  /** 없으면 카테고리 없이 등록 (브랜드 질문 진단과 기본기만) */
  categorySlug: z.string().max(60).nullish(),
  email: z.string().trim().toLowerCase().email().max(254),
  consentRequired: z.literal(true),
  consentMarketing: z.boolean().default(false),
  turnstileToken: z.string(),
});

const FactsBody = z.object({
  price: z.string().trim().min(1).max(300).optional(),
  target: z.string().trim().min(1).max(300).optional(),
  feature: z.string().trim().min(1).max(500).optional(),
});

const SiteStartBody = z.object({
  domain: z.string().max(253),
  name: z.string().trim().min(1).max(60),
  aliases: z.array(z.string().trim().min(2).max(60)).max(5).default([]),
  categorySlug: z.string().max(60).nullish(),
  consentRequired: z.literal(true),
  turnstileToken: z.string(),
});

/** 변경 기록 (전후 비교의 전제). 메모는 소유자만 본다 */
const CHANGE_KINDS = ["page", "price", "comparison", "outreach", "listing", "robots", "other"] as const;
const ChangeBody = z.object({
  changedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  kind: z.enum(CHANGE_KINDS),
  note: z.string().trim().min(1).max(300),
  url: z.string().trim().max(500).url().startsWith("https://").nullish(),
});
const MAX_CHANGES = 200;

/** 처방 상태. key = 처방 id 또는 "gap:<url>". "확인됨"은 저장하지 않고 화면이 기계 확인으로 계산한다 */
const PrescriptionBody = z.object({
  key: z.string().min(1).max(520).regex(/^[\x21-\x7e]+$/),
  status: z.enum(["todo", "doing", "done"]),
});
const MAX_PRESCRIPTION_KEYS = 200;

const IdentityBody = z.object({
  name: z.string().trim().min(1).max(60),
  aliases: z.array(z.string().trim().min(2).max(60)).max(5).default([]),
});

/** 이메일 도메인이 회사 도메인과 같거나 그 하위 도메인인가 (소유 확인, 레드팀 필수 4) */
export function emailMatchesDomain(email: string, domain: string): boolean {
  const at = email.lastIndexOf("@");
  if (at < 1) return false;
  const host = email.slice(at + 1).toLowerCase();
  return host === domain || host.endsWith(`.${domain}`);
}

/**
 * 이름·별칭 일반어 검사 (레드팀 2-4). 카테고리 이름·질문 문구에 있는 말은 거부.
 * 별칭은 답변 절반 이상에 나오는 말도 거부 (이름은 선두 서비스가 원래 자주 나오므로 빈도 검사 안 함).
 */
async function identityProblem(db: D1Database, categoryId: number | null, name: string, aliases: string[]): Promise<string | null> {
  const run = categoryId === null ? null : await db
    .prepare("SELECT id FROM measurement_runs WHERE category_id = ? AND tier = 'category' AND status = 'done' AND engine = 'claude' ORDER BY id DESC LIMIT 1")
    .bind(categoryId).first<{ id: number }>();
  const answers = run ? (await db.prepare("SELECT text FROM responses WHERE run_id = ?").bind(run.id).all<{ text: string }>()).results.map((r) => r.text) : [];
  const ctx = await genericContext(db, categoryId, answers);
  if (isGenericTerm(name, ctx, false)) return "generic_name";
  if (aliases.some((a) => isGenericTerm(a, ctx))) return "generic_alias";
  return null;
}

async function categoryIdFor(db: D1Database, slug: string | null | undefined): Promise<number | null | "unknown"> {
  if (!slug) return null;
  const cat = await db.prepare("SELECT id FROM categories WHERE slug = ?").bind(slug).first<{ id: number }>();
  return cat ? cat.id : "unknown";
}

export function createApp(deps: AppDeps) {
  const app = new Hono<{ Bindings: Env }>();
  const now = deps.now ?? (() => Date.now());

  // 보안 헤더 (P3-10). API는 JSON만 반환.
  app.use("/api/*", async (c, next) => {
    await next();
    c.header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "no-referrer");
    c.header("Cache-Control", "no-store");
  });

  app.onError((err, c) => {
    // 오류 내용(토큰·키 가능성)을 응답에 싣지 않는다
    console.error("unhandled", err.name);
    return c.json({ error: "internal_error" }, 500);
  });

  app.get("/api/health", (c) => c.json({ ok: true }));

  /** 서류 전형 (무료, AI 호출 0) */
  app.post("/api/screen", async (c) => {
    const body = (await jsonBody(c)) as { domain?: unknown; turnstileToken?: unknown; fresh?: unknown } | null;
    const d = normalizeDomainInput(body?.domain, c.env.SELF_DOMAIN);
    if (!d.ok) return c.json({ error: d.reason }, 400);
    // fresh: 사이트를 고친 뒤 캐시를 건너뛰고 다시 읽기 (첫 방문에서 고치면 바로 오르게, 11-30). AI 호출 없음.
    const fresh = body?.fresh === true;
    const ipHash = await saltedHash(clientIp(c) ?? "unknown", c.env.HASH_SALT);
    const rl = await hitRateLimit(c.env.DB, `screen:ip:${ipHash}`, RATE_RULES.screenPerIp, now());
    if (!rl.allowed) return c.json({ error: "rate_limited", retryAfterSec: rl.retryAfterSec }, 429);
    if (!(await verifyTurnstile(c.env.DB, c.env.TURNSTILE_SECRET, body?.turnstileToken, clientIp(c), deps.fetcher))) {
      return c.json({ error: "turnstile_failed" }, 403);
    }
    // 도메인 한도는 사람 확인을 통과한 요청만 센다. 먼저 세면 토큰 없는 요청 3번으로 남의 재확인을 1시간 막을 수 있었다 (리뷰 N2, 11-30)
    if (fresh) {
      const rd = await hitRateLimit(c.env.DB, `rescreen:domain:${d.domain}`, RATE_RULES.rescreenPerDomain, now());
      if (!rd.allowed) return c.json({ error: "rate_limited", retryAfterSec: rd.retryAfterSec }, 429);
    }
    const cached = await c.env.DB.prepare("SELECT passed, results_json, created_at FROM screenings WHERE domain = ? ORDER BY id DESC LIMIT 1")
      .bind(d.domain).first<{ passed: number; results_json: string; created_at: string }>();
    if (cached && !fresh && now() - Date.parse(`${cached.created_at}Z`) < SCREEN_CACHE_MS) {
      return c.json({ domain: d.domain, cached: true, ...JSON.parse(cached.results_json), provisional: provisionalScore(cached.results_json), aiSearch: await searchStoredAnswers(c.env.DB, d.domain) });
    }
    const company = await c.env.DB.prepare("SELECT id, domain, name, aliases_json, category_id, verified_at FROM companies WHERE domain = ?")
      .bind(d.domain).first<{ id: number; domain: string; name: string; aliases_json: string; category_id: number | null; verified_at: string | null }>();
    const who = company ? identityOf(company) : { name: d.domain.split(".")[0]!, aliases: [], domain: d.domain };
    const catOf = company?.category_id ?? null;
    const result = await runScreening(who, await categoryCitedSnippets(c.env.DB, catOf), deps.fetcher, await categoryTopQueries(c.env.DB, catOf));
    await c.env.DB.prepare("INSERT INTO screenings (domain, passed, results_json) VALUES (?, ?, ?)").bind(d.domain, result.passed, JSON.stringify(result)).run();
    // 등록된 회사면 점수도 바로 다시 계산 (기본기만 바뀜, AI 지표는 다음 측정).
    // 점수에 들어가는 항목 결과가 그대로면 건너뛴다: 익명 요청에서 재채점(CPU가 큰 작업)이 도는 횟수를 줄인다 (리뷰 H4)
    if (company && (!cached || scoredDocsPassed(cached.results_json) !== scoredDocsPassed(JSON.stringify(result)))) await rescoreCompany(c.env.DB, company.id);
    return c.json({ cached: false, previousPassed: cached ? cached.passed : null, ...result, provisional: provisionalScore(result.passed), aiSearch: await searchStoredAnswers(c.env.DB, d.domain) });
  });

  /** AI 비서 점검: 여러 쪽에서 다섯 가지 읽기 + 상품·요금 페이지 읽히기 + 입구 신호 (무료, AI 호출 0, 저장 안 함, 점수와 무관) */
  app.post("/api/readiness", async (c) => {
    const body = (await jsonBody(c)) as { url?: unknown; kind?: unknown; turnstileToken?: unknown } | null;
    const input = parsePageInput(body?.url, c.env.SELF_DOMAIN);
    if (!input.ok) return c.json({ error: input.reason }, 400);
    const kind = body?.kind;
    // kind는 안 보내도 된다: 방문자는 종류를 고르지 않고, 사이트를 보고 짐작한다 (사용자 결정 2026-12-25)
    if (kind !== undefined && kind !== "shop" && kind !== "service") return c.json({ error: "invalid_input" }, 400);
    const ipHash = await saltedHash(clientIp(c) ?? "unknown", c.env.HASH_SALT);
    const rl = await hitRateLimit(c.env.DB, `screen:ip:${ipHash}`, RATE_RULES.screenPerIp, now());
    if (!rl.allowed) return c.json({ error: "rate_limited", retryAfterSec: rl.retryAfterSec }, 429);
    if (!(await verifyTurnstile(c.env.DB, c.env.TURNSTILE_SECRET, body?.turnstileToken, clientIp(c), deps.fetcher))) return c.json({ error: "turnstile_failed" }, 403);
    const rs = await hitRateLimit(c.env.DB, `readiness:site:${siteKey(input.domain)}`, RATE_RULES.readinessPerSite, now());
    if (!rs.allowed) return c.json({ error: "rate_limited", retryAfterSec: rs.retryAfterSec }, 429);
    return c.json(await runReadiness(input, kind, deps.fetcher));
  });

  /** 회사 등록 → 같은 도메인 이메일로 매직 링크 */
  app.post("/api/companies", async (c) => {
    const parsed = RegisterBody.safeParse(await jsonBody(c));
    if (!parsed.success) return c.json({ error: "invalid_input", fields: parsed.error.issues.map((i) => i.path.join(".")) }, 400);
    const b = parsed.data;
    const d = normalizeDomainInput(b.domain, c.env.SELF_DOMAIN);
    if (!d.ok) return c.json({ error: d.reason }, 400);
    if (!emailMatchesDomain(b.email, d.domain)) return c.json({ error: "email_domain_mismatch" }, 400);
    const ipHash = await saltedHash(clientIp(c) ?? "unknown", c.env.HASH_SALT);
    const rl = await hitRateLimit(c.env.DB, `register:ip:${ipHash}`, RATE_RULES.registerPerIp, now());
    if (!rl.allowed) return c.json({ error: "rate_limited", retryAfterSec: rl.retryAfterSec }, 429);
    if (!(await verifyTurnstile(c.env.DB, c.env.TURNSTILE_SECRET, b.turnstileToken, clientIp(c), deps.fetcher))) return c.json({ error: "turnstile_failed" }, 403);
    const catId = await categoryIdFor(c.env.DB, b.categorySlug);
    if (catId === "unknown") return c.json({ error: "unknown_category" }, 400);
    const problem = await identityProblem(c.env.DB, catId, b.name, b.aliases);
    if (problem) return c.json({ error: problem }, 400);

    const existing = await c.env.DB.prepare("SELECT id, verified_at FROM companies WHERE domain = ?").bind(d.domain).first<{ id: number; verified_at: string | null }>();
    let companyId: number;
    if (existing) {
      companyId = existing.id; // 이미 확인된 회사도 같은 도메인 메일이면 새 관리 링크 발급 가능
    } else {
      const row = await c.env.DB
        .prepare("INSERT INTO companies (domain, name, aliases_json, category_id, consent_required_at, consent_marketing) VALUES (?, ?, ?, ?, datetime('now'), ?) RETURNING id")
        .bind(d.domain, b.name, JSON.stringify(b.aliases), catId, b.consentMarketing ? 1 : 0)
        .first<{ id: number }>();
      companyId = row!.id;
    }
    const token = randomToken();
    await c.env.DB.prepare("INSERT INTO magic_links (token_hash, company_id, email, expires_at, name, aliases_json, category_id, consent_marketing) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(await sha256Hex(token), companyId, b.email, now() + MAGIC_LINK_TTL_MS, b.name, JSON.stringify(b.aliases), catId, b.consentMarketing ? 1 : 0).run();
    const origin = new URL(c.req.url).origin;
    try {
      // 토큰은 URL fragment(#)에 → 서버 로그·Referer에 남지 않음
      await deps.mail.sendMagicLink(b.email, `${origin}/verify#${token}`);
    } catch (e) {
      await c.env.DB.prepare("DELETE FROM magic_links WHERE token_hash = ?").bind(await sha256Hex(token)).run();
      return c.json({ error: e instanceof MailNotConfigured ? "mail_not_configured" : "mail_failed" }, 503);
    }
    return c.json({ status: "verification_sent" }, 202);
  });

  /** 매직 링크 확인 → 관리 토큰 1회 발급 (POST: 링크 미리보기 봇이 토큰을 소모하지 않게) */
  app.post("/api/verify", async (c) => {
    const body = (await jsonBody(c)) as { token?: unknown } | null;
    if (typeof body?.token !== "string" || body.token.length < 20 || body.token.length > 200) return c.json({ error: "invalid_token" }, 400);
    const hash = await sha256Hex(body.token);
    const link = await c.env.DB.prepare("SELECT company_id, email, expires_at, used_at, name, aliases_json, category_id, consent_marketing FROM magic_links WHERE token_hash = ?")
      .bind(hash).first<{ company_id: number; email: string; expires_at: number; used_at: number | null } & Pending>();
    if (!link || link.used_at !== null || link.expires_at < now()) return c.json({ error: "invalid_token" }, 400);
    const used = await c.env.DB.prepare("UPDATE magic_links SET used_at = ? WHERE token_hash = ? AND used_at IS NULL").bind(now(), hash).run();
    if (!used.meta.changes) return c.json({ error: "invalid_token" }, 400);
    const manageToken = randomToken();
    const first = await claimFirstVerification(c.env.DB, link.company_id, link);
    await c.env.DB.prepare("UPDATE companies SET owner_email = ?, manage_token_hash = ? WHERE id = ?")
      .bind(link.email, await sha256Hex(manageToken), link.company_id).run();
    if (first) await rescoreCompany(c.env.DB, link.company_id);
    const co = await c.env.DB.prepare("SELECT domain FROM companies WHERE id = ?").bind(link.company_id).first<{ domain: string }>();
    const diagnosisStarted = first ? await startBrandDiagnosis(c, link.company_id) : false;
    return c.json({ manageToken, domain: co?.domain, diagnosisStarted });
  });

  /**
   * 사이트 토큰 소유 확인 ① 시작: 토큰 발급 (공개값, 사이트에 올려야 의미가 있음). 이메일 없이 가능.
   * 토큰 원문은 DB에 저장하지 않고 해시만 저장 → 확인 단계에서 사용자가 다시 보낸다.
   */
  app.post("/api/companies/site-verification", async (c) => {
    const parsed = SiteStartBody.safeParse(await jsonBody(c));
    if (!parsed.success) return c.json({ error: "invalid_input", fields: parsed.error.issues.map((i) => i.path.join(".")) }, 400);
    const b = parsed.data;
    const d = normalizeDomainInput(b.domain, c.env.SELF_DOMAIN);
    if (!d.ok) return c.json({ error: d.reason }, 400);
    const ipHash = await saltedHash(clientIp(c) ?? "unknown", c.env.HASH_SALT);
    const rl = await hitRateLimit(c.env.DB, `register:ip:${ipHash}`, RATE_RULES.registerPerIp, now());
    if (!rl.allowed) return c.json({ error: "rate_limited", retryAfterSec: rl.retryAfterSec }, 429);
    if (!(await verifyTurnstile(c.env.DB, c.env.TURNSTILE_SECRET, b.turnstileToken, clientIp(c), deps.fetcher))) return c.json({ error: "turnstile_failed" }, 403);
    const catId = await categoryIdFor(c.env.DB, b.categorySlug);
    if (catId === "unknown") return c.json({ error: "unknown_category" }, 400);
    const problem = await identityProblem(c.env.DB, catId, b.name, b.aliases);
    if (problem) return c.json({ error: problem }, 400);
    let co = await c.env.DB.prepare("SELECT id FROM companies WHERE domain = ?").bind(d.domain).first<{ id: number }>();
    if (!co) {
      co = await c.env.DB
        .prepare("INSERT INTO companies (domain, name, aliases_json, category_id, consent_required_at) VALUES (?, ?, ?, ?, datetime('now')) RETURNING id")
        .bind(d.domain, b.name, JSON.stringify(b.aliases), catId).first<{ id: number }>();
    }
    const token = `cgv-${randomToken(18)}`;
    await c.env.DB.prepare("INSERT INTO site_challenges (token_hash, company_id, expires_at, name, aliases_json, category_id) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(await sha256Hex(token), co!.id, now() + SITE_CHALLENGE_TTL_MS, b.name, JSON.stringify(b.aliases), catId).run();
    return c.json({
      token,
      expiresInDays: 7,
      meta: `<meta name="${VERIFY_META_NAME}" content="${token}">`,
      file: { path: VERIFY_FILE_PATH, url: `https://${d.domain}${VERIFY_FILE_PATH}`, content: token },
    }, 201);
  });

  /** 사이트 토큰 소유 확인 ② 확인: 사이트에서 토큰을 찾으면 관리 토큰 발급. 도메인당 시간 10회. */
  app.post("/api/companies/site-verification/check", async (c) => {
    const body = (await jsonBody(c)) as { domain?: unknown; token?: unknown } | null;
    const d = normalizeDomainInput(body?.domain, c.env.SELF_DOMAIN);
    if (!d.ok) return c.json({ error: d.reason }, 400);
    if (typeof body?.token !== "string" || !/^cgv-[A-Za-z0-9_-]{20,40}$/.test(body.token)) return c.json({ error: "invalid_token" }, 400);
    const rl = await hitRateLimit(c.env.DB, `siteverify:domain:${d.domain}`, RATE_RULES.siteVerifyPerDomain, now());
    if (!rl.allowed) return c.json({ error: "rate_limited", retryAfterSec: rl.retryAfterSec }, 429);
    const hash = await sha256Hex(body.token);
    const ch = await c.env.DB
      .prepare("SELECT s.company_id, s.expires_at, s.used_at, s.name, s.aliases_json, s.category_id FROM site_challenges s JOIN companies co ON co.id = s.company_id WHERE s.token_hash = ? AND co.domain = ?")
      .bind(hash, d.domain).first<{ company_id: number; expires_at: number; used_at: number | null } & Omit<Pending, "consent_marketing">>();
    if (!ch || ch.used_at !== null || ch.expires_at < now()) return c.json({ error: "invalid_token" }, 400);
    const where = await siteHasToken(d.domain, body.token, deps.fetcher);
    if (!where) return c.json({ error: "token_not_found_on_site", meta: VERIFY_META_NAME, file: VERIFY_FILE_PATH }, 409);
    const used = await c.env.DB.prepare("UPDATE site_challenges SET used_at = ? WHERE token_hash = ? AND used_at IS NULL").bind(now(), hash).run();
    if (!used.meta.changes) return c.json({ error: "invalid_token" }, 400);
    const manageToken = randomToken();
    // 사이트 방법엔 메일 주소가 없으므로 결과 메일 동의는 끈 채로 시작한다
    const first = await claimFirstVerification(c.env.DB, ch.company_id, { ...ch, consent_marketing: 0 });
    await c.env.DB.prepare("UPDATE companies SET manage_token_hash = ? WHERE id = ?")
      .bind(await sha256Hex(manageToken), ch.company_id).run();
    if (first) await rescoreCompany(c.env.DB, ch.company_id);
    const diagnosisStarted = first ? await startBrandDiagnosis(c, ch.company_id) : false;
    return c.json({ manageToken, method: where, domain: d.domain, diagnosisStarted });
  });

  /**
   * 첫 소유 확인. 회사 이름·별칭·업종·결과 메일 동의를 "확인을 마친 사람이 고른 값"으로 바꾼다.
   * 남이 등록만 해 둔 도메인이면 그 사람이 고른 값이 진짜 주인 확인 뒤에도 남던 문제를 막는다 (리뷰 H1·N1, 11-30).
   * 이름 검사는 요청 시점에 이미 통과했다.
   * 첫 확인 여부는 이 UPDATE가 바꾼 행 수로 정한다: 동시에 두 확인이 들어와도 이름 진단은 한 번만 시작된다 (리뷰 L2).
   */
  async function claimFirstVerification(db: D1Database, companyId: number, p: Pending): Promise<boolean> {
    const r = p.name
      ? await db
        .prepare("UPDATE companies SET verified_at = datetime('now'), name = ?, aliases_json = ?, category_id = ?, consent_marketing = ? WHERE id = ? AND verified_at IS NULL")
        .bind(p.name, p.aliases_json ?? "[]", p.category_id, p.consent_marketing ? 1 : 0, companyId).run()
      // 0004 이전에 만든 링크(값이 없음): 확인만 하고, 결과 메일 동의는 끈다
      : await db.prepare("UPDATE companies SET verified_at = datetime('now'), consent_marketing = 0 WHERE id = ? AND verified_at IS NULL").bind(companyId).run();
    return (r.meta.changes ?? 0) > 0;
  }

  /**
   * 소유 확인 직후 브랜드 질문 3개 (진단). 카테고리가 없어도 돈다 → 등록 후 몇 분 안에 "이름으로 물으면 우리 사이트를 찾나"가 보인다.
   * 소유 확인을 거쳐야만 돌므로 남의 도메인으로 비용을 쓰게 할 수 없다. 예산 상한은 Workflow 안에서.
   */
  async function startBrandDiagnosis(c: C, companyId: number): Promise<boolean> {
    if (!DEFAULT_TIER_PLAN.tiers.brand.triggers.includes("on_register")) return false;
    const co = await c.env.DB.prepare("SELECT domain, category_id FROM companies WHERE id = ?").bind(companyId).first<{ domain: string; category_id: number | null }>();
    if (!co || !(await brandAllowed(c, co.domain))) return false;
    await deps.startMeasurement(c.env, { tier: "brand", trigger: "on_register", categoryId: co.category_id, companyId });
    return true;
  }

  /** 이름 질문(유료) 시작 한도: 사이트당 주 3회. 회사를 지우고 다시 등록해도 기록은 남는다 (리뷰 H3) */
  async function brandAllowed(c: C, domain: string): Promise<boolean> {
    return (await hitRateLimit(c.env.DB, `brand:site:${siteKey(domain)}`, RATE_RULES.brandPerSite, now())).allowed;
  }

  async function ownerCompany(c: C) {
    const t = bearer(c);
    if (!t) return null;
    return c.env.DB.prepare("SELECT id, domain, name, aliases_json, category_id, verified_at FROM companies WHERE manage_token_hash = ? AND verified_at IS NOT NULL")
      .bind(await sha256Hex(t))
      .first<{ id: number; domain: string; name: string; aliases_json: string; category_id: number | null; verified_at: string }>();
  }

  /** 소유 확인 후 이름·별칭 다시 정하기 (레드팀 2-4: 처음 등록한 사람이 넣은 값이 그대로 남지 않게). 점수 즉시 갱신. */
  app.post("/api/manage/identity", async (c) => {
    const co = await ownerCompany(c);
    if (!co) return c.json({ error: "unauthorized" }, 401);
    const parsed = IdentityBody.safeParse(await jsonBody(c));
    if (!parsed.success) return c.json({ error: "invalid_input" }, 400);
    const problem = await identityProblem(c.env.DB, co.category_id, parsed.data.name, parsed.data.aliases);
    if (problem) return c.json({ error: problem }, 400);
    await c.env.DB.prepare("UPDATE companies SET name = ?, aliases_json = ? WHERE id = ?").bind(parsed.data.name, JSON.stringify(parsed.data.aliases), co.id).run();
    const score = await rescoreCompany(c.env.DB, co.id);
    return c.json({ ok: true, total: score?.total ?? null });
  });

  /** 매주 결과 메일 받기 켜기/끄기 (메일 링크로 소유 확인한 주소로 감) */
  app.post("/api/manage/mail", async (c) => {
    const co = await ownerCompany(c);
    if (!co) return c.json({ error: "unauthorized" }, 401);
    const body = (await jsonBody(c)) as { weekly?: unknown } | null;
    if (typeof body?.weekly !== "boolean") return c.json({ error: "invalid_input" }, 400);
    await c.env.DB.prepare("UPDATE companies SET consent_marketing = ? WHERE id = ?").bind(body.weekly ? 1 : 0, co.id).run();
    const row = await c.env.DB.prepare("SELECT owner_email FROM companies WHERE id = ?").bind(co.id).first<{ owner_email: string | null }>();
    // 주소 자체는 돌려주지 않는다. 있는지만
    return c.json({ ok: true, weekly: body.weekly, hasEmail: !!row?.owner_email });
  });

  /** 정확도 정답 등록. 처음 등록하면 브랜드 질문 1회 (on_register) */
  app.post("/api/manage/facts", async (c) => {
    const co = await ownerCompany(c);
    if (!co) return c.json({ error: "unauthorized" }, 401);
    const parsed = FactsBody.safeParse(await jsonBody(c));
    if (!parsed.success) return c.json({ error: "invalid_input" }, 400);
    const before = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM company_facts WHERE company_id = ?").bind(co.id).first<{ n: number }>();
    for (const [field, value] of Object.entries(parsed.data)) {
      if (value === undefined) continue;
      await c.env.DB.prepare("INSERT INTO company_facts (company_id, field, value) VALUES (?, ?, ?) ON CONFLICT(company_id, field) DO UPDATE SET value = excluded.value")
        .bind(co.id, field, value).run();
    }
    let measurement: string | null = null;
    if ((before?.n ?? 0) === 0 && DEFAULT_TIER_PLAN.tiers.brand.triggers.includes("on_register") && (await brandAllowed(c, co.domain))) {
      measurement = await deps.startMeasurement(c.env, { tier: "brand", trigger: "on_register", categoryId: co.category_id, companyId: co.id });
    }
    return c.json({ ok: true, measurementStarted: measurement !== null });
  });

  /** 서류 다시 검사: 캐시 무시, 회사당 1시간 3회, AI 호출 0 → 점수 즉시 갱신 */
  app.post("/api/manage/recheck-docs", async (c) => {
    const co = await ownerCompany(c);
    if (!co) return c.json({ error: "unauthorized" }, 401);
    const rl = await hitRateLimit(c.env.DB, `recheck:company:${co.id}`, RATE_RULES.recheckPerCompany, now());
    if (!rl.allowed) return c.json({ error: "rate_limited", retryAfterSec: rl.retryAfterSec }, 429);
    const prev = await c.env.DB.prepare("SELECT passed FROM screenings WHERE domain = ? ORDER BY id DESC LIMIT 1").bind(co.domain).first<{ passed: number }>();
    const result = await runScreening(identityOf(co), await categoryCitedSnippets(c.env.DB, co.category_id), deps.fetcher, await categoryTopQueries(c.env.DB, co.category_id));
    await c.env.DB.prepare("INSERT INTO screenings (domain, passed, results_json) VALUES (?, ?, ?)").bind(co.domain, result.passed, JSON.stringify(result)).run();
    const score = await rescoreCompany(c.env.DB, co.id);
    return c.json({ screening: { ...result, previousPassed: prev?.passed ?? null }, total: score?.total ?? null });
  });

  /** 정확도 다시 묻기: 회사당 주 1회, 예산 카운터는 Workflow 안에서 */
  app.post("/api/manage/accuracy", async (c) => {
    const co = await ownerCompany(c);
    if (!co) return c.json({ error: "unauthorized" }, 401);
    // 회사 id 대신 도메인으로 센다: 지우고 다시 등록하면 새 id라 한도가 다시 열렸다 (리뷰 L3)
    const rl = await hitRateLimit(c.env.DB, `accuracy:domain:${co.domain}`, RATE_RULES.accuracyPerCompany, now());
    if (!rl.allowed) return c.json({ error: "rate_limited", retryAfterSec: rl.retryAfterSec }, 429);
    if (!(await brandAllowed(c, co.domain))) return c.json({ error: "rate_limited", retryAfterSec: RATE_RULES.brandPerSite.windowSec }, 429);
    const id = await deps.startMeasurement(c.env, { tier: "brand", trigger: "on_owner_request", categoryId: co.category_id, companyId: co.id });
    return c.json({ queued: true, id }, 202);
  });

  /** 변경 기록 목록 (소유자: 메모 포함) */
  app.get("/api/manage/changes", async (c) => {
    const co = await ownerCompany(c);
    if (!co) return c.json({ error: "unauthorized" }, 401);
    const { results } = await c.env.DB.prepare("SELECT id, changed_on, kind, note, url FROM company_changes WHERE company_id = ? ORDER BY changed_on DESC, id DESC")
      .bind(co.id).all<{ id: number; changed_on: string; kind: string; note: string; url: string | null }>();
    return c.json({ changes: results.map((r) => ({ id: r.id, changedOn: r.changed_on, kind: r.kind, note: r.note, url: r.url })) });
  });

  /** 변경 기록 추가. 날짜는 오늘(UTC 기준 +1일 여유)보다 뒤일 수 없다 */
  app.post("/api/manage/changes", async (c) => {
    const co = await ownerCompany(c);
    if (!co) return c.json({ error: "unauthorized" }, 401);
    const parsed = ChangeBody.safeParse(await jsonBody(c));
    if (!parsed.success) return c.json({ error: "invalid_input" }, 400);
    const day = new Date(`${parsed.data.changedOn}T00:00:00Z`);
    if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== parsed.data.changedOn || day.getTime() > now() + 86400_000) return c.json({ error: "invalid_date" }, 400);
    const count = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM company_changes WHERE company_id = ?").bind(co.id).first<{ n: number }>();
    if ((count?.n ?? 0) >= MAX_CHANGES) return c.json({ error: "too_many" }, 400);
    const row = await c.env.DB.prepare("INSERT INTO company_changes (company_id, changed_on, kind, note, url) VALUES (?, ?, ?, ?, ?) RETURNING id")
      .bind(co.id, parsed.data.changedOn, parsed.data.kind, parsed.data.note, parsed.data.url ?? null).first<{ id: number }>();
    return c.json({ ok: true, id: row!.id });
  });

  app.post("/api/manage/changes/delete", async (c) => {
    const co = await ownerCompany(c);
    if (!co) return c.json({ error: "unauthorized" }, 401);
    const body = (await jsonBody(c)) as { id?: unknown } | null;
    if (typeof body?.id !== "number" || !Number.isInteger(body.id)) return c.json({ error: "invalid_input" }, 400);
    const r = await c.env.DB.prepare("DELETE FROM company_changes WHERE id = ? AND company_id = ?").bind(body.id, co.id).run();
    return c.json({ ok: true, deleted: r.meta.changes ?? 0 });
  });

  /** 처방 상태 바꾸기 (할 일 / 하는 중 / 했어요) */
  app.post("/api/manage/prescriptions", async (c) => {
    const co = await ownerCompany(c);
    if (!co) return c.json({ error: "unauthorized" }, 401);
    const parsed = PrescriptionBody.safeParse(await jsonBody(c));
    if (!parsed.success) return c.json({ error: "invalid_input" }, 400);
    const exists = await c.env.DB.prepare("SELECT 1 AS x FROM prescription_status WHERE company_id = ? AND key = ?").bind(co.id, parsed.data.key).first();
    if (!exists) {
      const count = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM prescription_status WHERE company_id = ?").bind(co.id).first<{ n: number }>();
      if ((count?.n ?? 0) >= MAX_PRESCRIPTION_KEYS) return c.json({ error: "too_many" }, 400);
    }
    await c.env.DB.prepare("INSERT INTO prescription_status (company_id, key, status) VALUES (?, ?, ?) ON CONFLICT(company_id, key) DO UPDATE SET status = excluded.status, updated_at = datetime('now')")
      .bind(co.id, parsed.data.key, parsed.data.status).run();
    return c.json({ ok: true });
  });

  /** 내 회사 정보·이메일 전부 삭제 (레드팀 필수 6) */
  app.post("/api/manage/delete", async (c) => {
    const co = await ownerCompany(c);
    if (!co) return c.json({ error: "unauthorized" }, 401);
    const db = c.env.DB;
    await db.batch([
      db.prepare("DELETE FROM judgements WHERE response_id IN (SELECT r.id FROM responses r JOIN measurement_runs m ON m.id = r.run_id WHERE m.company_id = ?)").bind(co.id),
      db.prepare("DELETE FROM responses WHERE run_id IN (SELECT id FROM measurement_runs WHERE company_id = ?)").bind(co.id),
      db.prepare("DELETE FROM measurement_runs WHERE company_id = ?").bind(co.id),
      db.prepare("DELETE FROM scores WHERE company_id = ?").bind(co.id),
      db.prepare("DELETE FROM company_facts WHERE company_id = ?").bind(co.id),
      db.prepare("DELETE FROM company_changes WHERE company_id = ?").bind(co.id),
      db.prepare("DELETE FROM prescription_status WHERE company_id = ?").bind(co.id),
      db.prepare("DELETE FROM magic_links WHERE company_id = ?").bind(co.id),
      db.prepare("DELETE FROM site_challenges WHERE company_id = ?").bind(co.id),
      db.prepare("DELETE FROM screenings WHERE domain = ?").bind(co.domain),
      db.prepare("DELETE FROM companies WHERE id = ?").bind(co.id),
    ]);
    return c.json({ deleted: true });
  });

  /** 공개 점수. 소유 확인 전 회사는 실명을 내보내지 않는다 (레드팀 P2, P3-8). */
  app.get("/api/companies/:domain/score", async (c) => {
    const d = normalizeDomainInput(c.req.param("domain"), c.env.SELF_DOMAIN);
    if (!d.ok) return c.json({ error: d.reason }, 400);
    const co = await c.env.DB.prepare("SELECT id, name, verified_at FROM companies WHERE domain = ?").bind(d.domain).first<{ id: number; name: string; verified_at: string | null }>();
    if (!co) return c.json({ error: "not_found" }, 404);
    const s = await c.env.DB.prepare("SELECT total, ci_low, ci_high, rank, badge, sample_size, metrics_json, spec_version, computed_at FROM scores WHERE company_id = ? ORDER BY id DESC LIMIT 1")
      .bind(co.id).first<{ total: number; ci_low: number; ci_high: number; rank: RankId; badge: string | null; sample_size: number; metrics_json: string; spec_version: string; computed_at: string }>();
    if (!s) return c.json({ error: "not_scored_yet" }, 404);
    const metrics = JSON.parse(s.metrics_json);
    return c.json({
      domain: d.domain,
      name: co.verified_at ? co.name : null,
      total: s.total,
      range: { low: s.ci_low, high: s.ci_high },
      rank: s.rank,
      rankName: RANKS.find((r) => r.id === s.rank)?.name,
      accuracyUnverified: metrics.accuracy.pending === true,
      accuracyNote: "정확도는 총점에 넣지 않고 'AI가 틀리게 말한 것 N건'으로 따로 보여줌 (배점 s2)",
      title: displayTitle({ discoveryZero: metrics.discovery.k === 0, docsPassed: metrics.docs.k, rank: s.rank }),
      badge: s.badge,
      pointsToPromotion: pointsToPromotion(s.rank, s.total),
      sampleSize: s.sample_size,
      metrics,
      label: BASIS_LABEL.text,
      specVersion: s.spec_version,
      computedAt: s.computed_at,
    });
  });

  /**
   * 공개 리포트: 점수 + 이번 주(최신) 카테고리 측정의 질문별 등장/추천 + 답변 원문 + 최신 서류 결과.
   * AI 답변은 텍스트 그대로 내려주고, 화면이 텍스트로만 렌더링한다. citation은 https만.
   */
  app.get("/api/companies/:domain/report", async (c) => {
    const d = normalizeDomainInput(c.req.param("domain"), c.env.SELF_DOMAIN);
    if (!d.ok) return c.json({ error: d.reason }, 400);
    const co = await c.env.DB.prepare("SELECT id, domain, name, aliases_json, category_id, verified_at FROM companies WHERE domain = ?")
      .bind(d.domain).first<{ id: number; domain: string; name: string; aliases_json: string; category_id: number | null; verified_at: string | null }>();
    const screening = await c.env.DB.prepare("SELECT results_json, created_at FROM screenings WHERE domain = ? ORDER BY id DESC LIMIT 1")
      .bind(d.domain).first<{ results_json: string; created_at: string }>();
    if (!co) {
      if (!screening) return c.json({ error: "not_found" }, 404);
      const sc = JSON.parse(screening.results_json) as { passed: number };
      return c.json({ domain: d.domain, registered: false, screening: sc, provisional: provisionalScore(screening.results_json), aiSearch: await searchStoredAnswers(c.env.DB, d.domain), checkedAt: screening.created_at, basis: BASIS_LABEL });
    }
    const cat = co.category_id === null ? null : await c.env.DB.prepare("SELECT slug, name FROM categories WHERE id = ?").bind(co.category_id).first<{ slug: string; name: string }>();
    const run = co.category_id === null ? null : await c.env.DB
      .prepare("SELECT id, finished_at, model FROM measurement_runs WHERE category_id = ? AND tier = 'category' AND status = 'done' AND engine = 'claude' ORDER BY id DESC LIMIT 1")
      .bind(co.category_id).first<{ id: number; finished_at: string; model: string }>();
    type Row = { prompt_id: number; prompt_text: string; repetition: number; text: string; citations_json: string; search_json: string | null; stop_reason: string | null; recommended_json: string | null };
    const rows: Row[] = run ? (await c.env.DB
      .prepare(`SELECT r.prompt_id, r.prompt_text, r.repetition, r.text, r.citations_json, r.search_json, r.stop_reason, j.recommended_json
                FROM responses r LEFT JOIN judgements j ON j.response_id = r.id WHERE r.run_id = ? ORDER BY r.prompt_id, r.repetition`)
      .bind(run.id).all<Row>()).results : [];
    const stored = rows.map(toStored);
    const who = identityOf(co, await genericContext(c.env.DB, co.category_id, stored.map((x) => x.text)));
    const byPrompt = new Map<number, { prompt: string; runs: Array<{ mentioned: boolean; recommended: boolean; usable: boolean }> }>();
    let answers: Array<{ prompt: string; repetition: number; text: string; citations: Array<{ url: string; title?: string }>; mentioned: boolean; recommended: boolean; usable: boolean; queries: string[] }> = [];
    const insightRows: InsightInput[] = [];
    rows.forEach((r, i) => {
      const st = stored[i]!;
      const o = observe(st, who);
      const usable = isUsable(st);
      if (usable) insightRows.push({ prompt: r.prompt_text, text: r.text, citationUrls: st.citationUrls, recommended: st.recommended });
      const entry = byPrompt.get(r.prompt_id) ?? { prompt: r.prompt_text, runs: [] };
      entry.runs.push({ mentioned: o.mentioned, recommended: o.recommended, usable });
      byPrompt.set(r.prompt_id, entry);
      const cites = (JSON.parse(r.citations_json) as Array<{ url: string; title?: string }>).filter((x) => typeof x.url === "string" && x.url.startsWith("https://")).map((x) => ({ url: x.url, title: x.title }));
      answers.push({ prompt: r.prompt_text, repetition: r.repetition, text: r.text, citations: cites, mentioned: o.mentioned, recommended: o.recommended, usable, queries: st.search?.queries ?? [] });
    });
    const prompts = [...byPrompt.values()];
    // 등장한 답변을 먼저 보여준다
    answers = [...answers.filter((a) => a.mentioned), ...answers.filter((a) => !a.mentioned)];
    const diagnosis = run ? await categoryDiagnosis(c.env.DB, run.id, who) : null;
    // 경쟁사 등장률: 진단과 같은 이번 주 측정, 같은 규칙. 우리도 같은 표에 (설계 문서 4장 4번)
    const usableRows = stored.filter(isUsable);
    const competitorNames = detectCompetitors(usableRows, who);
    const competitors = run ? brandRates(usableRows, who, competitorNames.map((n) => nameIdentity(n))).map((b) => ({
      name: b.ours ? (co.verified_at ? co.name : co.domain) : b.name,
      ours: b.ours,
      k: b.mentioned.k,
      n: b.mentioned.n,
      range: { low: b.mentioned.interval.low, high: b.mentioned.interval.high },
      share: b.share,
      recommended: b.recommended,
    })) : null;
    const sourceGap = run ? await sourceGapForCompany(c.env.DB, run.id, who) : null;
    // 공개: 바꾼 날과 종류만 (메모는 소유자만). 처방 상태는 공개 (전후 비교의 근거)
    const { results: changeRows } = await c.env.DB.prepare("SELECT changed_on, kind FROM company_changes WHERE company_id = ? ORDER BY changed_on DESC, id DESC LIMIT 50")
      .bind(co.id).all<{ changed_on: string; kind: string }>();
    const { results: statusRows } = await c.env.DB.prepare("SELECT key, status, updated_at FROM prescription_status WHERE company_id = ?")
      .bind(co.id).all<{ key: string; status: string; updated_at: string }>();
    const win = co.category_id === null ? null : await scoreWindowSize(c.env.DB, co.category_id);
    const brand = await brandDiagnosis(c.env.DB, co.id, co.domain);
    const s = await c.env.DB.prepare("SELECT total, ci_low, ci_high, rank, badge, sample_size, metrics_json, spec_version, scoring_version, computed_at FROM scores WHERE company_id = ? ORDER BY id DESC LIMIT 1")
      .bind(co.id).first<{ total: number; ci_low: number; ci_high: number; rank: RankId; badge: string | null; sample_size: number; metrics_json: string; spec_version: string; scoring_version: string; computed_at: string }>();
    const metrics = s ? JSON.parse(s.metrics_json) : null;
    const hist = await scoreHistory(c.env.DB, co.id, now());
    return c.json({
      domain: d.domain,
      registered: true,
      name: co.verified_at ? co.name : null,
      verified: co.verified_at !== null,
      category: cat,
      measuredAt: run?.finished_at ?? null,
      model: run?.model ?? null,
      score: s && metrics ? {
        total: s.total,
        range: { low: s.ci_low, high: s.ci_high },
        rank: s.rank,
        rankName: RANKS.find((r) => r.id === s.rank)?.name,
        title: displayTitle({ discoveryZero: metrics.discovery.k === 0, docsPassed: metrics.docs.k, rank: s.rank }),
        badge: s.badge,
        pointsToPromotion: pointsToPromotion(s.rank, s.total),
        sampleSize: s.sample_size,
        accuracyUnverified: metrics.accuracy.pending === true,
        metrics,
        specVersion: s.spec_version,
        scoringVersion: s.scoring_version,
        computedAt: s.computed_at,
      } : null,
      prompts,
      insights: run ? categoryInsights(insightRows, who) : null,
      diagnosis,
      competitors,
      sourceGap,
      changes: changeRows.map((r) => ({ changedOn: r.changed_on, kind: r.kind })),
      prescriptionStatus: statusRows.map((r) => ({ key: r.key, status: r.status, updatedAt: r.updated_at })),
      brand,
      ...hist,
      // 총점 변화가 오차를 넘을 때만 "올랐어요/내렸어요" (레드팀 2-2)
      scoreChange: s && hist.weekAgo ? compareTotals({ total: s.total, low: s.ci_low, high: s.ci_high }, { total: hist.weekAgo.total, low: hist.weekAgo.low, high: hist.weekAgo.high }) : null,
      weekly: co.category_id === null ? null : await weeklyMentions(c.env.DB, co.category_id, who),
      // 같은 질문을 다른 AI(API)로도 잰 결과. 점수에는 넣지 않는다
      engines: co.category_id === null ? [] : await engineComparison(c.env.DB, co.category_id, who),
      ladder: { brand, usecaseEnabled: DEFAULT_TIER_PLAN.tiers.usecase.enabled },
      answers: answers.slice(0, 20),
      screening: screening ? JSON.parse(screening.results_json) : null,
      // 기준 두 개를 이름 붙여 나눈다: 진단 = 이번 주 측정, 점수 = 최근 rollingRuns회 합산
      basis: {
        ...BASIS_LABEL,
        prompts: prompts.length,
        answers: diagnosis ? diagnosis.judged + diagnosis.stages.unknown : 0,
        excluded: diagnosis ? diagnosis.stages.excluded : 0,
        scoreRuns: win?.runs ?? 0,
        scoreAnswers: win?.answers ?? 0,
      },
      label: BASIS_LABEL.text,
    });
  });

  /** 평가표 HTML: SPA index.html에 회사별 링크 미리보기 문구를 넣는다 (Threads·LinkedIn 공유용) */
  app.get("/c/:domain", async (c) => {
    if (!c.env.ASSETS) return c.notFound();
    const page = await c.env.ASSETS.fetch(new Request(new URL("/", c.req.url)));
    const html = await page.text();
    const d = normalizeDomainInput(c.req.param("domain"), c.env.SELF_DOMAIN);
    let meta = null;
    if (d.ok) {
      const row = await c.env.DB.prepare(
        `SELECT co.name, co.verified_at, ca.name AS category, s.rank, s.metrics_json
         FROM companies co LEFT JOIN categories ca ON ca.id = co.category_id
         LEFT JOIN scores s ON s.id = (SELECT id FROM scores WHERE company_id = co.id ORDER BY id DESC LIMIT 1)
         WHERE co.domain = ?`,
      ).bind(d.domain).first<{ name: string; verified_at: string | null; category: string | null; rank: RankId | null; metrics_json: string | null }>();
      const m = row?.metrics_json ? (JSON.parse(row.metrics_json) as { discovery: { k: number; n: number } }) : null;
      meta = reportMeta({
        domain: d.domain,
        displayName: row?.verified_at ? row.name : d.domain,
        rankName: row?.rank ? RANKS.find((r) => r.id === row.rank)?.name ?? null : null,
        discovery: m ? { k: m.discovery.k, n: m.discovery.n } : null,
        category: row?.category ?? null,
        origin: new URL(c.req.url).origin,
      });
    }
    return new Response(meta ? injectMeta(html, meta) : html, {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8", "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin", "cache-control": "public, max-age=300" },
    });
  });

  /** 카테고리 목록 (입력 화면) */
  app.get("/api/categories", async (c) => {
    const { results } = await c.env.DB.prepare("SELECT slug, name FROM categories ORDER BY name").all<{ slug: string; name: string }>();
    return c.json({ categories: results });
  });

  // 관리자
  app.use("/api/admin/*", async (c, next) => {
    const t = bearer(c);
    if (!c.env.ADMIN_TOKEN || !t || !constantTimeEqual(t, c.env.ADMIN_TOKEN)) return c.json({ error: "unauthorized" }, 401);
    await next();
  });
  app.post("/api/admin/measure", async (c) => {
    const body = (await jsonBody(c)) as { categorySlug?: unknown; engine?: unknown } | null;
    if (typeof body?.categorySlug !== "string") return c.json({ error: "invalid_input" }, 400);
    if (body.engine !== undefined && !isEngineId(body.engine)) return c.json({ error: "invalid_input" }, 400);
    const cat = await c.env.DB.prepare("SELECT id FROM categories WHERE slug = ?").bind(body.categorySlug).first<{ id: number }>();
    if (!cat) return c.json({ error: "unknown_category" }, 404);
    const id = await deps.startMeasurement(c.env, { tier: "category", trigger: "weekly", categoryId: cat.id, spread: false, ...(body.engine ? { engine: body.engine } : {}) });
    return c.json({ id }, 202);
  });
  /** 점수만 다시 계산 (채점 설정 변경 후 등). AI 호출 0 */
  app.post("/api/admin/rescore", async (c) => {
    const body = (await jsonBody(c)) as { categorySlug?: unknown } | null;
    if (typeof body?.categorySlug !== "string") return c.json({ error: "invalid_input" }, 400);
    const cat = await c.env.DB.prepare("SELECT id FROM categories WHERE slug = ?").bind(body.categorySlug).first<{ id: number }>();
    if (!cat) return c.json({ error: "unknown_category" }, 404);
    return c.json({ companies: await rescoreCategory(c.env.DB, cat.id) });
  });
  app.get("/api/admin/budget", async (c) => c.json(await deps.budgetStatus(c.env)));

  return app;
}
