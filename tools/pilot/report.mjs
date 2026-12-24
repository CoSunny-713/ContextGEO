// Context GEO 파일럿 기준선 리포트. AI 호출 없음 (돈 안 듦). 계산은 저장소 packages/core와 같은 코드(geo-core.mjs).
// 실행 (pilot 폴더에서):
//   node report.mjs --site sites/example.json --results results_example_2026-12-01.jsonl
//   node report.mjs ... --before baseline_example_2026-12-01.json   → 지난 기준선과 비교 (고친 뒤 재측정)
//   node report.mjs ... --no-fetch                                 → 출처 페이지·우리 사이트를 읽지 않음 (오프라인)
// 결과: report_<id>_<날짜>.md (사람이 읽는 보고서), baseline_<id>_<날짜>.json (다음 비교용 숫자)
//
// 웹 페이지를 읽을 때: https만, robots.txt가 막으면 읽지 않음, 페이지당 300KB·10초까지, 본문은 저장하지 않고
// 어떤 이름이 글자로 있는지만 남긴다. 페이지를 LLM에 넣지 않는다.

import fs from "node:fs";
import {
  brandRates, checkPage, clusteredRate, collectSources, compareRates, diagnose, htmlToText, isOwnDomain, isUsable,
  mentions, nameIdentity, observe, robotsDisallows, sourceGap, HOW_TO_GET_IN,
} from "./geo-core.mjs";

const argv = process.argv.slice(2);
const arg = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const SITE_FILE = arg("--site");
const RESULTS = arg("--results");
if (!SITE_FILE || !RESULTS) {
  console.error("사용법: node report.mjs --site sites/example.json --results results_....jsonl [--before baseline_....json] [--no-fetch]");
  process.exit(1);
}
const FETCH = !argv.includes("--no-fetch");
const site = JSON.parse(fs.readFileSync(SITE_FILE, "utf8"));
const before = arg("--before") ? JSON.parse(fs.readFileSync(arg("--before"), "utf8")) : null;

const UA = "ContextGEO-Checker";
const LIMIT = { bytes: 300_000, ms: 10_000, sources: 15 };
/** robots.txt에서 확인할 AI 크롤러 이름 (각 회사 공개 문서 기준. 출처는 저장소 docs/DECISIONS.md) */
const AI_BOTS = ["ClaudeBot", "Claude-SearchBot", "Claude-User", "GPTBot", "OAI-SearchBot", "ChatGPT-User", "PerplexityBot", "Google-Extended"];

// ── 1. 결과 읽기 ──
const lines = fs.readFileSync(RESULTS, "utf8").split("\n").filter((l) => l.trim());
const raw = [];
for (const l of lines) {
  try { raw.push(JSON.parse(l)); } catch { /* 깨진 줄 무시 */ }
}
// 같은 질문·회차가 여러 번(이어하기 중 실패 후 성공) 있으면 마지막 성공만
const byKey = new Map();
for (const r of raw) if (!r.error && typeof r.text === "string") byKey.set(`${r.qid}#${r.rep}`, r);
const done = [...byKey.values()];
const failed = raw.filter((r) => r.error && !byKey.has(`${r.qid}#${r.rep}`)).length;

/** jsonl 한 줄 → 서비스와 같은 저장 형태. 추천 판정(LLM 판정기)은 파일럿에서 돌리지 않으므로 recommended는 null */
const toStored = (r) => ({
  promptId: r.qid,
  text: r.text,
  citationUrls: (r.citations ?? []).map((c) => c.url).filter(Boolean),
  recommended: null,
  search: { searched: (r.search_count ?? 0) > 0 || (r.searchQueries ?? []).length > 0, queries: r.searchQueries ?? [], results: r.searchResults ?? [], error: (r.searchErrors ?? [])[0] ?? null },
  truncated: !!r.truncated,
});

const who = { name: site.name, aliases: [...new Set([site.brandName, ...(site.aliases ?? [])].filter((a) => a && a !== site.name))], domain: site.domain };
const comps = (site.competitors ?? []).map((c) => nameIdentity(c.name, c.aliases ?? [], c.domain ?? ""));
const category = done.filter((r) => r.kind === "category");
const brand = done.filter((r) => r.kind === "brand");
const extra = done.filter((r) => r.kind === "extra");
const rows = category.map(toStored);
const usable = rows.filter(isUsable);

