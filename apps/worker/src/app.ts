import { Hono, type Context } from "hono";
import { z } from "zod";
import { categoryInsights, DEFAULT_TIER_PLAN, isOwnDomain, RANKS, displayTitle, observe, pointsToPromotion, type InsightInput, type RankId } from "@geo/core";
import { randomToken, saltedHash, sha256Hex } from "./crypto";
import type { Env } from "./env";
import { normalizeDomainInput } from "./fetcher";
import { injectMeta, reportMeta } from "./og";
import { MailNotConfigured, type MailSender } from "./mail";
import { hitRateLimit, RATE_RULES } from "./ratelimit";
import { runScreening } from "./screening";
import { categoryCitedSnippets, identityOf, provisionalScore, rescoreCategory, rescoreCompany, scoreHistory, searchStoredAnswers, weeklyMentions } from "./scoring";
import { verifyTurnstile } from "./turnstile";
import { siteHasToken, VERIFY_FILE_PATH, VERIFY_META_NAME } from "./siteverify";
import type { RunRequest } from "./engine";

export interface AppDeps {
  mail: MailSender;
  fetcher: typeof fetch;
  startMeasurement: (env: Env, req: RunRequest) => Promise<string>;
  budgetStatus: (env: Env) => Promise<unknown>;
  now?: () => number;
}

const SCREEN_CACHE_MS = 24 * 3600 * 1000;
const SITE_CHALLENGE_TTL_MS = 7 * 24 * 3600 * 1000;
const MAGIC_LINK_TTL_MS = 30 * 60 * 1000;

type C = Context<{ Bindings: Env }>;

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
  categorySlug: z.string().max(60),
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
  categorySlug: z.string().max(60),
  consentRequired: z.literal(true),
  turnstileToken: z.string(),
});

