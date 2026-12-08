/**
 * 파일럿 실측 결과(jsonl)를 서비스 결과 화면 데이터(Report JSON)로 바꾼다. AI 호출 없음, 네트워크 없음.
 *
 * 왜: 배포 전에 한 회사(예: doppia)에게 "우리 서비스 화면 그대로" 결과를 보여주려고.
 * 어떻게: 테스트용 D1 대역(node:sqlite + 실제 마이그레이션)에 실측 답변을 넣고, 서비스와 같은 함수
 *   (runScreening, rescoreCompany, GET /api/companies/:domain/report)로 화면 데이터를 만든다.
 *   숫자를 손으로 쓰지 않는다. 바뀌는 곳은 아래 세 군데뿐이고 화면에 그대로 밝힌다.
 *   1) 추천 판정(LLM 판정기)을 돌리지 않았다 → 경쟁사 막대는 "이름이 나온 답변 수"로 센다 (countBasis: "mentioned").
 *   2) 경쟁사 목록은 사이트 설정(sites/*.json)의 사람이 정한 목록 (파일럿 보고서와 같은 기준).
 *   3) 출처 페이지 읽기는 본인 PC에서 report.mjs가 읽은 결과(baseline json의 gap)를 쓴다. 없는 페이지는 "못 읽음".
 *
 * 사용 (저장소 루트):
 *   pnpm exec tsx scripts/demo/site-fixture.ts --site tools/pilot/sites/doppia.json \
 *     --snapshot <site_*.json> --pages <baseline_*_pc.json> \
 *     --run "claude|<results.jsonl>|검색 최대 1회" [--run "openai|<results_openai.jsonl>|..."] --out apps/web/src/demo/fixture.json
 * 실측 데이터는 저장소에 넣지 않는다 (공개 저장소). 출력 파일은 .gitignore 대상.
 */
import fs from "node:fs";
import { createFakeD1 } from "../../apps/worker/test/fake-d1";
import { createApp } from "../../apps/worker/src/app";
import { rescoreCompany, categoryCitedSnippets, categoryTopQueries, identityOf } from "../../apps/worker/src/scoring";
import { queryTermsOn, runScreening } from "../../apps/worker/src/screening";
import {
  brandRates, collectSources, isUsable, nameIdentity, normalizeText, sourceGap, MEASUREMENT_SPEC,
  type CompanyIdentity, type PageCheck, type StoredResponse,
} from "../../packages/core/src/index";

type Engine = "claude" | "openai";
interface PilotRow {
  kind: "category" | "brand" | "extra"; qid: string; rep: number; prompt: string; model: string; text: string; error?: unknown;
  startedAt: string; stop_reason?: string; truncated?: boolean; search_count?: number;
  citations?: Array<{ url: string; title?: string; citedText?: string }>;
  searchQueries?: string[]; searchResults?: Array<{ url: string; title?: string }>; searchErrors?: string[];
  spec?: { tool?: { max_uses?: number }; max_tool_calls?: number; engine?: string; model?: string };
}
interface Site {
  id: string; domain: string; name: string; brandName: string; aliases?: string[];
  blanks: Record<string, string>; competitors: Array<{ name: string; aliases?: string[]; domain?: string }>;
}
interface RunArg { engine: Engine; file: string; label: string }

// fake-d1은 vitest(CJS 의미)에서 __dirname으로 마이그레이션을 찾는다. tsx ESM에서는 직접 넣어 준다
(globalThis as { __dirname?: string }).__dirname = new URL("../../apps/worker/test/", import.meta.url).pathname;

const argv = process.argv.slice(2);
const one = (n: string) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const many = (n: string) => argv.flatMap((a, i) => (a === n && argv[i + 1] ? [argv[i + 1]!] : []));
const SITE = one("--site");
const SNAP = one("--snapshot");
const PAGES = one("--pages");
const OUT = one("--out");
const RUNS: RunArg[] = many("--run").map((s) => {
  const [engine, file, label] = s.split("|");
  if (engine !== "claude" && engine !== "openai") throw new Error(`엔진은 claude 또는 openai: ${s}`);
  return { engine, file: file!, label: label ?? "" };
});
if (!SITE || !SNAP || !OUT || !RUNS.some((r) => r.engine === "claude")) {
  console.error("사용법: tsx scripts/demo/site-fixture.ts --site <site.json> --snapshot <site_snapshot.json> [--pages <baseline_pc.json>] --run \"claude|<jsonl>|<설명>\" [--run \"openai|<jsonl>|<설명>\"] --out <fixture.json>");
  process.exit(1);
}
const site = JSON.parse(fs.readFileSync(SITE, "utf8")) as Site;
const snap = JSON.parse(fs.readFileSync(SNAP, "utf8"));
const pcPages = PAGES ? (JSON.parse(fs.readFileSync(PAGES, "utf8")).gap as Array<{ url: string; status: string; brands: string[]; reason: string | null }>) : [];

