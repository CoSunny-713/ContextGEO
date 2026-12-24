import {
  checkPage, collectSources, detectCompetitors, htmlToText, nameIdentity, normalizeText, robotsDisallows, sourceGap,
  type CompanyIdentity, type GapEntry, type PageCheck, type SourceSighting,
} from "@geo/core";
import { normalizeDomainInput, safeFetch } from "./fetcher";
import { domainIdentity, identityOf, toStored, type CompanyRow } from "./scoring";

/**
 * 출처 갭 (설계 문서 2026-12-01, 2-1). 업종 측정이 끝난 뒤:
 * 1) 답변들이 검색으로 읽은 페이지 중 2번 이상 잡힌 것을 고르고 (sourceUrlsForRun)
 * 2) 페이지마다 step 하나로 한 번 읽어 어떤 이름이 글자로 있는지만 저장한다 (checkSourceUrl). 본문은 저장하지 않는다.
 * 3) 리포트에서 회사마다 "경쟁사는 있고 우리는 없는 곳"을 계산한다 (sourceGapForCompany). AI 호출 0.
 */
export const SOURCE_LIMITS = {
  /** 측정 1회에 읽는 페이지 수 상한 (회사별 리포트는 이 중 우리 도메인을 빼고 15개) */
  maxUrls: 20,
  /** 페이지 하나에서 읽는 양. 무료 플랜 step당 CPU 10ms 안에서 글자 추출이 끝나게 작게 잡았다 [미확인: 실측 필요] */
  maxBytes: 300_000,
  /** 리포트에 보여주는 출처 수 */
  show: 15,
} as const;

export const CHECKER_UA = "ContextGEO-Checker";
export { robotsDisallows };

/** 이 run의 응답과 업종 회사로 만든 대조 대상: 감지된 경쟁사(추천 목록 2번 이상) + 업종에 등록된 회사 */
async function runRows(db: D1Database, runId: number) {
  const { results } = await db
    .prepare("SELECT r.prompt_id, r.text, r.citations_json, r.search_json, r.stop_reason, j.recommended_json FROM responses r LEFT JOIN judgements j ON j.response_id = r.id WHERE r.run_id = ?")
    .bind(runId).all<{ prompt_id: number; text: string; citations_json: string; search_json: string | null; stop_reason: string | null; recommended_json: string | null }>();
  return results.map(toStored);
}

/** 아무 회사도 아닌 식별 (도메인 없음). 업종 전체 공통 목록을 만들 때 쓴다 */
const NOBODY: CompanyIdentity = { name: "", aliases: [], domain: "" };

export async function sourceUrlsForRun(db: D1Database, runId: number): Promise<string[]> {
  const rows = await runRows(db, runId);
  return collectSources(rows, NOBODY, { limit: SOURCE_LIMITS.maxUrls }).sources.map((s) => s.url);
}

async function watchList(db: D1Database, runId: number, categoryId: number | null): Promise<CompanyIdentity[]> {
  const rows = await runRows(db, runId);
  const ids: CompanyIdentity[] = detectCompetitors(rows, NOBODY).map((n) => nameIdentity(n));
  if (categoryId !== null) {
    const { results } = await db.prepare("SELECT id, domain, name, aliases_json, category_id, verified_at FROM companies WHERE category_id = ?").bind(categoryId).all<CompanyRow>();
    for (const c of results) ids.push(identityOf(c), domainIdentity(c.domain));
  }
  return ids;
}

/** 이름·별칭·도메인을 비교용으로 정리 */
const termKey = (t: string) => normalizeText(t).replace(/\s+/g, "");

/**
 * 페이지 하나를 읽고 결과를 저장한다. 실패해도 예외를 던지지 않고 "못 읽음"으로 남긴다(step 재시도로 남의 사이트를 두드리지 않게).
 * robots.txt가 막으면 읽지 않는다. 같은 run·URL은 한 번만.
 */