/** 이메일 도메인이 회사 도메인과 같거나 그 하위 도메인인가 (소유 확인, 레드팀 필수 4) */
export function emailMatchesDomain(email: string, domain: string): boolean {
  const at = email.lastIndexOf("@");
  if (at < 1) return false;
  const host = email.slice(at + 1).toLowerCase();
  return host === domain || host.endsWith(`.${domain}`);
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
    const body = (await jsonBody(c)) as { domain?: unknown; turnstileToken?: unknown } | null;
    const d = normalizeDomainInput(body?.domain, c.env.SELF_DOMAIN);
    if (!d.ok) return c.json({ error: d.reason }, 400);
    const ipHash = await saltedHash(clientIp(c) ?? "unknown", c.env.HASH_SALT);
    const rl = await hitRateLimit(c.env.DB, `screen:ip:${ipHash}`, RATE_RULES.screenPerIp, now());
    if (!rl.allowed) return c.json({ error: "rate_limited", retryAfterSec: rl.retryAfterSec }, 429);
    if (!(await verifyTurnstile(c.env.DB, c.env.TURNSTILE_SECRET, body?.turnstileToken, clientIp(c), deps.fetcher))) {
      return c.json({ error: "turnstile_failed" }, 403);
    }
    const cached = await c.env.DB.prepare("SELECT passed, results_json, created_at FROM screenings WHERE domain = ? ORDER BY id DESC LIMIT 1")
      .bind(d.domain).first<{ passed: number; results_json: string; created_at: string }>();
    if (cached && now() - Date.parse(`${cached.created_at}Z`) < SCREEN_CACHE_MS) {
      return c.json({ domain: d.domain, cached: true, ...JSON.parse(cached.results_json), provisional: provisionalScore(cached.passed), aiSearch: await searchStoredAnswers(c.env.DB, d.domain) });
    }
    const company = await c.env.DB.prepare("SELECT id, domain, name, aliases_json, category_id, verified_at FROM companies WHERE domain = ?")
      .bind(d.domain).first<{ id: number; domain: string; name: string; aliases_json: string; category_id: number | null; verified_at: string | null }>();
    const who = company ? identityOf(company) : { name: d.domain.split(".")[0]!, aliases: [], domain: d.domain };
    const result = await runScreening(who, await categoryCitedSnippets(c.env.DB, company?.category_id ?? null), deps.fetcher);
    await c.env.DB.prepare("INSERT INTO screenings (domain, passed, results_json) VALUES (?, ?, ?)").bind(d.domain, result.passed, JSON.stringify(result)).run();
    return c.json({ cached: false, ...result, provisional: provisionalScore(result.passed), aiSearch: await searchStoredAnswers(c.env.DB, d.domain) });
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
    const cat = await c.env.DB.prepare("SELECT id FROM categories WHERE slug = ?").bind(b.categorySlug).first<{ id: number }>();
    if (!cat) return c.json({ error: "unknown_category" }, 400);

    const existing = await c.env.DB.prepare("SELECT id, verified_at FROM companies WHERE domain = ?").bind(d.domain).first<{ id: number; verified_at: string | null }>();
    let companyId: number;
    if (existing) {
      companyId = existing.id; // 이미 확인된 회사도 같은 도메인 메일이면 새 관리 링크 발급 가능
    } else {
      const row = await c.env.DB
        .prepare("INSERT INTO companies (domain, name, aliases_json, category_id, consent_required_at, consent_marketing) VALUES (?, ?, ?, ?, datetime('now'), ?) RETURNING id")
        .bind(d.domain, b.name, JSON.stringify(b.aliases), cat.id, b.consentMarketing ? 1 : 0)
        .first<{ id: number }>();
      companyId = row!.id;
    }
    const token = randomToken();
    await c.env.DB.prepare("INSERT INTO magic_links (token_hash, company_id, email, expires_at) VALUES (?, ?, ?, ?)")
      .bind(await sha256Hex(token), companyId, b.email, now() + MAGIC_LINK_TTL_MS).run();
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
    const link = await c.env.DB.prepare("SELECT company_id, email, expires_at, used_at FROM magic_links WHERE token_hash = ?")
      .bind(hash).first<{ company_id: number; email: string; expires_at: number; used_at: number | null }>();
    if (!link || link.used_at !== null || link.expires_at < now()) return c.json({ error: "invalid_token" }, 400);
    const used = await c.env.DB.prepare("UPDATE magic_links SET used_at = ? WHERE token_hash = ? AND used_at IS NULL").bind(now(), hash).run();
    if (!used.meta.changes) return c.json({ error: "invalid_token" }, 400);
    const manageToken = randomToken();
    await c.env.DB.prepare("UPDATE companies SET verified_at = COALESCE(verified_at, datetime('now')), owner_email = ?, manage_token_hash = ? WHERE id = ?")
      .bind(link.email, await sha256Hex(manageToken), link.company_id).run();
    const co = await c.env.DB.prepare("SELECT domain FROM companies WHERE id = ?").bind(link.company_id).first<{ domain: string }>();
    return c.json({ manageToken, domain: co?.domain });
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
    const cat = await c.env.DB.prepare("SELECT id FROM categories WHERE slug = ?").bind(b.categorySlug).first<{ id: number }>();
    if (!cat) return c.json({ error: "unknown_category" }, 400);
    let co = await c.env.DB.prepare("SELECT id FROM companies WHERE domain = ?").bind(d.domain).first<{ id: number }>();
    if (!co) {
      co = await c.env.DB
        .prepare("INSERT INTO companies (domain, name, aliases_json, category_id, consent_required_at) VALUES (?, ?, ?, ?, datetime('now')) RETURNING id")
        .bind(d.domain, b.name, JSON.stringify(b.aliases), cat.id).first<{ id: number }>();
    }
    const token = `cgv-${randomToken(18)}`;
    await c.env.DB.prepare("INSERT INTO site_challenges (token_hash, company_id, expires_at) VALUES (?, ?, ?)")
      .bind(await sha256Hex(token), co!.id, now() + SITE_CHALLENGE_TTL_MS).run();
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
      .prepare("SELECT s.company_id, s.expires_at, s.used_at FROM site_challenges s JOIN companies co ON co.id = s.company_id WHERE s.token_hash = ? AND co.domain = ?")
      .bind(hash, d.domain).first<{ company_id: number; expires_at: number; used_at: number | null }>();
    if (!ch || ch.used_at !== null || ch.expires_at < now()) return c.json({ error: "invalid_token" }, 400);
    const where = await siteHasToken(d.domain, body.token, deps.fetcher);
    if (!where) return c.json({ error: "token_not_found_on_site", meta: VERIFY_META_NAME, file: VERIFY_FILE_PATH }, 409);
    const used = await c.env.DB.prepare("UPDATE site_challenges SET used_at = ? WHERE token_hash = ? AND used_at IS NULL").bind(now(), hash).run();
    if (!used.meta.changes) return c.json({ error: "invalid_token" }, 400);
    const manageToken = randomToken();
    await c.env.DB.prepare("UPDATE companies SET verified_at = COALESCE(verified_at, datetime('now')), manage_token_hash = ? WHERE id = ?")
      .bind(await sha256Hex(manageToken), ch.company_id).run();
    return c.json({ manageToken, method: where, domain: d.domain });
  });

  async function ownerCompany(c: C) {
    const t = bearer(c);
    if (!t) return null;
    return c.env.DB.prepare("SELECT id, domain, name, aliases_json, category_id, verified_at FROM companies WHERE manage_token_hash = ? AND verified_at IS NOT NULL")
      .bind(await sha256Hex(t))
      .first<{ id: number; domain: string; name: string; aliases_json: string; category_id: number; verified_at: string }>();
  }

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
    if ((before?.n ?? 0) === 0 && DEFAULT_TIER_PLAN.tiers.brand.triggers.includes("on_register")) {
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
    const result = await runScreening(identityOf(co), await categoryCitedSnippets(c.env.DB, co.category_id), deps.fetcher);
    await c.env.DB.prepare("INSERT INTO screenings (domain, passed, results_json) VALUES (?, ?, ?)").bind(co.domain, result.passed, JSON.stringify(result)).run();
    const score = await rescoreCompany(c.env.DB, co.id);
    return c.json({ screening: result, total: score?.total ?? null });
  });

  /** 정확도 다시 묻기: 회사당 주 1회, 예산 카운터는 Workflow 안에서 */
  app.post("/api/manage/accuracy", async (c) => {
    const co = await ownerCompany(c);
    if (!co) return c.json({ error: "unauthorized" }, 401);
    const rl = await hitRateLimit(c.env.DB, `accuracy:company:${co.id}`, RATE_RULES.accuracyPerCompany, now());
    if (!rl.allowed) return c.json({ error: "rate_limited", retryAfterSec: rl.retryAfterSec }, 429);
    const id = await deps.startMeasurement(c.env, { tier: "brand", trigger: "on_owner_request", categoryId: co.category_id, companyId: co.id });
    return c.json({ queued: true, id }, 202);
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
      accuracyNote: metrics.accuracy.pending ? "정확도 미확인: 소유 확인 전이거나 판정할 주장이 부족해 나머지 지표로 100점 환산" : null,
      title: displayTitle({ discoveryZero: metrics.discovery.k === 0, docsPassed: metrics.docs.k, rank: s.rank }),
      badge: s.badge,
      pointsToPromotion: pointsToPromotion(s.rank, s.total),
      sampleSize: s.sample_size,
      metrics,
      label: "API 기준 · AI 생성 답변 분석 · 실제 앱 답변과 다를 수 있음",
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
      return c.json({ domain: d.domain, registered: false, screening: sc, provisional: provisionalScore(sc.passed), aiSearch: await searchStoredAnswers(c.env.DB, d.domain), checkedAt: screening.created_at });
    }
    const who = identityOf(co);
    const cat = co.category_id === null ? null : await c.env.DB.prepare("SELECT slug, name FROM categories WHERE id = ?").bind(co.category_id).first<{ slug: string; name: string }>();
    const run = co.category_id === null ? null : await c.env.DB
      .prepare("SELECT id, finished_at, model FROM measurement_runs WHERE category_id = ? AND tier = 'category' AND status = 'done' ORDER BY id DESC LIMIT 1")
      .bind(co.category_id).first<{ id: number; finished_at: string; model: string }>();
    let prompts: Array<{ prompt: string; runs: Array<{ mentioned: boolean; recommended: boolean }> }> = [];
    let insightRows: InsightInput[] = [];
    let answers: Array<{ prompt: string; repetition: number; text: string; citations: Array<{ url: string; title?: string }>; mentioned: boolean; recommended: boolean }> = [];
    if (run) {
      const { results } = await c.env.DB
        .prepare(`SELECT r.prompt_id, r.prompt_text, r.repetition, r.text, r.citations_json, j.recommended_json
                  FROM responses r LEFT JOIN judgements j ON j.response_id = r.id WHERE r.run_id = ? ORDER BY r.prompt_id, r.repetition`)
        .bind(run.id).all<{ prompt_id: number; prompt_text: string; repetition: number; text: string; citations_json: string; recommended_json: string | null }>();
      const byPrompt = new Map<number, (typeof prompts)[number]>();
      insightRows = results.map((r) => ({ prompt: r.prompt_text, text: r.text, citationUrls: (JSON.parse(r.citations_json) as Array<{ url: string }>).map((x) => x.url), recommended: r.recommended_json === null ? null : JSON.parse(r.recommended_json) }));
      for (const r of results) {
        const o = observe({ promptId: String(r.prompt_id), text: r.text, citationUrls: (JSON.parse(r.citations_json) as Array<{ url: string }>).map((x) => x.url), recommended: r.recommended_json === null ? null : JSON.parse(r.recommended_json) }, who);
        const entry = byPrompt.get(r.prompt_id) ?? { prompt: r.prompt_text, runs: [] };
        entry.runs.push({ mentioned: o.mentioned, recommended: o.recommended });
        byPrompt.set(r.prompt_id, entry);
        const cites = (JSON.parse(r.citations_json) as Array<{ url: string; title?: string }>).filter((x) => typeof x.url === "string" && x.url.startsWith("https://")).map((x) => ({ url: x.url, title: x.title }));
        answers.push({ prompt: r.prompt_text, repetition: r.repetition, text: r.text, citations: cites, mentioned: o.mentioned, recommended: o.recommended });
      }
      prompts = [...byPrompt.values()];
      // 등장한 답변을 먼저 보여준다
      answers = [...answers.filter((a) => a.mentioned), ...answers.filter((a) => !a.mentioned)];
    }
    // 사다리 1칸 "AI가 우리를 안다": 최근 브랜드 질문 결과 (회사별, 등록·소유자 요청 시에만 측정)
    const brandRun = await c.env.DB.prepare("SELECT id, finished_at FROM measurement_runs WHERE company_id = ? AND tier = 'brand' AND status = 'done' ORDER BY id DESC LIMIT 1")
      .bind(co.id).first<{ id: number; finished_at: string }>();
    let brand: { measuredAt: string; responses: number; ownDomainCited: number; claims: { correct: number; total: number } } | null = null;
    if (brandRun) {
      const { results: br } = await c.env.DB.prepare("SELECT r.citations_json, j.claims_json FROM responses r LEFT JOIN judgements j ON j.response_id = r.id WHERE r.run_id = ?")
        .bind(brandRun.id).all<{ citations_json: string; claims_json: string | null }>();
      let own = 0, correct = 0, total = 0;
      for (const r of br) {
        if ((JSON.parse(r.citations_json) as Array<{ url: string }>).some((x) => isOwnDomain(x.url, co.domain))) own++;
        for (const cl of (r.claims_json ? JSON.parse(r.claims_json) : []) as Array<{ verdict: string }>) {
          if (cl.verdict === "correct" || cl.verdict === "wrong") total++;
          if (cl.verdict === "correct") correct++;
        }
      }
      brand = { measuredAt: brandRun.finished_at, responses: br.length, ownDomainCited: own, claims: { correct, total } };
    }
    const s = await c.env.DB.prepare("SELECT total, ci_low, ci_high, rank, badge, sample_size, metrics_json, spec_version, scoring_version, computed_at FROM scores WHERE company_id = ? ORDER BY id DESC LIMIT 1")
      .bind(co.id).first<{ total: number; ci_low: number; ci_high: number; rank: RankId; badge: string | null; sample_size: number; metrics_json: string; spec_version: string; scoring_version: string; computed_at: string }>();
    const metrics = s ? JSON.parse(s.metrics_json) : null;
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
      ...(await scoreHistory(c.env.DB, co.id, now())),
      weekly: co.category_id === null ? null : await weeklyMentions(c.env.DB, co.category_id, who),
      ladder: { brand, usecaseEnabled: DEFAULT_TIER_PLAN.tiers.usecase.enabled },
      answers: answers.slice(0, 20),
      screening: screening ? JSON.parse(screening.results_json) : null,
      label: "API 기준 · AI 생성 답변 분석 · 실제 앱 답변과 다를 수 있음",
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
    const body = (await jsonBody(c)) as { categorySlug?: unknown } | null;
    if (typeof body?.categorySlug !== "string") return c.json({ error: "invalid_input" }, 400);
    const cat = await c.env.DB.prepare("SELECT id FROM categories WHERE slug = ?").bind(body.categorySlug).first<{ id: number }>();
    if (!cat) return c.json({ error: "unknown_category" }, 404);
    const id = await deps.startMeasurement(c.env, { tier: "category", trigger: "weekly", categoryId: cat.id });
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
