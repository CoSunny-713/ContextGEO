import {
  badgeFor, computeScore, MEASUREMENT_SPEC, mentions, nextRank, observe, RANKS, rankForScore, type ClaimObs, type CompanyIdentity, type RankId, type StoredResponse,
} from "@geo/core";

/** 점수는 측정 시 1회 계산해 저장하고, 조회는 읽기만 한다 (무료 Worker CPU 10ms 대비). */

interface CompanyRow { id: number; domain: string; name: string; aliases_json: string; category_id: number | null; verified_at: string | null }

export function identityOf(row: CompanyRow): CompanyIdentity {
  let aliases: string[] = [];
  try {
    const a = JSON.parse(row.aliases_json);
    if (Array.isArray(a)) aliases = a.filter((x): x is string => typeof x === "string");
  } catch { /* ignore */ }
  return { name: row.name, aliases, domain: row.domain };
}

async function categoryResponses(db: D1Database, categoryId: number): Promise<StoredResponse[]> {
  const { results: runs } = await db
    .prepare("SELECT id FROM measurement_runs WHERE category_id = ? AND tier = 'category' AND status = 'done' AND spec_version = ? ORDER BY id DESC LIMIT ?")
    .bind(categoryId, MEASUREMENT_SPEC.version, MEASUREMENT_SPEC.rollingRuns)
    .all<{ id: number }>();
  if (runs.length === 0) return [];
  const out: StoredResponse[] = [];
  for (const run of runs) {
    const { results } = await db
      .prepare(`SELECT r.prompt_id, r.text, r.citations_json, j.recommended_json
                FROM responses r LEFT JOIN judgements j ON j.response_id = r.id WHERE r.run_id = ?`)
      .bind(run.id)
      .all<{ prompt_id: number; text: string; citations_json: string; recommended_json: string | null }>();
    for (const r of results) {
      const cites = (JSON.parse(r.citations_json) as Array<{ url: string }>).map((c) => c.url);
      out.push({ promptId: String(r.prompt_id), text: r.text, citationUrls: cites, recommended: r.recommended_json === null ? null : JSON.parse(r.recommended_json) });
    }
  }
  return out;
}

async function brandClaims(db: D1Database, companyId: number): Promise<ClaimObs[] | null> {
  const run = await db
    .prepare("SELECT id FROM measurement_runs WHERE company_id = ? AND tier = 'brand' AND status = 'done' ORDER BY id DESC LIMIT 1")
    .bind(companyId).first<{ id: number }>();
  if (!run) return null;
  const { results } = await db
    .prepare("SELECT j.claims_json FROM responses r JOIN judgements j ON j.response_id = r.id WHERE r.run_id = ?")
    .bind(run.id).all<{ claims_json: string | null }>();
  const claims: ClaimObs[] = [];
  let any = false;
  for (const r of results) {
    if (r.claims_json === null) continue;
    any = true;
    for (const c of JSON.parse(r.claims_json) as Array<{ verdict: ClaimObs["verdict"] }>) claims.push({ verdict: c.verdict });
  }
  return any ? claims : null;
}

export async function latestDocsPassed(db: D1Database, domain: string): Promise<number> {
  const row = await db.prepare("SELECT passed FROM screenings WHERE domain = ? ORDER BY id DESC LIMIT 1").bind(domain).first<{ passed: number }>();
  return row?.passed ?? 0;
}