export async function checkSourceUrl(db: D1Database, runId: number, categoryId: number | null, url: string, fetcher: typeof fetch = fetch): Promise<PageCheck> {
  const done = await db.prepare("SELECT ok, reason, terms_json FROM source_checks WHERE run_id = ? AND url = ?").bind(runId, url).first<{ ok: number; reason: string | null; terms_json: string }>();
  if (done) return { ok: done.ok === 1, reason: done.reason ?? undefined, us: false, brands: JSON.parse(done.terms_json) as string[] };

  const save = async (ok: boolean, reason: string | null, terms: string[]) => {
    await db.prepare("INSERT OR IGNORE INTO source_checks (run_id, url, ok, reason, terms_json) VALUES (?, ?, ?, ?, ?)").bind(runId, url, ok ? 1 : 0, reason, JSON.stringify(terms)).run();
    return { ok, reason: reason ?? undefined, us: false, brands: terms };
  };

  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return save(false, "invalid_url", []);
  }
  const d = normalizeDomainInput(u.hostname);
  if (u.protocol !== "https:" || !d.ok) return save(false, d.ok ? "not_https" : d.reason, []);
  const path = `${u.pathname}${u.search}`;

  const robots = await safeFetch(d.domain, "/robots.txt", fetcher, 64_000);
  if (robots.ok && robots.page.status === 200 && robotsDisallows(robots.page.body, CHECKER_UA, u.pathname)) return save(false, "robots", []);

  const got = await safeFetch(d.domain, path, fetcher, SOURCE_LIMITS.maxBytes);
  if (!got.ok) return save(false, got.reason, []);
  if (got.page.status !== 200) return save(false, `http_${got.page.status}`, []);

  const text = htmlToText(got.page.body);
  const terms = new Set<string>();
  for (const id of await watchList(db, runId, categoryId)) {
    for (const t of [id.name, ...id.aliases, id.domain]) {
      if (t.trim().length < 2 || terms.has(termKey(t))) continue;
      if (checkPage(text, { name: t, aliases: [], domain: "" }, []).us) terms.add(termKey(t));
    }
  }
  return save(true, null, [...terms]);
}

export interface CompanySourceGap {
  runId: number;
  /** 이번 측정에서 쓸 수 있는 답변 수 (분모) */
  answers: number;
  /** 대조한 경쟁사 (추천 목록 2번 이상) */
  competitors: string[];
  entries: GapEntry[];
  /** 우리 페이지가 검색으로 읽힌 횟수 */
  own: SourceSighting[];
  checked: number;
  checkedAt: string | null;
}

/** 회사 하나의 출처 갭. 검사 기록이 아직 없으면(측정 직후·옛 측정) entries는 전부 unread가 아니라 빈 목록이다. */
export async function sourceGapForCompany(db: D1Database, runId: number, who: CompanyIdentity): Promise<CompanySourceGap> {
  const rows = await runRows(db, runId);
  const competitors = detectCompetitors(rows, who);
  const compIds = competitors.map((n) => nameIdentity(n));
  const { sources, own, answers } = collectSources(rows, who, { limit: SOURCE_LIMITS.show });
  const { results } = await db.prepare("SELECT url, ok, reason, terms_json, checked_at FROM source_checks WHERE run_id = ?").bind(runId).all<{ url: string; ok: number; reason: string | null; terms_json: string; checked_at: string }>();
  const byUrl = new Map(results.map((r) => [r.url, r]));
  const ourTerms = [who.name, ...who.aliases, who.domain].filter((t) => t.trim().length >= 2).map(termKey);
  const checks = new Map<string, PageCheck>();
  for (const s of sources) {
    const r = byUrl.get(s.url);
    if (!r) continue;
    const found = new Set(JSON.parse(r.terms_json) as string[]);
    checks.set(s.url, {
      ok: r.ok === 1,
      reason: r.reason ?? undefined,
      us: ourTerms.some((t) => found.has(t)),
      brands: competitors.filter((n) => found.has(termKey(n))),
    });
  }
  const entries = results.length === 0 ? [] : sourceGap(sources, checks, compIds);
  const checkedAt = results.reduce<string | null>((m, r) => (m === null || r.checked_at > m ? r.checked_at : m), null);
  return { runId, answers, competitors, entries, own, checked: results.length, checkedAt };
}
