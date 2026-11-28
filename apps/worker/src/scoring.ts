import {
  badgeFor, computeScore, MEASUREMENT_SPEC, nextRank, observe, type ClaimObs, type CompanyIdentity, type RankId, type StoredResponse,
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
