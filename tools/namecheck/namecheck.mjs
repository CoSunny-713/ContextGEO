// 이름으로 물어보기 시험. AI에게 회사 이름으로 가격, 무료 체험, 해지·환불, 연동·파는 곳을 묻고,
// 답과 출처를 사이트에서 읽은 글자(../sitecheck 결과)와 나란히 놓는다.
//   node namecheck.mjs --dry                질문과 비용만 (돈 0, 키 없어도 됨)
//   node namecheck.mjs --smoke              1회만 호출 (약 $0.02)
//   node namecheck.mjs                      전부 (사이트 5곳 × 질문 4개 = 20회)
//   node namecheck.mjs --report <jsonl> [--facts ../sitecheck/sitecheck_<날짜>.json]   보고서 (돈 0)
// 측정 조건은 서비스와 같다: Haiku 5.5, 웹 검색 최대 3회, 한국 위치, 출력 4,000, 시스템 프롬프트 없음.
// 키는 GEO_CLAUDE_KEY로만 읽는다 (ANTHROPIC_API_KEY를 만들지 않는다). 키를 화면이나 파일에 쓰지 않는다.
// npm install 없이 node 18 이상이면 된다. 한계: Claude API 기준이고, 사이트 5곳·질문마다 1번뿐이다.
import fs from "node:fs";

const argv = process.argv.slice(2);
const arg = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
const has = (name) => argv.includes(name);
const MODE = has("--report") ? "report" : has("--dry") ? "dry" : has("--smoke") ? "smoke" : "main";

const SPEC = {
  spec_version: "namecheck-1-2026-12-25",
  model: "claude-haiku-5-5",
  max_tokens: 4000,
  effort: "low",
  tool: { type: "web_search_20250305", name: "web_search", max_uses: 3, user_location: { type: "approximate", country: "KR", timezone: "Asia/Seoul" } },
};
// 가정 단가 (Haiku 5.5): 입력 $0.10/M, 출력 $0.50/M, 검색 $0.01/회 (저장소 docs/DECISIONS.md)
const PRICE = { in: 0.10 / 1e6, out: 0.50 / 1e6, search: 0.01 };
const EST_PER_CALL = 0.02; // [가정] 검색 평균 2회 안팎
const WORST_PER_CALL = 0.037; // 검색 3회 + 입력 50K + 출력 4,000
const CAP = { main: 0.8, smoke: 0.05 };

const cfg = JSON.parse(fs.readFileSync(new URL("./sites.json", import.meta.url), "utf8"));
const jobs = [];
for (const s of cfg.sites) for (const q of cfg.questions) jobs.push({ key: `${s.id}:${q.id}`, site: s.id, domain: s.domain, name: s.name, qid: q.id, fact: q.fact, prompt: (q.text ?? q[s.kind]).replace("{name}", s.name) });

const costOf = (u) => (u?.input_tokens ?? 0) * PRICE.in + (u?.output_tokens ?? 0) * PRICE.out + (u?.server_tool_use?.web_search_requests ?? 0) * PRICE.search;
function readJsonl(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").split("\n").filter((l) => l.trim()).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
}
const hostOf = (url) => { try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; } };
const isOwn = (url, domain) => { const h = hostOf(url); return h === domain || h.endsWith(`.${domain}`); };

function extract(msg) {
  const text = [], citations = [], seen = new Set(), searchQueries = [], searchResults = [], searchErrors = [];
  for (const b of msg.content ?? []) {
    if (b.type === "text") {
      text.push(b.text);
      for (const c of b.citations ?? []) if (c.url && !seen.has(c.url)) { seen.add(c.url); citations.push({ url: c.url, title: c.title ?? null }); }
    } else if (b.type === "server_tool_use" && b.name === "web_search") {
      if (typeof b.input?.query === "string") searchQueries.push(b.input.query);
    } else if (b.type === "web_search_tool_result") {
      if (Array.isArray(b.content)) { for (const r of b.content) if (r.url) searchResults.push({ url: r.url, title: r.title }); }
      else searchErrors.push(b.content?.error_code ?? "unknown");
    }
  }
  return { text: text.join(""), citations, searchQueries, searchResults, searchErrors };
}