// ── 2. 숫자 ──
const discovery = clusteredRate(usable.map((r) => {
  const o = observe(r, who);
  return { cluster: r.promptId, hit: o.mentioned || o.citesOwnDomain };
}));
const diag = diagnose(rows, who);
const rates = brandRates(rows, who, comps);
const inResults = usable.filter((r) => r.search.results.some((x) => isOwnDomain(x.url, who.domain))).length;

// ── 3. 웹 읽기 (본인 PC에서) ──
function isPublicHost(h) {
  if (!h.includes(".")) return false;
  if (/^[\d.]+$/.test(h) || h.includes(":")) return false; // IP 직접 주소는 읽지 않음
  return !/(^|\.)(localhost|local|internal|lan|home|corp)$/.test(h);
}
async function get(url, maxBytes = LIMIT.bytes) {
  let u;
  try { u = new URL(url); } catch { return { ok: false, reason: "invalid_url" }; }
  if (u.protocol !== "https:" || !isPublicHost(u.hostname)) return { ok: false, reason: "not_public_https" };
  try {
    const res = await fetch(u, { headers: { "user-agent": UA, accept: "text/html,text/plain,*/*" }, redirect: "follow", signal: AbortSignal.timeout(LIMIT.ms) });
    const reader = res.body?.getReader();
    const chunks = [];
    let size = 0;
    while (reader) {
      const { done: end, value } = await reader.read();
      if (end) break;
      size += value.length;
      chunks.push(value);
      if (size >= maxBytes) { await reader.cancel(); break; }
    }
    const body = new TextDecoder().decode(Buffer.concat(chunks).subarray(0, maxBytes));
    return { ok: res.ok, status: res.status, body, finalUrl: res.url, reason: res.ok ? null : `http_${res.status}` };
  } catch (e) {
    return { ok: false, reason: e?.name === "TimeoutError" ? "timeout" : "fetch_failed" };
  }
}
const robotsCache = new Map();
async function robotsOf(host) {
  if (!robotsCache.has(host)) {
    const r = await get(`https://${host}/robots.txt`, 64_000);
    // 404면 규칙 없음(모두 허용). 연결 실패면 모름 → 출처 페이지는 읽지 않는다 (막혔는지 모르는 곳을 두드리지 않게)
    robotsCache.set(host, r.ok ? { text: r.body, state: "found" } : r.status === 404 || r.status === 410 ? { text: "", state: "none" } : { text: "", state: "unknown", reason: r.reason });
  }
  return robotsCache.get(host);
}
async function readPage(url) {
  const u = new URL(url);
  const robots = await robotsOf(u.hostname);
  if (robots.state === "unknown") return { ok: false, reason: `robots_${robots.reason}` };
  if (robotsDisallows(robots.text, UA, u.pathname)) return { ok: false, reason: "robots" };
  const r = await get(url);
  return r.ok ? { ok: true, text: htmlToText(r.body), html: r.body } : { ok: false, reason: r.reason };
}

const { sources, own, answers } = collectSources(rows, who, { limit: LIMIT.sources });
const checks = new Map();
if (FETCH) {
  for (const [i, s] of sources.entries()) {
    process.stdout.write(`출처 페이지 ${i + 1}/${sources.length} ${s.host} ... `);
    const p = await readPage(s.url);
    checks.set(s.url, p.ok ? checkPage(p.text, who, comps) : { ok: false, reason: p.reason, us: false, brands: [] });
    console.log(p.ok ? "읽음" : `못 읽음(${p.reason})`);
  }
}
const gap = sourceGap(sources, checks, comps);