function readRun(r: RunArg) {
  const rows: PilotRow[] = [];
  for (const l of fs.readFileSync(r.file, "utf8").split("\n")) {
    if (!l.trim()) continue;
    try { rows.push(JSON.parse(l)); } catch { /* 깨진 줄 무시 */ }
  }
  // 이어하기로 같은 질문·회차가 여러 번 있으면 마지막 성공만 (report.mjs와 같은 규칙)
  const by = new Map<string, PilotRow>();
  for (const x of rows) if (!x.error && typeof x.text === "string") by.set(`${x.qid}#${x.rep}`, x);
  const done = [...by.values()];
  const first = done[0];
  const searchMax = first?.spec?.tool?.max_uses ?? first?.spec?.max_tool_calls ?? null;
  const dates = done.map((x) => x.startedAt).sort();
  return { ...r, rows: done, model: first?.model ?? first?.spec?.model ?? "unknown", searchMax, startedAt: dates[0]!, finishedAt: dates.at(-1)! };
}
const runs = RUNS.map(readRun);

const termKey = (t: string) => normalizeText(t).replace(/\s+/g, "");
const comps = site.competitors.map((c) => nameIdentity(c.name, c.aliases ?? [], c.domain ?? ""));
const sqlTime = (iso: string) => iso.replace("T", " ").slice(0, 19);

/** 홈페이지 스냅샷 → 서비스 runScreening이 받는 응답. 글자·제목·h1·링크만 있는 HTML로 다시 짠다 (검사는 모두 글자 기준) */
function snapshotFetcher(): typeof fetch {
  const h = snap.home;
  const html = `<!doctype html><html><head><title>${h.title}</title>${(h.metaRobots ?? []).join("")}</head><body><h1>${h.h1Html}</h1>`
    + `<main>${String(h.text).replace(/</g, "&lt;")}</main>${(h.links as string[]).map((u) => `<a href="${u}"></a>`).join("")}</body></html>`;
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/robots.txt")) return new Response(snap.robots.body, { status: snap.robots.status });
    const headers: Record<string, string> = { "content-type": "text/html; charset=utf-8" };
    if (h.xRobotsTag) headers["x-robots-tag"] = h.xRobotsTag;
    return new Response(html, { status: h.status, headers });
  }) as typeof fetch;
}

