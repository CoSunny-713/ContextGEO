import {
  ENGINE_LABELS, EXTRA_ENGINES, isOwnDomain, type EngineId,
  badgeFor, clusteredRate, compareRates, computeScore, diagnose, DOCS_SCORED_IDS, isGenericTerm, isUsable, MEASUREMENT_SPEC, mentions, nextRank, observe, RANKS, rankForScore,
  type ClaimObs, type CompanyIdentity, type GenericContext, type RankId, type SearchTrace, type StoredResponse,
} from "@geo/core";

/** 점수는 측정 시 1회 계산해 저장하고, 조회는 읽기만 한다 (무료 Worker CPU 10ms 대비). */

export interface CompanyRow { id: number; domain: string; name: string; aliases_json: string; category_id: number | null; verified_at: string | null }

/** 이름을 모를 때 쓰는 식별: 도메인과 도메인 앞부분(3자 이상). 누가 입력한 값도 들어가지 않는다. */
export function domainIdentity(domain: string): CompanyIdentity {
  const label = domain.split(".")[0] ?? "";
  return { name: label.length >= 3 ? label : domain, aliases: [], domain };
}

/**
 * 회사 식별 정보. 이름·별칭은 소유 확인 후에만 쓴다.
 * 확인 전에는 등록한 사람이 넣은 이름을 믿을 수 없다: 남의 도메인에 "클로바노트"를 넣으면 발견도 40점이 공개됐다 (리뷰 H2, 11-30).
 * 레드팀 2-4(확인 전 별칭에 "회의록")와 같은 이유. 확인 전에는 도메인으로만 찾는다.
 * generic을 주면 카테고리 이름·질문 문구·답변 절반 이상에 나오는 말은 별칭에서 뺀다.
 */
export function identityOf(row: CompanyRow, generic?: GenericContext): CompanyIdentity {
  if (!row.verified_at) return domainIdentity(row.domain);
  let aliases: string[] = [];
  try {
    const a = JSON.parse(row.aliases_json);
    if (Array.isArray(a)) aliases = a.filter((x): x is string => typeof x === "string");
  } catch { /* ignore */ }
  if (generic) aliases = aliases.filter((a) => !isGenericTerm(a, generic));
  return { name: row.name, aliases, domain: row.domain };
}

interface ResponseRow { prompt_id: number; text: string; citations_json: string; recommended_json: string | null; search_json?: string | null; stop_reason?: string | null }

export function toStored(r: ResponseRow): StoredResponse {
  return {
    promptId: String(r.prompt_id),
    text: r.text,
    citationUrls: (JSON.parse(r.citations_json) as Array<{ url: string }>).map((c) => c.url),
    recommended: r.recommended_json === null ? null : JSON.parse(r.recommended_json),
    search: r.search_json ? (JSON.parse(r.search_json) as SearchTrace) : null,
    truncated: r.stop_reason === "max_tokens",
  };
}


async function runResponses(db: D1Database, runId: number): Promise<StoredResponse[]> {
  const { results } = await db
    .prepare("SELECT r.prompt_id, r.text, r.citations_json, r.search_json, r.stop_reason, j.recommended_json FROM responses r LEFT JOIN judgements j ON j.response_id = r.id WHERE r.run_id = ?")
    .bind(runId).all<ResponseRow>();
  return results.map(toStored);
}

async function categoryResponses(db: D1Database, categoryId: number): Promise<StoredResponse[]> {
  return (await categoryWindow(db, categoryId)).responses;
}

/** 점수와 같은 표본 창 (최근 rollingRuns회, 같은 사양). 화면의 모든 숫자가 이 창 하나를 쓴다. */
async function categoryWindow(db: D1Database, categoryId: number): Promise<{ runs: number; responses: StoredResponse[] }> {
  const { results: runs } = await db
    .prepare("SELECT id FROM measurement_runs WHERE category_id = ? AND tier = 'category' AND status = 'done' AND engine = 'claude' AND spec_version = ? ORDER BY id DESC LIMIT ?")
    .bind(categoryId, MEASUREMENT_SPEC.version, MEASUREMENT_SPEC.rollingRuns)
    .all<{ id: number }>();
  const out: StoredResponse[] = [];
  for (const run of runs) out.push(...(await runResponses(db, run.id)));
  return { runs: runs.length, responses: out };
}

/** 별칭 일반어 검사용: 카테고리 이름, 질문 문구, 최근 답변 */
export async function genericContext(db: D1Database, categoryId: number | null, answers: string[] = []): Promise<GenericContext> {
  if (categoryId === null) return { categoryName: null, prompts: [], answers };
  const cat = await db.prepare("SELECT name FROM categories WHERE id = ?").bind(categoryId).first<{ name: string }>();
  const { results } = await db.prepare("SELECT template FROM prompts WHERE category_id = ? AND tier = 'category'").bind(categoryId).all<{ template: string }>();
  return { categoryName: cat?.name ?? null, prompts: results.map((r) => r.template), answers };
}