export async function rescoreCompany(db: D1Database, companyId: number, cache?: Map<number, StoredResponse[]>) {
  const row = await db.prepare("SELECT id, domain, name, aliases_json, category_id, verified_at FROM companies WHERE id = ?").bind(companyId).first<CompanyRow>();
  if (!row) return null;
  const who = identityOf(row);
  let stored: StoredResponse[] = [];
  if (row.category_id !== null) {
    stored = cache?.get(row.category_id) ?? (await categoryResponses(db, row.category_id));
    cache?.set(row.category_id, stored);
  }
  const claims = row.verified_at ? await brandClaims(db, companyId) : null; // 소유 확인 전 → 보류
  const docsPassed = await latestDocsPassed(db, row.domain);
  const result = computeScore({ docsPassed, responses: stored.map((s) => observe(s, who)), claims });

  const prev = await db.prepare("SELECT rank FROM scores WHERE company_id = ? ORDER BY id DESC LIMIT 1").bind(companyId).first<{ rank: RankId }>();
  const rank = nextRank(prev?.rank ?? null, result.total, result.ci);
  const badge = badgeFor(rank, result.ci);
  await db
    .prepare("INSERT INTO scores (company_id, spec_version, scoring_version, total, ci_low, ci_high, rank, badge, sample_size, metrics_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(companyId, result.specVersion, result.scoringVersion, result.total, result.ci.low, result.ci.high, rank, badge?.label ?? null, result.sampleSize, JSON.stringify(result.metrics))
    .run();
  return { ...result, rank, badge };
}

export async function rescoreCategory(db: D1Database, categoryId: number) {
  const { results } = await db.prepare("SELECT id FROM companies WHERE category_id = ?").bind(categoryId).all<{ id: number }>();
  const cache = new Map<number, StoredResponse[]>();
  for (const c of results) await rescoreCompany(db, c.id, cache);
  return results.length;
}

/** 서류 6번 검사용: 이 카테고리 최근 측정의 인용(제목·인용문) */
export async function categoryCitedSnippets(db: D1Database, categoryId: number | null) {
  if (categoryId === null) return null;
  const run = await db
    .prepare("SELECT id FROM measurement_runs WHERE category_id = ? AND tier = 'category' AND status = 'done' ORDER BY id DESC LIMIT 1")
    .bind(categoryId).first<{ id: number }>();
  if (!run) return null;
  const { results } = await db.prepare("SELECT citations_json FROM responses WHERE run_id = ?").bind(run.id).all<{ citations_json: string }>();
  return results.flatMap((r) => JSON.parse(r.citations_json) as Array<{ url: string; title?: string; citedText?: string }>);
}

/** 등록 전 도메인의 임시 직급: 기본기(사이트 점검)만으로 계산. AI 지표는 0으로 두고 정확도 미확인 환산 규칙 그대로. */
export function provisionalScore(docsPassed: number) {
  const r = computeScore({ docsPassed, responses: [], claims: null }, { iterations: 1 });
  const rank = rankForScore(r.total);
  return { total: r.total, rank, rankName: RANKS.find((x) => x.id === rank)!.name, docsPassed };
}

/**
 * 이미 저장된 최근 AI 답변(카테고리마다 최신 측정 1회)에서 도메인을 찾는다. AI 호출 0.
 * 등록 전이라 회사 이름을 모르므로 도메인과 도메인 앞부분(3자 이상)으로만 찾는다.
 */
export async function searchStoredAnswers(db: D1Database, domain: string): Promise<{ checked: number; mentioned: number }> {
  const { results: runs } = await db
    .prepare("SELECT MAX(id) AS id FROM measurement_runs WHERE tier = 'category' AND status = 'done' GROUP BY category_id")
    .all<{ id: number }>();
  const label = domain.split(".")[0] ?? "";
  const who = { name: label.length >= 3 ? label : domain, aliases: [], domain };
  let checked = 0;
  let mentioned = 0;
  for (const run of runs.slice(0, 20)) {
    const { results } = await db.prepare("SELECT text, citations_json FROM responses WHERE run_id = ?").bind(run.id).all<{ text: string; citations_json: string }>();
    for (const r of results) {
      checked++;
      const urls = (JSON.parse(r.citations_json) as Array<{ url: string }>).map((x) => x.url).join(" ");
      if (mentions(`${r.text} ${urls}`, who)) mentioned++;
    }
  }
  return { checked, mentioned };
}

/** 점수 기록: 날짜별 마지막 값, 최근 8개 (오래된 것부터) + 7일 전 기준 점수 */
export async function scoreHistory(db: D1Database, companyId: number, nowMs: number) {
  const { results } = await db
    .prepare("SELECT total, rank, metrics_json, computed_at FROM scores WHERE company_id = ? ORDER BY id DESC LIMIT 60")
    .bind(companyId).all<{ total: number; rank: string; metrics_json: string; computed_at: string }>();
  const byDay = new Map<string, { date: string; total: number; rank: string; discovery: { k: number; n: number }; docs: number }>();
  for (const r of results) {
    const date = r.computed_at.slice(0, 10);
    if (byDay.has(date)) continue;
    const m = JSON.parse(r.metrics_json) as { discovery: { k: number; n: number }; docs: { k: number } };
    byDay.set(date, { date, total: r.total, rank: r.rank, discovery: { k: m.discovery.k, n: m.discovery.n }, docs: m.docs.k });
  }
  const history = [...byDay.values()].slice(0, 8).reverse();
  const cutoff = new Date(nowMs - 6 * 86400_000).toISOString().slice(0, 10);
  const weekAgo = [...byDay.values()].find((h) => h.date <= cutoff) ?? null;
  return { history, weekAgo };
}

/** 이번 주와 지난주 카테고리 측정에서 이 회사가 나온 답변 수 */
export async function weeklyMentions(db: D1Database, categoryId: number, who: CompanyIdentity) {
  const { results: runs } = await db
    .prepare("SELECT id, finished_at FROM measurement_runs WHERE category_id = ? AND tier = 'category' AND status = 'done' ORDER BY id DESC LIMIT 2")
    .bind(categoryId).all<{ id: number; finished_at: string }>();
  const out: Array<{ date: string; k: number; n: number }> = [];
  for (const run of runs) {
    const { results } = await db.prepare("SELECT text, citations_json FROM responses WHERE run_id = ?").bind(run.id).all<{ text: string; citations_json: string }>();
    let k = 0;
    for (const r of results) if (observe({ promptId: "", text: r.text, citationUrls: (JSON.parse(r.citations_json) as Array<{ url: string }>).map((x) => x.url), recommended: null }, who).mentioned) k++;
    out.push({ date: run.finished_at.slice(0, 10), k, n: results.length });
  }
  return { thisWeek: out[0] ?? null, lastWeek: out[1] ?? null };
}