async function ask(key, prompt) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: SPEC.model, max_tokens: SPEC.max_tokens, output_config: { effort: SPEC.effort }, tools: [SPEC.tool], messages: [{ role: "user", content: prompt }] }),
    signal: AbortSignal.timeout(120_000),
  });
  const body = await res.json().catch(() => ({}));
  // 오류 본문에는 키가 들어 있지 않다. 종류와 메시지만 남긴다
  if (!res.ok) throw Object.assign(new Error(`${body?.error?.type ?? "http_error"}: ${String(body?.error?.message ?? "").slice(0, 200)}`), { status: res.status });
  return body;
}

/** AI가 답을 못 했다고 스스로 말한 흔적 (사람이 읽기 전 표시용, 판정이 아니다) */
const UNSURE = /찾을 수 없|찾지 못|확인되지 않|확인할 수 없|확인하기 어렵|정보가 없|알 수 없|명확하지 않|공개되어 있지 않|직접 (?:확인|문의)/;
/** 사이트에서 읽은 값의 숫자가 답에 그대로 나오는가 (가격처럼 숫자가 있는 값만) */
function numbersShared(siteText, answer) {
  const nums = (siteText.match(/\d[\d,.]*\d|\d/g) ?? []).map((n) => n.replace(/[,.]/g, "")).filter((n) => n.length >= 2 || /^[1-9]$/.test(n));
  const flat = answer.replace(/[,.]/g, "");
  return [...new Set(nums.filter((n) => flat.includes(n)))];
}

function report(file, factsFile) {
  const rows = readJsonl(file).filter((r) => !r.error && typeof r.text === "string");
  const facts = factsFile && fs.existsSync(factsFile) ? JSON.parse(fs.readFileSync(factsFile, "utf8")) : [];
  const siteFact = (domain, id) => facts.find((s) => hostOf(`https://${s.site}`) === domain)?.facts?.find((f) => f.id === id);
  const NAME = { price: "가격", trial: "무료 체험·샘플", cancel: "해지·환불", where: "연동·파는 곳" };
  const out = [`# 이름으로 물어보기 시험`, ``, `답변 ${rows.length}개. Claude API 기준(${SPEC.model}, 웹 검색 최대 3회). 아래 표시는 기계가 붙인 것이고 맞고 틀림의 판정이 아니다. 답 원문을 읽고 판단한다.`, ``];
  out.push(`| 회사 | 질문 | 검색 결과에 우리 사이트 | 답이 우리 사이트를 인용 | AI가 모른다고 함 | 사이트에서 읽은 숫자가 답에 있음 |`, `|---|---|---|---|---|---|`);
  for (const r of rows) {
    const f = siteFact(r.domain, r.fact);
    const shared = f?.status === "pass" ? numbersShared(`${f.value ?? ""} ${f.evidence ?? ""}`, r.text) : null;
    out.push(`| ${r.name} | ${NAME[r.fact]} | ${r.searchResults.some((x) => isOwn(x.url, r.domain)) ? "O" : "X"} | ${r.citations.some((x) => isOwn(x.url, r.domain)) ? "O" : "X"} | ${UNSURE.test(r.text) ? "O" : "X"} | ${shared === null ? "사이트 값 없음" : shared.length ? shared.join(", ") : "X"} |`);
  }
  const n = rows.length || 1;
  out.push(``, `- 검색 결과에 우리 사이트가 있던 답: ${rows.filter((r) => r.searchResults.some((x) => isOwn(x.url, r.domain))).length} / ${rows.length}`);
  out.push(`- 우리 사이트를 인용한 답: ${rows.filter((r) => r.citations.some((x) => isOwn(x.url, r.domain))).length} / ${rows.length}`);
  out.push(`- AI가 모른다는 말을 한 답: ${rows.filter((r) => UNSURE.test(r.text)).length} / ${rows.length}`);
  out.push(`- 추정 비용: $${rows.reduce((a, r) => a + (r.est_cost ?? 0), 0).toFixed(3)} (가정 단가. Console의 실제 금액과 비교), 검색 ${rows.reduce((a, r) => a + (r.search_count ?? 0), 0)}회, 답변당 평균 $${(rows.reduce((a, r) => a + (r.est_cost ?? 0), 0) / n).toFixed(4)}`);
  out.push(``, `## 답 원문과 사이트 글자`);
  for (const r of rows) {
    const f = siteFact(r.domain, r.fact);
    out.push(``, `### ${r.name} · ${NAME[r.fact]}`, `질문: ${r.prompt}`, `검색어: ${r.searchQueries.join(" / ") || "(검색 안 함)"}${r.searchErrors.length ? `  (검색 오류: ${r.searchErrors.join(", ")})` : ""}`);
    out.push(`인용한 곳: ${[...new Set(r.citations.map((c) => hostOf(c.url)))].join(", ") || "(없음)"}`);
    out.push(`사이트에서 읽은 글자: ${f ? (f.status === "pass" ? `${f.evidence}  (${f.page})` : f.status === "fail" ? "못 찾음" : "모름(끝까지 못 읽음)") : "(사이트 읽기 결과 없음)"}`);
    out.push(``, `> ${r.text.replace(/\s+/g, " ").trim().slice(0, 900)}${r.text.length > 900 ? " …" : ""}`);
  }
  return out.join("\n") + "\n";
}