async function buildView(main: ReturnType<typeof readRun>, others: ReturnType<typeof readRun>[]) {
  const { d1 } = createFakeD1();
  const db = d1 as unknown as D1Database;
  const V = MEASUREMENT_SPEC.version; // 화면 쿼리가 현재 사양만 읽으므로 같은 값으로 넣고, 실제 조건(검색 횟수)은 runs 메타로 화면에 밝힌다
  await db.prepare("INSERT INTO categories (id, slug, name) VALUES (1, ?, ?)").bind(`${site.id}-category`, site.blanks["분야"] ?? site.name).run();
  const catRows = main.rows.filter((r) => r.kind === "category");
  const qids = [...new Set(catRows.map((r) => r.qid))].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  const promptId = new Map<string, number>();
  for (const [i, q] of qids.entries()) {
    promptId.set(q, i + 1);
    await db.prepare("INSERT INTO prompts (id, category_id, tier, ordinal, template, spec_version) VALUES (?, 1, 'category', ?, ?, ?)").bind(i + 1, i + 1, catRows.find((r) => r.qid === q)!.prompt, V).run();
  }
  const brandRows = main.rows.filter((r) => r.kind === "brand");
  for (const [i, b] of brandRows.entries()) {
    promptId.set(b.qid, 101 + i);
    await db.prepare("INSERT INTO prompts (id, category_id, tier, ordinal, template, spec_version) VALUES (?, NULL, 'brand', ?, ?, ?)").bind(101 + i, i + 1, b.prompt.replaceAll(site.brandName, "{brand}"), V).run();
  }
  const aliases = [...new Set([site.brandName, ...(site.aliases ?? [])].filter((a) => a && a !== site.name))];
  // 이름은 회사가 정한 표기. 소유 확인 절차는 건너뛴 미리보기라 verified로 넣고 화면 띠에 밝힌다
  await db.prepare("INSERT INTO companies (id, domain, name, aliases_json, category_id, verified_at, consent_required_at) VALUES (1, ?, ?, ?, 1, ?, ?)")
    .bind(site.domain, site.name, JSON.stringify(aliases), sqlTime(main.finishedAt), sqlTime(main.finishedAt)).run();

  let rid = 1;
  let runId = 1;
  const insertRun = async (r: ReturnType<typeof readRun>, tier: "category" | "brand", engine: Engine) => {
    const id = runId++;
    await db.prepare("INSERT INTO measurement_runs (id, category_id, company_id, tier, trigger, spec_version, model, status, started_at, finished_at, engine) VALUES (?, ?, ?, ?, 'on_register', ?, ?, 'done', ?, ?, ?)")
      .bind(id, tier === "category" ? 1 : null, tier === "brand" ? 1 : null, tier, V, r.model, sqlTime(r.startedAt), sqlTime(r.finishedAt), engine).run();
    for (const x of r.rows.filter((y) => y.kind === tier)) {
      const search = { searched: (x.search_count ?? 0) > 0 || (x.searchQueries ?? []).length > 0, queries: x.searchQueries ?? [], results: x.searchResults ?? [], error: (x.searchErrors ?? [])[0] ?? null };
      await db.prepare("INSERT INTO responses (id, run_id, prompt_id, repetition, prompt_text, model, stop_reason, text, citations_json, usage_json, cost_micro_usd, search_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', 0, ?)")
        .bind(rid++, id, promptId.get(x.qid)!, x.rep, x.prompt, x.model, x.truncated ? "max_tokens" : (x.stop_reason ?? "end_turn"), x.text, JSON.stringify(x.citations ?? []), JSON.stringify(search)).run();
    }
    return id;
  };
  const mainRun = await insertRun(main, "category", "claude");
  if (brandRows.length) await insertRun(main, "brand", "claude");
  for (const o of others) if (o.engine !== "claude") await insertRun(o, "category", o.engine);

  // 기본기: 서비스 runScreening 그대로 (스냅샷을 돌려주는 fetcher)
  const who0 = identityOf({ id: 1, domain: site.domain, name: site.name, aliases_json: JSON.stringify(aliases), category_id: 1, verified_at: "x" });
  const screening = await runScreening(who0, await categoryCitedSnippets(db, 1), snapshotFetcher(), await categoryTopQueries(db, 1));
  await db.prepare("INSERT INTO screenings (domain, passed, results_json, created_at) VALUES (?, ?, ?, ?)").bind(site.domain, screening.passed, JSON.stringify(screening), sqlTime(snap.readAt)).run();

  // 출처 페이지 읽기 결과 (본인 PC report.mjs). 이름은 terms로 저장 (서비스와 같은 형식)
  for (const p of pcPages) {
    const ok = p.status !== "unread";
    await db.prepare("INSERT INTO source_checks (run_id, url, ok, reason, terms_json, checked_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(mainRun, p.url, ok ? 1 : 0, ok ? null : (p.reason ?? "unread"), JSON.stringify((p.brands ?? []).map(termKey)), sqlTime(main.finishedAt)).run();
  }

  await rescoreCompany(db, 1);
  const app = createApp({
    mail: { sendMagicLink: async () => {}, sendWeeklyResult: async () => {} },
    fetcher: (async () => new Response("", { status: 404 })) as typeof fetch,
    startMeasurement: async () => "none",
    budgetStatus: async () => ({ ok: true }),
  });
  const env = { DB: d1, TURNSTILE_SECRET: "x", ADMIN_TOKEN: "x".repeat(32), HASH_SALT: "x", SELF_DOMAIN: "contextgeo.app" };
  const res = await app.request(`/api/companies/${site.domain}/report`, { method: "GET" }, env as never);
  if (res.status !== 200) throw new Error(`report ${res.status}: ${await res.text()}`);
  const report = (await res.json()) as Record<string, any>;

  // ── 바꾸는 곳 1·2: 추천 판정 없음 → 경쟁사는 사람이 정한 목록, "이름이 나온 답변 수"로 ──
  const stored: StoredResponse[] = main.rows.filter((r) => r.kind === "category").map((x) => ({
    promptId: x.qid, text: x.text, citationUrls: (x.citations ?? []).map((c) => c.url), recommended: null,
    search: { searched: (x.search_count ?? 0) > 0 || (x.searchQueries ?? []).length > 0, queries: x.searchQueries ?? [], results: x.searchResults ?? [], error: (x.searchErrors ?? [])[0] ?? null },
    truncated: !!x.truncated,
  }));
  const usable = stored.filter(isUsable);
  const who: CompanyIdentity = { name: site.name, aliases, domain: site.domain };
  const rates = brandRates(usable, who, comps);
  report.competitors = rates.map((b) => ({ name: b.name, ours: b.ours, k: b.mentioned.k, n: b.mentioned.n, range: { low: b.mentioned.interval.low, high: b.mentioned.interval.high }, share: b.share, recommended: null }));
  if (report.insights) {
    report.insights.alsoRecommended = rates.filter((b) => !b.ours && b.mentioned.k > 0).map((b) => ({ name: b.name, count: b.mentioned.k })).slice(0, 6);
    report.insights.countBasis = "mentioned";
  }
  // ── 바꾸는 곳 3: 출처 갭을 사람이 정한 경쟁사 목록으로 (서비스는 추천 목록에서 자동 감지) ──
  const { sources, own, answers } = collectSources(stored, who, { limit: 15 });
  const checks = new Map<string, PageCheck>();
  for (const s of sources) {
    const p = pcPages.find((x) => x.url === s.url);
    if (p) checks.set(s.url, { ok: p.status !== "unread", reason: p.status === "unread" ? (p.reason ?? "unread") : undefined, us: p.status === "in", brands: p.brands ?? [] });
  }
  const entries = sourceGap(sources, checks, comps).map((e) => (checks.has(e.url) ? e : { ...e, status: "unread", reason: "not_checked" }));
  report.sourceGap = { runId: mainRun, answers, competitors: site.competitors.map((c) => c.name), entries, own, checked: [...checks.keys()].length, checkedAt: sqlTime(main.finishedAt) };

  // 화면 기준 줄: 서비스 문구는 현재 사양(검색 3회)을 말하므로 이 측정의 실제 조건으로 바꾼다
  if (report.basis) report.basis.text = `${main.engine === "claude" ? "Claude" : "ChatGPT"} API 기준 (웹 검색 답변당 최대 ${main.searchMax ?? "?"}회) · AI 생성 답변 분석 · 앱에서 직접 물을 때와 다를 수 있음`;
  if (report.label) report.label = report.basis?.text ?? report.label;

  // ── 자동 점검 밖에서 같이 본 것 (코드로 센 값만. 해석은 화면에서 '추론' 표시) ──
  const queries = (report.diagnosis?.queries ?? []).map((q: { query: string }) => q.query).filter((q: string) => /[가-힣]/.test(q)).slice(0, 5);
  const koText: string = snap.ko?.text ?? "";
  const koTerms = koText ? queryTermsOn(koText, queries) : [];
  const lev = (a: string, b: string) => {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0]![j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length]![b.length]!;
  };
  const base = site.name.toLowerCase();
  const brandAnswers = main.rows.filter((r) => r.kind === "brand").map((r) => {
    const words = [...new Set((r.text.match(/[A-Za-z][A-Za-z]{3,}/g) ?? []).map((w) => w))];
    const similar = words.filter((w) => w.toLowerCase() !== base && lev(w.toLowerCase(), base) <= 2);
    return { prompt: r.prompt, similar, excerpt: r.text.replace(/\*\*/g, "").replace(/\s+/g, " ").slice(0, 110) };
  });
  const priceNums = koText.match(/[₩]\s?[\d,]{3,}|[\d,]{3,}\s?원/g) ?? [];
  const notes = {
    koTitle: snap.ko?.title ?? null,
    koH1: snap.ko?.h1 ?? null,
    koTerms,
    brandAnswers,
    priceExampleOnly: /표시 값은 예시/.test(koText),
    pricingLine: snap.ko?.pricingLine ?? null,
    koPriceNumbers: priceNums,
    jsonLd: { home: !!snap.home.jsonLd, ko: !!snap.ko?.jsonLd },
    readAt: snap.readAt,
  };

  const meta = (r: ReturnType<typeof readRun>) => ({ engine: r.engine, label: r.label, model: r.model, searchMax: r.searchMax, date: r.startedAt.slice(0, 10), answers: r.rows.filter((x) => x.kind === "category").length });
  return { id: `${main.engine}-${main.startedAt.slice(0, 10)}-${main.searchMax ?? "x"}`, run: meta(main), compare: others.filter((o) => o.engine !== "claude").map(meta), notes, report };
}

const claudeRuns = runs.filter((r) => r.engine === "claude").sort((a, b) => a.startedAt.localeCompare(b.startedAt));
const otherRuns = runs.filter((r) => r.engine !== "claude");
const views = [];
for (const c of claudeRuns) views.push(await buildView(c, otherRuns));
const out = {
  generatedAt: new Date().toISOString(),
  site: { id: site.id, domain: site.domain, name: site.name, category: site.blanks["분야"] ?? null },
  snapshot: { readAt: snap.readAt, ko: snap.ko, sitemap: snap.sitemap, llmsTxtStatus: snap.llmsTxtStatus, jsonLd: snap.home.jsonLd },
  views,
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(`${OUT} 저장 · 화면 ${views.length}개 (${views.map((v) => v.id).join(", ")})`);