/** 우리 사이트 점검: 코드로 확인되는 것만. 해석이 들어간 줄은 [추론] 표시 */
async function siteCheck() {
  if (!FETCH) return null;
  const robots = await robotsOf(site.domain);
  const pages = [];
  for (const p of site.sitePages ?? ["/"]) {
    const r = await get(`https://${site.domain}${p}`);
    if (!r.ok) { pages.push({ path: p, ok: false, reason: r.reason }); continue; }
    const text = htmlToText(r.body);
    const title = (r.body.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").replace(/\s+/g, " ").trim();
    const h1 = (r.body.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const desc = r.body.match(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i)?.[1] ?? "";
    pages.push({
      path: p, ok: true, chars: text.length, title, h1, desc,
      nameInTitleOrH1: mentions(`${title} ${h1}`, who),
      price: /(\d[\d,]*\s*원|₩\s*\d|\$\s*\d|\d+\s*달러|요금|가격|pricing|price)/i.test(text),
      exampleOnly: /(예시|샘플 가격|example)/i.test(text),
      jsonLd: /application\/ld\+json/i.test(r.body),
      blanks: Object.fromEntries(Object.values(site.blanks).map((b) => [b, text.replace(/\s+/g, "").includes(b.replace(/\s+/g, ""))])),
    });
  }
  const sm = await get(`https://${site.domain}/sitemap.xml`, 1_000_000);
  return {
    robots: robots.state,
    bots: robots.state === "unknown" ? [] : AI_BOTS.map((b) => ({ bot: b, blocked: (site.sitePages ?? ["/"]).some((p) => robotsDisallows(robots.text, b, p)) })),
    pages,
    sitemap: sm.ok ? { urls: (sm.body.match(/<loc>/g) ?? []).length } : { urls: null, reason: sm.reason },
    llmsTxt: (await get(`https://${site.domain}/llms.txt`, 64_000)).ok,
  };
}
const own_site = await siteCheck();

// ── 4. 재측정 기준: 같은 질문 수로 다시 쟀을 때 "올랐다"고 말할 최소 횟수 (피셔 정확검정 단측 5%, 답변 독립 가정) ──
function lnFact(n) { let s = 0; for (let i = 2; i <= n; i++) s += Math.log(i); return s; }
function hyper(a, b, c, d) { return Math.exp(lnFact(a + b) + lnFact(c + d) + lnFact(a + c) + lnFact(b + d) - lnFact(a + b + c + d) - lnFact(a) - lnFact(b) - lnFact(c) - lnFact(d)); }
function fisherUp(k1, n1, k0, n0) {
  let p = 0;
  const m = k1 + k0;
  for (let x = k1; x <= Math.min(m, n1); x++) p += hyper(x, n1 - x, m - x, n0 - (m - x));
  return p;
}
function threshold(k0, n0, n1 = n0) {
  for (let k = k0 + 1; k <= n1; k++) if (fisherUp(k, n1, k0, n0) < 0.05) return { k, p: fisherUp(k, n1, k0, n0) };
  return null;
}
const need = threshold(discovery.k, discovery.n);

// ── 5. 보고서 ──
const pct = (x) => `${Math.round(x * 100)}%`;
const range = (r) => `${pct(r.interval.low)}~${pct(r.interval.high)}`;
const esc = (s) => String(s ?? "").replace(/\s+/g, " ").replace(/[<>|[\]`*_]/g, (c) => `\\${c}`);
const clip = (s, n = 160) => { const t = esc(s); return t.length > n ? `${t.slice(0, n)}…` : t; };
const today = new Date().toISOString().slice(0, 10);
const qText = Object.fromEntries(done.map((r) => [r.qid, r.prompt]));
const STAGE_LABEL = {
  no_search: "검색을 안 하고 기억으로 답함",
  not_found: "검색했지만 우리 페이지가 결과에 없음",
  found_not_cited: "결과에는 있었지만 답에 안 씀",
  mentioned_not_recommended: "답에 이름이 나옴",
  excluded: "판단 제외 (잘림·검색 오류)",
};
const STATUS_LABEL = { gap: "경쟁사만 있음", in: "우리도 있음", none: "아무도 없음", unread: "못 읽음" };
const KIND_LABEL = { competitor: "경쟁사 자기 글", directory: "디렉터리", community: "커뮤니티", blog: "블로그", comparison: "비교·추천 글", article: "기사·기타" };
const cost = done.reduce((s, r) => s + (r.est_cost ?? 0), 0);
const spec = done[0]?.spec ?? {};
if (before && (before.spec?.engine ?? "claude") !== (spec.engine ?? "claude")) {
  console.error(`--before 기준선은 ${before.spec?.engine ?? "claude"} 측정이고 이번 결과는 ${spec.engine ?? "claude"} 측정입니다. 같은 엔진끼리만 비교합니다.`);
  process.exit(1);
}

const L = [];
L.push(`# ${site.brandName ?? site.name}: AI 검색 기준선 (${today})`, "");
L.push(`대상 ${site.domain} · 엔진 ${spec.engine === "openai" ? "ChatGPT API" : "Claude API"} ${spec.model ?? "?"} + 웹 검색 (API 기준. ${spec.engine === "openai" ? "ChatGPT" : "Claude"} 앱 화면과는 다를 수 있음) · 질문 틀 ${done[0]?.templates ?? "?"}`);
L.push(`답변 ${done.length}개 (업종 ${category.length}, 이름 ${brand.length}, 추가 ${extra.length})${failed ? `, 실패 ${failed}개` : ""} · 추정 비용 $${cost.toFixed(3)}`, "");

L.push("## 1. 한 줄 요약", "");
const top = rates.filter((b) => !b.ours && b.mentioned.k > 0).slice(0, 3);
L.push(`업종 질문 ${discovery.n}번 중 ${site.brandName ?? site.name}가 답에 나온 건 **${discovery.k}번** (범위 ${range(discovery)}).${top.length ? ` 같은 답변에서 ${top.map((b) => `${b.name} ${b.mentioned.k}번`).join(", ")}.` : ""}`);
L.push(`검색 결과에 우리 페이지가 잡힌 답변은 ${inResults}개. 가장 많이 막힌 단계는 "${diag.bottleneck ? STAGE_LABEL[diag.bottleneck] : "없음"}".`, "");

L.push("## 2. 어디서 빠졌나 (업종 질문)", "");
L.push("| 단계 | 답변 수 |", "|---|---|");
for (const s of ["no_search", "not_found", "found_not_cited", "mentioned_not_recommended", "excluded"]) L.push(`| ${STAGE_LABEL[s]} | ${diag.stages[s]} |`);
L.push("", "추천 목록에 들었는지는 이 스크립트에서 판정하지 않는다 (서비스의 판정기 몫). 여기서는 이름이 나왔는지만 센다.", "");
L.push("AI가 실제로 던진 검색어 (많은 순):", "");
for (const q of diag.queries.slice(0, 10)) L.push(`- ${esc(q.query)} (${q.count})`);
L.push("", "검색 결과에 자주 잡힌 사이트:", "");
for (const h of diag.resultHosts) L.push(`- ${h.host} ${h.count}번${h.ours ? " (우리)" : ""}`);
L.push("");

L.push("## 3. 같은 답변에서 경쟁사는", "");
L.push("| 이름 | 나온 답변 | 범위 | 언급 점유율 |", "|---|---|---|---|");
for (const b of rates) L.push(`| ${b.ours ? `**${esc(b.name)} (우리)**` : esc(b.name)} | ${b.mentioned.k}/${b.mentioned.n} | ${range(b.mentioned)} | ${pct(b.share)} |`);
L.push("", `경쟁사 목록은 사람이 정한 것 (${esc(site.competitorsSource ?? "출처 미기재")}). 순위가 아니라 같은 답변에서 나온 횟수다.`, "");

L.push("## 4. 출처 갭: AI가 읽은 페이지 중 경쟁사는 있고 우리는 없는 곳", "");
if (!FETCH) L.push("(--no-fetch: 페이지를 읽지 않아 전부 '못 읽음')", "");
L.push(`업종 답변 ${answers}개에서 2번 이상 검색 결과로 잡힌 페이지 ${sources.length}개. "잡힘"은 검색 결과로 받은 횟수, "인용"은 답에 출처로 단 횟수.`, "");
L.push("| 상태 | 페이지 | 유형 | 잡힘/인용 | 페이지에 있는 경쟁사 |", "|---|---|---|---|---|");
for (const e of gap) L.push(`| ${STATUS_LABEL[e.status]}${e.reason ? ` (${e.reason})` : ""} | [${clip(e.title ?? e.host, 50)}](${e.url}) | ${KIND_LABEL[e.kind]} | ${e.retrieved}/${e.cited} | ${e.brands.map(esc).join(", ") || "-"} |`);
L.push("");
const gapKinds = [...new Set(gap.filter((e) => e.status === "gap").map((e) => e.kind))];
if (gapKinds.length) {
  L.push("유형별로 들어가는 방법 [추론: 유형별 일반론. 페이지마다 운영자 정책이 다름]:", "");
  for (const k of gapKinds) L.push(`- ${KIND_LABEL[k]}: ${HOW_TO_GET_IN[k]}`);
  L.push("");
}
L.push(`우리 페이지가 검색 결과로 잡힌 횟수: ${own.length ? own.map((o) => `${o.url} ${o.retrieved}번`).join(", ") : "0"}`, "");

L.push("## 5. 우리 사이트 (코드로 확인한 것)", "");
if (!own_site) L.push("(--no-fetch: 확인 안 함)", "");
else {
  L.push(own_site.robots === "unknown" ? "- robots.txt: 못 읽음 (AI 크롤러 허용 여부 확인 못 함)" : `- robots.txt: ${own_site.robots === "found" ? "있음" : "없음 (모두 허용)"}. 확인한 AI 크롤러 ${own_site.bots.length}종 중 차단: ${own_site.bots.filter((b) => b.blocked).map((b) => b.bot).join(", ") || "없음"}`);
  L.push(`- sitemap.xml: ${own_site.sitemap.urls === null ? `못 읽음 (${own_site.sitemap.reason})` : `주소 ${own_site.sitemap.urls}개`} · llms.txt: ${own_site.llmsTxt ? "있음" : "없음"} (llms.txt가 AI 답변에 영향을 준다는 공개 근거는 확인하지 못함)`);
  for (const p of own_site.pages) {
    if (!p.ok) { L.push(`- ${p.path}: 못 읽음 (${p.reason})`); continue; }
    L.push(`- ${p.path}: 글자 ${p.chars}자${p.chars < 500 ? " ← 서버가 준 HTML에 글이 거의 없음. 화면을 스크립트로만 그리면 검색 도구가 내용을 못 볼 수 있음 [추론]" : ""}`);
    L.push(`  - 제목 "${clip(p.title, 80)}", h1 "${clip(p.h1, 80)}" → 이름 ${p.nameInTitleOrH1 ? "있음" : "**없음**"}`);
    L.push(`  - 설명(meta description): ${p.desc ? `"${clip(p.desc, 100)}"` : "**없음**"} · 구조화 데이터(JSON-LD): ${p.jsonLd ? "있음" : "없음"}`);
    L.push(`  - 가격 표현: ${p.price ? "있음" : "**없음**"}${p.exampleOnly ? " ('예시' 문구가 함께 있음: AI가 실제 가격으로 읽을지 원문 확인)" : ""}`);
    L.push(`  - 질문에 쓴 표현이 본문에 그대로 있나: ${Object.entries(p.blanks).map(([w, y]) => `${w} ${y ? "있음" : "**없음**"}`).join(", ")}`);
  }
  L.push("");
}

L.push("## 6. 이름으로 물었을 때", "");
L.push("| 질문 | 검색 | 결과에 우리 사이트 | 우리 사이트 인용 | 답 앞부분 |", "|---|---|---|---|---|");
for (const r of brand) {
  const s = toStored(r);
  L.push(`| ${esc(r.prompt)} | ${s.search.searched ? "함" : "안 함"} | ${s.search.results.some((x) => isOwnDomain(x.url, who.domain)) ? "있음" : "없음"} | ${s.citationUrls.some((u) => isOwnDomain(u, who.domain)) ? "있음" : "없음"} | ${clip(r.text)} |`);
}
L.push("", "이름으로 물어도 우리 사이트를 못 찾으면 업종 질문 이전에 검색 노출부터 문제다. 답의 사실 오류는 원문을 사람이 확인한다.", "");

if (extra.length) {
  L.push("## 7. 실제 고객 말투 질문 (등장률에 넣지 않음)", "");
  for (const r of extra) {
    const named = comps.filter((c) => mentions(r.text, c)).map((c) => c.name);
    L.push(`- ${r.qid} r${r.rep}: 우리 ${mentions(r.text, who) ? "나옴" : "안 나옴"} · 나온 경쟁사 ${named.join(", ") || "없음"} — "${esc(r.prompt)}"`);
  }
  L.push("");
}

L.push("## 8. 고친 뒤 무엇을 말할 수 있나", "");
if (need) L.push(`같은 질문 ${discovery.n}번으로 다시 쟀을 때 **${need.k}번 이상** 나오면 "올랐다"고 말할 수 있다 (피셔 정확검정 단측 p=${need.p.toFixed(3)}, 답변 독립 가정. 같은 질문 반복은 서로 비슷해서 실제로는 조금 더 필요할 수 있음).`);
else L.push("이번 표본으로는 오름을 판정할 수 없다 (이미 높거나 표본이 작음).");
L.push("- 고친 날짜와 내용을 기록하고, 고친 뒤 1주 이상 지나서 같은 설정으로 다시 잰다. 검색 색인 반영 기간은 사이트마다 달라 몇 주가 걸릴 수 있다 [추론].");
L.push("- 경쟁사 등장률도 같이 비교한다. 우리와 경쟁사가 함께 오르면 엔진 쪽 변화일 수 있어 우리가 고친 효과로 말하지 않는다.");
L.push("- 출처 갭 표의 '경쟁사만 있음'이 '우리도 있음'으로 바뀐 것은 AI 답과 별개로 확인되는 결과다.", "");

let compare = null;
if (before) {
  const b = before.discovery;
  const prev = { ...b, rate: b.n ? b.k / b.n : 0 };
  const change = compareRates(discovery, prev);
  const compMoves = rates.filter((r) => !r.ours).map((r) => {
    const p = before.competitors?.find((x) => x.name === r.name);
    return p ? { name: r.name, change: compareRates(r.mentioned, { ...p.mentioned, rate: p.mentioned.n ? p.mentioned.k / p.mentioned.n : 0 }) } : null;
  }).filter(Boolean);
  const upComps = compMoves.filter((m) => m.change === "up").length;
  const gapNow = new Map(gap.map((e) => [e.url, e.status]));
  const closed = (before.gap ?? []).filter((e) => e.status === "gap" && gapNow.get(e.url) === "in").map((e) => e.url);
  compare = { change, upComps, compMoves, closed };
  L.push(`## 9. 지난 기준선(${before.date})과 비교`, "");
  const word = { up: "올랐다 (오차 범위 밖)", down: "내렸다 (오차 범위 밖)", same: "비슷하다 (오차 범위 안)" }[change];
  L.push(`- 우리: ${b.k}/${b.n} → ${discovery.k}/${discovery.n}, ${word}`);
  L.push(`- 경쟁사 중 함께 오른 곳: ${upComps}/${compMoves.length}${change === "up" && upComps > compMoves.length / 2 ? " ← 절반 넘게 같이 올라 엔진 쪽 변화일 수 있다. 우리 효과로 말하지 않는다" : ""}`);
  L.push(`- 출처 갭에서 우리가 새로 들어간 페이지: ${closed.length ? closed.join(", ") : "없음"}`);
  if (before.spec?.model && before.spec.model !== spec.model) L.push(`- 주의: 엔진 모델이 다르다 (${before.spec.model} → ${spec.model}). 비교 결과를 믿지 말 것`);
  L.push("");
}

L.push("---", "숫자 계산은 Context GEO 저장소 packages/core와 같은 코드. 원문 답변은 결과 jsonl에 그대로 있다.");

const md = `${L.join("\n")}\n`;
const tag = spec.engine === "openai" ? `${site.id}_openai` : site.id; // 엔진이 다르면 파일을 따로 (같은 날 Claude 보고서를 덮지 않게)
const outMd = `report_${tag}_${today}.md`;
const outJson = `baseline_${tag}_${today}.json`;
fs.writeFileSync(outMd, md);
fs.writeFileSync(outJson, JSON.stringify({
  site: site.id, date: today, spec, templates: done[0]?.templates ?? null, answers: done.length, failed,
  discovery: { k: discovery.k, n: discovery.n, deff: discovery.deff, interval: discovery.interval },
  stages: diag.stages, inResults,
  competitors: rates.map((r) => ({ name: r.name, ours: r.ours, mentioned: { k: r.mentioned.k, n: r.mentioned.n, deff: r.mentioned.deff, interval: r.mentioned.interval }, share: r.share })),
  gap: gap.map((e) => ({ url: e.url, host: e.host, kind: e.kind, status: e.status, brands: e.brands, retrieved: e.retrieved, cited: e.cited, reason: e.reason })),
  site_check: own_site, threshold: need, compare,
}, null, 2));
console.log(`\n${outMd}, ${outJson} 저장`);