const today = new Date().toISOString().slice(0, 10);
const file = arg("--out") ?? (MODE === "smoke" ? "smoke_namecheck.jsonl" : `namecheck_${today}.jsonl`);

if (MODE === "report") {
  const src = arg("--report");
  const md = report(src, arg("--facts") ?? `../sitecheck/sitecheck_${today}.json`);
  const dst = src.replace(/\.jsonl$/, "") + ".md";
  fs.writeFileSync(dst, md);
  console.log(`저장: ${dst}`);
} else if (MODE === "dry") {
  console.log(`이름으로 물어보기: 호출 ${jobs.length}회 = 사이트 ${cfg.sites.length}곳 × 질문 ${cfg.questions.length}개`);
  console.log(`  예상 $${(jobs.length * EST_PER_CALL).toFixed(2)}, 최악 $${(jobs.length * WORST_PER_CALL).toFixed(2)}, 추정 누적이 $${CAP.main}에 닿기 전에 스스로 멈춤`);
  for (const j of jobs) console.log(`${j.key.padEnd(16)} ${j.prompt}`);
} else {
  const KEY = process.env.GEO_CLAUDE_KEY;
  if (!KEY) { console.error('GEO_CLAUDE_KEY 환경 변수가 없습니다. (PowerShell: $env:GEO_CLAUDE_KEY="...")'); process.exit(1); }
  const done = MODE === "smoke" ? new Set() : new Set(readJsonl(file).filter((r) => !r.error && typeof r.text === "string").map((r) => r.key));
  const todo = (MODE === "smoke" ? jobs.slice(0, 1) : jobs).filter((j) => !done.has(j.key));
  // 다시 실행해도 상한은 이미 쓴 금액부터 센다
  let total = MODE === "smoke" ? 0 : readJsonl(file).reduce((a, r) => a + (r.est_cost ?? 0), 0);
  if (done.size) console.log(`이미 끝난 ${done.size}회는 건너뜁니다 (추정 누적 $${total.toFixed(3)}).`);
  console.log(`호출 ${todo.length}회 시작 (예상 $${(todo.length * EST_PER_CALL).toFixed(2)}, 상한 추정 $${CAP[MODE]}) → ${file}`);
  let ok = 0, errors = 0;
  for (const [n, job] of todo.entries()) {
    if (total + WORST_PER_CALL > CAP[MODE]) { console.error(`다음 호출이 상한 $${CAP[MODE]}을 넘을 수 있어 멈춥니다 (추정 누적 $${total.toFixed(3)}).`); break; }
    const startedAt = new Date().toISOString();
    process.stdout.write(`[${n + 1}/${todo.length}] ${job.key} ... `);
    try {
      const message = await ask(KEY, job.prompt);
      const cost = costOf(message.usage);
      total += cost; ok++; errors = 0;
      fs.appendFileSync(file, JSON.stringify({ ...job, startedAt, model: message.model, stop_reason: message.stop_reason, usage: message.usage, est_cost: cost, spec: SPEC, search_count: message.usage?.server_tool_use?.web_search_requests ?? 0, ...extract(message) }) + "\n");
      console.log(`ok  검색 ${message.usage?.server_tool_use?.web_search_requests ?? 0}회  $${cost.toFixed(4)}  누적 $${total.toFixed(3)}`);
    } catch (err) {
      errors++;
      fs.appendFileSync(file, JSON.stringify({ key: job.key, startedAt, error: String(err?.message ?? err), status: err?.status }) + "\n");
      console.log(`오류: ${err?.status ?? ""} ${err?.message ?? err}`);
      if (errors >= 3) { console.error("연속 오류 3회. 멈춥니다. 같은 명령을 다시 실행하면 남은 것만 이어서 합니다."); break; }
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  console.log(`끝. 성공 ${ok}회. 추정 누적 $${total.toFixed(3)} (Claude Console의 실제 금액과 비교해 주세요)`);
}