async function brandClaims(db: D1Database, companyId: number): Promise<ClaimObs[] | null> {
  const run = await db
    .prepare("SELECT id FROM measurement_runs WHERE company_id = ? AND tier = 'brand' AND status = 'done' AND engine = 'claude' ORDER BY id DESC LIMIT 1")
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

/** 점수에 들어가는 기본기 항목 통과 수 (4항목). 옛 기록도 항목별 결과로 다시 센다. */
export function scoredDocsPassed(resultsJson: string): number {
  const r = JSON.parse(resultsJson) as { checks?: Array<{ id: string; status: string }> };
  const ids: readonly string[] = DOCS_SCORED_IDS;
  return (r.checks ?? []).filter((c) => c.status === "pass" && ids.includes(c.id)).length;
}

export async function latestDocsPassed(db: D1Database, domain: string): Promise<number> {
  const row = await db.prepare("SELECT results_json FROM screenings WHERE domain = ? ORDER BY id DESC LIMIT 1").bind(domain).first<{ results_json: string }>();
  return row ? scoredDocsPassed(row.results_json) : 0;
}

export async function rescoreCompany(db: D1Database, companyId: number, cache?: Map<number, { stored: StoredResponse[]; generic: GenericContext }>) {
  const row = await db.prepare("SELECT id, domain, name, aliases_json, category_id, verified_at FROM companies WHERE id = ?").bind(companyId).first<CompanyRow>();
  if (!row) return null;
  let stored: StoredResponse[] = [];
  let generic: GenericContext | undefined;
  if (row.category_id !== null) {
    const hit = cache?.get(row.category_id);
    stored = hit?.stored ?? (await categoryResponses(db, row.category_id));
    generic = hit?.generic ?? (await genericContext(db, row.category_id, stored.map((x) => x.text)));
    cache?.set(row.category_id, { stored, generic });
  }
  const who = identityOf(row, generic);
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

export async function categoryCompanyIds(db: D1Database, categoryId: number): Promise<number[]> {
  const { results } = await db.prepare("SELECT id FROM companies WHERE category_id = ? ORDER BY id").bind(categoryId).all<{ id: number }>();
  return results.map((r) => r.id);
}

/** 관리자 재채점용 (한 요청 안에서 업종 전체). 측정 Workflow는 회사마다 step을 나눈다 */
export async function rescoreCategory(db: D1Database, categoryId: number) {
  const { results } = await db.prepare("SELECT id FROM companies WHERE category_id = ?").bind(categoryId).all<{ id: number }>();
  const cache = new Map<number, { stored: StoredResponse[]; generic: GenericContext }>();
  for (const c of results) await rescoreCompany(db, c.id, cache);
  return results.length;
}

/** 서류 6번 검사용: 이 카테고리 최근 측정의 인용(제목·인용문) */
export async function categoryCitedSnippets(db: D1Database, categoryId: number | null) {
  if (categoryId === null) return null;
  const run = await db
    .prepare("SELECT id FROM measurement_runs WHERE category_id = ? AND tier = 'category' AND status = 'done' AND engine = 'claude' ORDER BY id DESC LIMIT 1")
    .bind(categoryId).first<{ id: number }>();
  if (!run) return null;
  const { results } = await db.prepare("SELECT citations_json FROM responses WHERE run_id = ?").bind(run.id).all<{ citations_json: string }>();
  return results.flatMap((r) => JSON.parse(r.citations_json) as Array<{ url: string; title?: string; citedText?: string }>);
}

/** 등록 전 도메인의 임시 직급: 기본기(사이트 점검)만으로 계산. AI 지표는 0 (정확도는 총점 제외). */
export function provisionalScore(resultsOrPassed: string | number) {
  const docsPassed = typeof resultsOrPassed === "number" ? resultsOrPassed : scoredDocsPassed(resultsOrPassed);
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
    .prepare("SELECT MAX(id) AS id FROM measurement_runs WHERE tier = 'category' AND status = 'done' AND engine = 'claude' GROUP BY category_id")
    .all<{ id: number }>();
  const who = domainIdentity(domain);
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
    .prepare("SELECT total, ci_low, ci_high, rank, metrics_json, computed_at FROM scores WHERE company_id = ? ORDER BY id DESC LIMIT 60")
    .bind(companyId).all<{ total: number; ci_low: number; ci_high: number; rank: string; metrics_json: string; computed_at: string }>();
  const byDay = new Map<string, { date: string; total: number; low: number; high: number; rank: string; discovery: { k: number; n: number }; docs: number }>();
  for (const r of results) {
    const date = r.computed_at.slice(0, 10);
    if (byDay.has(date)) continue;
    const m = JSON.parse(r.metrics_json) as { discovery: { k: number; n: number }; docs: { k: number } };
    byDay.set(date, { date, total: r.total, low: r.ci_low, high: r.ci_high, rank: r.rank, discovery: { k: m.discovery.k, n: m.discovery.n }, docs: m.docs.k });
  }
  const history = [...byDay.values()].slice(0, 8).reverse();
  const cutoff = new Date(nowMs - 6 * 86400_000).toISOString().slice(0, 10);
  const weekAgo = [...byDay.values()].find((h) => h.date <= cutoff) ?? null;
  return { history, weekAgo };
}

/**
 * 이번 주와 지난주 카테고리 측정에서 이 회사가 나온 답변 수 + 차이가 우연한 흔들림을 넘는지 (레드팀 2-2).
 * 잘린 답변·검색 오류는 뺀다. 범위는 질문 단위 상관 반영.
 */
export async function weeklyMentions(db: D1Database, categoryId: number, who: CompanyIdentity) {
  const { results: runs } = await db
    .prepare("SELECT id, finished_at FROM measurement_runs WHERE category_id = ? AND tier = 'category' AND status = 'done' AND engine = 'claude' AND spec_version = ? ORDER BY id DESC LIMIT 2")
    .bind(categoryId, MEASUREMENT_SPEC.version).all<{ id: number; finished_at: string }>();
  const weeks: Array<{ date: string; k: number; n: number; low: number; high: number; rate: ReturnType<typeof clusteredRate> }> = [];
  for (const run of runs) {
    const rows = (await runResponses(db, run.id)).filter(isUsable);
    const rate = clusteredRate(rows.map((r) => ({ cluster: r.promptId, hit: observe(r, who).mentioned })));
    weeks.push({ date: run.finished_at.slice(0, 10), k: rate.k, n: rate.n, low: rate.interval.low, high: rate.interval.high, rate });
  }
  const [now, before] = weeks;
  const strip = (w: (typeof weeks)[number] | undefined) => (w ? { date: w.date, k: w.k, n: w.n, low: w.low, high: w.high } : null);
  return { thisWeek: strip(now), lastWeek: strip(before), change: now && before ? compareRates(now.rate, before.rate) : null };
}

/** 이번 주 카테고리 답변으로 본 진단 ("어디서 빠졌나"). 검색 기록이 없는 옛 측정이면 judged = 0. */
/**
 * 진단은 가장 최근 측정(이번 주) 하나로 본다: 고친 효과가 다음 측정에서 바로 보이게 (사용자 11-30).
 * 점수는 흔들림을 줄이려고 최근 rollingRuns회를 합친다. 화면에서 두 기준을 이름 붙여 나눠 보여준다.
 */
export async function categoryDiagnosis(db: D1Database, runId: number, who: CompanyIdentity) {
  return { ...diagnose(await runResponses(db, runId), who), runs: 1 };
}

/** 업종 최근 측정에서 Claude가 실제로 쓴 검색어 상위 N개 (처방용 낱말 대조에 씀) */
export async function categoryTopQueries(db: D1Database, categoryId: number | null, limit = 5): Promise<string[]> {
  if (categoryId === null) return [];
  const run = await db
    .prepare("SELECT id FROM measurement_runs WHERE category_id = ? AND tier = 'category' AND status = 'done' AND engine = 'claude' ORDER BY id DESC LIMIT 1")
    .bind(categoryId).first<{ id: number }>();
  if (!run) return [];
  const rows = await runResponses(db, run.id);
  const counts = new Map<string, number>();
  for (const r of rows) for (const q of r.search?.queries ?? []) counts.set(q, (counts.get(q) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([q]) => q);
}

/** 점수 창 크기 (측정 횟수, 답변 수). 기준 줄 표시용 */
export async function scoreWindowSize(db: D1Database, categoryId: number) {
  const w = await categoryWindow(db, categoryId);
  return { runs: w.runs, answers: w.responses.filter(isUsable).length };
}

/**
 * 브랜드 질문 진단: 이름으로 물었을 때 Claude가 우리 사이트를 검색 결과에서 찾았는가, 인용했는가, 틀린 말은 몇 건인가.
 * 정확도는 총점에 넣지 않는다 (s2).
 */
export async function brandDiagnosis(db: D1Database, companyId: number, domain: string) {
  const run = await db.prepare("SELECT id, finished_at FROM measurement_runs WHERE company_id = ? AND tier = 'brand' AND status = 'done' AND engine = 'claude' ORDER BY id DESC LIMIT 1")
    .bind(companyId).first<{ id: number; finished_at: string }>();
  if (!run) return null;
  const { results } = await db
    .prepare("SELECT r.prompt_text, r.text, r.citations_json, r.search_json, r.stop_reason, j.claims_json FROM responses r LEFT JOIN judgements j ON j.response_id = r.id WHERE r.run_id = ? ORDER BY r.prompt_id")
    .bind(run.id).all<{ prompt_text: string; text: string; citations_json: string; search_json: string | null; stop_reason: string | null; claims_json: string | null }>();
  const own = (u: string) => {
    try {
      const h = new URL(u).hostname.toLowerCase().replace(/^www\./, "");
      return h === domain || h.endsWith(`.${domain}`);
    } catch { return false; }
  };
  let correct = 0;
  let wrong = 0;
  const wrongQuotes: Array<{ field: string; quote: string }> = [];
  const answers = results.map((r) => {
    const search = r.search_json ? (JSON.parse(r.search_json) as SearchTrace) : null;
    const cites = JSON.parse(r.citations_json) as Array<{ url: string }>;
    for (const c of (r.claims_json ? JSON.parse(r.claims_json) : []) as Array<{ field: string; quote: string; verdict: string }>) {
      if (c.verdict === "correct") correct++;
      if (c.verdict === "wrong") { wrong++; if (wrongQuotes.length < 5) wrongQuotes.push({ field: c.field, quote: c.quote }); }
    }
    return {
      prompt: r.prompt_text,
      searched: search?.searched ?? null,
      queries: search?.queries ?? [],
      ownInResults: search ? search.results.some((x) => own(x.url)) : null,
      ownCited: cites.some((x) => own(x.url)),
      truncated: r.stop_reason === "max_tokens",
    };
  });
  return {
    measuredAt: run.finished_at,
    responses: answers.length,
    ownInResults: answers.filter((a) => a.ownInResults === true).length,
    ownCited: answers.filter((a) => a.ownCited).length,
    traced: answers.filter((a) => a.ownInResults !== null).length,
    answers,
    claims: { correct, wrong, total: correct + wrong, wrongQuotes },
  };
}

/**
 * 엔진별 등장 비교: 같은 업종 질문을 엔진마다 가장 최근에 잰 측정 1회씩.
 * 규칙은 진단과 같다 (같은 회사 식별, 같은 추천 판정, 잘린 답변·검색 오류 제외, 질문 단위 상관 반영 범위).
 * 점수·직급에는 들어가지 않는다. 순위 숫자 없이 빈도 + 답변 수 + 범위만.
 */
export async function engineComparison(db: D1Database, categoryId: number, who: CompanyIdentity) {
  const engines: EngineId[] = ["claude", ...(Object.keys(EXTRA_ENGINES) as EngineId[])];
  const out: Array<{
    engine: EngineId; label: string; model: string; measuredAt: string;
    mentioned: { k: number; n: number; low: number; high: number };
    recommended: { k: number; n: number; low: number; high: number };
    cited: number; inResults: number; traced: number;
  }> = [];
  for (const engine of engines) {
    const run = await db
      .prepare("SELECT id, finished_at, model FROM measurement_runs WHERE category_id = ? AND tier = 'category' AND status = 'done' AND engine = ? AND spec_version = ? ORDER BY id DESC LIMIT 1")
      .bind(categoryId, engine, MEASUREMENT_SPEC.version).first<{ id: number; finished_at: string; model: string }>();
    if (!run) continue;
    const rows = (await runResponses(db, run.id)).filter(isUsable);
    const obs = rows.map((r) => ({ r, o: observe(r, who) }));
    const rate = (pick: (o: ReturnType<typeof observe>) => boolean) => {
      const x = clusteredRate(obs.map(({ r, o }) => ({ cluster: r.promptId, hit: pick(o) })));
      return { k: x.k, n: x.n, low: x.interval.low, high: x.interval.high };
    };
    const own = (u: string) => isOwnDomain(u, who.domain);
    const traced = rows.filter((r) => r.search !== null);
    out.push({
      engine,
      label: ENGINE_LABELS[engine],
      model: run.model,
      measuredAt: run.finished_at,
      mentioned: rate((o) => o.mentioned),
      recommended: rate((o) => o.recommended),
      cited: rows.filter((r) => r.citationUrls.some(own)).length,
      inResults: traced.filter((r) => r.search!.results.some((x) => own(x.url))).length,
      traced: traced.length,
    });
  }
  return out;
}
