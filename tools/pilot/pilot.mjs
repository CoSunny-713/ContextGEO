// Context GEO 파일럿 측정 (아무 사이트나: 설정 파일 하나). 측정 사양은 저장소 v4.0과 같다.
// 실행 (pilot 폴더에서):
//   node pilot.mjs --site sites/example.json --dry     → 호출 없이 질문 목록과 예상 비용 (키 없어도 됨). 돈 쓰기 전에 질문을 눈으로 확인
//   node pilot.mjs --site sites/example.json --smoke   → 1회만 호출해 설정·비용 확인
//   node pilot.mjs --site sites/example.json           → 본 측정 (업종 10×2 + 이름 3 + 추가 질문×2)
//   위 명령 끝에 --engine openai 를 붙이면 같은 질문을 ChatGPT API(웹 검색)로 묻는다. 키는 GEO_OPENAI_KEY
// 결과: results_<id>_<날짜>.jsonl. 응답 원문, 인용, 검색어, 검색 결과, 종료 사유, usage를 전부 저장한다.
// 안전장치: 추정 누적 비용이 상한을 넘으면 중단. 연속 오류 3회면 중단. 이미 끝난 호출은 건너뛴다(이어하기, 이중 과금 없음).
// 키는 ANTHROPIC_API_KEY가 아닌 GEO_CLAUDE_KEY로만 읽는다 (Claude Code 과금 전환 방지). ChatGPT는 OPENAI_API_KEY가 아닌 GEO_OPENAI_KEY.

import fs from "node:fs";
import path from "node:path";

const argv = process.argv.slice(2);
const arg = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const MODE = argv.includes("--dry") ? "dry" : argv.includes("--smoke") ? "smoke" : "main";
const ENGINE = arg("--engine") ?? "claude";
if (ENGINE !== "claude" && ENGINE !== "openai") {
  console.error("--engine 은 claude 또는 openai 만 됩니다. (Gemini는 약관 문제로 아직 없음)");
  process.exit(1);
}
const SITE_FILE = arg("--site");
if (!SITE_FILE) {
  console.error("사용법: node pilot.mjs --site sites/example.json [--dry | --smoke]");
  process.exit(1);
}
const site = JSON.parse(fs.readFileSync(SITE_FILE, "utf8"));
const templates = JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "templates.json"), "utf8"));

// ── 측정 사양 (저장소 packages/core/src/spec.ts v4.0과 같은 값) ──
const SPEC = {
  spec_version: "pilot-v4-site-2026-12-01",
  model: "claude-haiku-5-5",
  max_tokens: 4000,
  effort: "low",
  tool: {
    type: "web_search_20250305",
    name: "web_search",
    max_uses: 3, // 서비스 측정 사양 v4.1과 같음 (2026-12-08)
    user_location: { type: "approximate", country: "KR", timezone: "Asia/Seoul" },
  },
};
// ChatGPT: 저장소 packages/core/src/engines.ts (openai-1)와 같은 값. 질문·출력 상한·검색 상한·위치는 Claude와 같다
const SPEC_OPENAI = {
  spec_version: "pilot-v4.1-openai-1-2026-12-08",
  engine: "openai",
  model: arg("--model") ?? "gpt-6-luna", // 웹 검색 지원 여부는 --smoke로 확인 [미확인]
  max_output_tokens: 4000,
  max_tool_calls: 3,
  tool: { type: "web_search", user_location: { type: "approximate", country: "KR", timezone: "Asia/Seoul" } },
  include: ["web_search_call.action.sources"],
};
// 100만 토큰당 달러 (developers.openai.com 가격표, 2026-11-29 열람. pilot_openai.mjs와 같은 표). 검색 1회 $0.01
const OPENAI_PRICES = {
  "gpt-6-luna": { in: 0.05, cached: 0.005, out: 0.25 },
  "gpt-6.1-terra": { in: 0.5, cached: 0.025, out: 2.5 },
};
// 가정 단가 (Haiku 5.5): 입력 $0.10/M, 출력 $0.50/M, 검색 $0.01/회 (저장소 docs/DECISIONS.md). 실측으로 검증한다.
const PRICE = { in: 0.10 / 1e6, out: 0.50 / 1e6, search: 0.01 };
// [가정] Claude: 검색 평균 2회 안팎 (v4.0 검색 1회 실측은 호출당 약 $0.012). ChatGPT: 11-29 시험 추정 호출당 약 $0.033(검색 약 3회)
const EST_PER_CALL = ENGINE === "openai" ? 0.03 : 0.02;
const WORST_PER_CALL = ENGINE === "openai" ? 0.034 : 0.037; // 검색 3회 + 입력 50K + 출력 4,000
const COST_CAP = { main: 1.0, smoke: 0.05 };
if (ENGINE === "openai" && !OPENAI_PRICES[SPEC_OPENAI.model]) {
  console.error(`가격표에 없는 모델입니다: ${SPEC_OPENAI.model}. 쓸 수 있는 값: ${Object.keys(OPENAI_PRICES).join(", ")}`);
  process.exit(1);
}

/** 빈칸 채우기. 빈칸 바로 뒤에 받침 따라 바뀌는 조사가 오지 않게 틀을 썼다 */
function fill(text, vars) {
  return text.replace(/\{(분야|대상|일|brand)\}/g, (_, k) => {
    const v = vars[k];
    if (!v) throw new Error(`빈칸 ${k}가 설정 파일에 없습니다`);
    return v;
  });
}

function buildJobs() {
  const vars = { ...site.blanks, brand: site.brandName ?? site.name };
  const category = templates.category.map((t) => {
    const o = site.override?.[t.id];
    return { qid: t.id, intent: t.intent, prompt: fill(o?.text ?? t.text, vars), overridden: !!o };
  });
  const jobs = [];
  // 회차를 바깥 루프로: 같은 질문의 반복이 연달아 나오지 않게 (실제 서비스는 다른 날에 실행)
  for (const rep of [1, 2]) for (const q of category) jobs.push({ kind: "category", ...q, rep });
  templates.brand.forEach((t, i) => jobs.push({ kind: "brand", qid: `B${i + 1}`, prompt: fill(t, vars), rep: 1 }));
  for (const rep of [1, 2]) for (const x of site.extra ?? []) jobs.push({ kind: "extra", qid: x.id, prompt: x.text, rep });
  return jobs;
}

/** 응답에서 본문, 인용, 검색어, 검색 결과를 뽑는다. 원본은 raw_content에 그대로 남긴다. */
function extract(msg) {
  const text = [];
  const citations = [];
  const seen = new Set();
  const searchQueries = [];
  const searchResults = [];
  const searchErrors = [];
  for (const b of msg.content) {
    if (b.type === "text") {
      text.push(b.text);
      for (const c of b.citations ?? []) {
        if (c.url && !seen.has(c.url)) {
          seen.add(c.url);
          citations.push({ url: c.url, title: c.title ?? null, citedText: c.cited_text ?? null });
        }
      }
    } else if (b.type === "server_tool_use" && b.name === "web_search") {
      if (typeof b.input?.query === "string") searchQueries.push(b.input.query);
    } else if (b.type === "web_search_tool_result") {
      if (Array.isArray(b.content)) {
        for (const r of b.content) if (r.url) searchResults.push({ url: r.url, title: r.title });
      } else {
        searchErrors.push(b.content?.error_code ?? "unknown");
      }
    }
  }
  return { text: text.join(""), citations, searchQueries, searchResults, searchErrors };
}

function costOf(usage) {
  const searches = usage?.server_tool_use?.web_search_requests ?? 0;
  return (usage?.input_tokens ?? 0) * PRICE.in + (usage?.output_tokens ?? 0) * PRICE.out + searches * PRICE.search;
}

/** ChatGPT(Responses API) 응답을 Claude 결과와 같은 필드로. report.mjs가 그대로 읽는다. 원본은 raw_output에 */
function extractOpenAi(resp) {
  const text = [];
  const citations = [];
  const seenCite = new Set();
  const searchQueries = [];
  const searchResults = [];
  const seenResult = new Set();
  const searchErrors = [];
  let searchCalls = 0;
  for (const item of resp.output ?? []) {
    if (item.type === "web_search_call") {
      searchCalls++;
      if (item.status === "failed") searchErrors.push("search_failed");
      const a = item.action ?? {};
      if (typeof a.query === "string") searchQueries.push(a.query);
      if (Array.isArray(a.queries)) searchQueries.push(...a.queries.filter((q) => typeof q === "string"));
      for (const src of a.sources ?? []) if (src?.url && !seenResult.has(src.url)) { seenResult.add(src.url); searchResults.push({ url: src.url, title: src.title }); }
    } else if (item.type === "message") {
      for (const c of item.content ?? []) {
        if (c.type !== "output_text") continue;
        text.push(c.text ?? "");
        for (const an of c.annotations ?? []) {
          if (an.type === "url_citation" && an.url && !seenCite.has(an.url)) { seenCite.add(an.url); citations.push({ url: an.url, title: an.title ?? null, citedText: null }); }
        }
      }
    }
  }
  return { text: text.join(""), citations, searchQueries, searchResults, searchErrors, searchCalls };
}

function openAiCost(usage, searchCalls) {
  const p = OPENAI_PRICES[SPEC_OPENAI.model];
  const input = usage?.input_tokens ?? 0;
  const cached = Math.min(input, usage?.input_tokens_details?.cached_tokens ?? 0);
  return ((input - cached) * p.in + cached * p.cached + (usage?.output_tokens ?? 0) * p.out) / 1e6 + searchCalls * PRICE.search;
}

async function askOpenAi(key, prompt) {
  const res = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(120_000),
    body: JSON.stringify({ model: SPEC_OPENAI.model, input: prompt, max_output_tokens: SPEC_OPENAI.max_output_tokens, max_tool_calls: SPEC_OPENAI.max_tool_calls,
      tools: [SPEC_OPENAI.tool], include: SPEC_OPENAI.include, store: false }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(body?.error?.message ?? `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return body;
}

function alreadyDone(file) {
  const done = new Set();
  if (!fs.existsSync(file)) return done;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line);
      if (!r.error && typeof r.text === "string") done.add(`${r.qid}#${r.rep}`);
    } catch { /* 깨진 줄은 무시 */ }
  }
  return done;
}

async function main() {
  const all = buildJobs();
  const today = new Date().toISOString().slice(0, 10);
  const tag = ENGINE === "openai" ? `${site.id}_openai` : site.id;
  const file = arg("--out") ?? (MODE === "smoke" ? `smoke_${tag}.jsonl` : `results_${tag}_${today}.jsonl`);

  if (MODE === "dry") {
    console.log(`${site.id} (${site.domain}) 질문 ${all.length}회: 업종 ${all.filter((j) => j.kind === "category").length} + 이름 ${all.filter((j) => j.kind === "brand").length} + 추가 ${all.filter((j) => j.kind === "extra").length}`);
    console.log(`  예상 $${(all.length * EST_PER_CALL).toFixed(2)}, 최악 $${(all.length * WORST_PER_CALL).toFixed(2)}, 중단 기준 $${COST_CAP.main}`);
    console.log(`  결과 파일: ${file}`);
    for (const j of all) console.log(`${j.qid.padEnd(4)} r${j.rep}  ${j.prompt}${j.overridden ? "   (업종 맞춤 문장)" : ""}`);
    return;
  }

  const KEY_NAME = ENGINE === "openai" ? "GEO_OPENAI_KEY" : "GEO_CLAUDE_KEY";
  const KEY = process.env[KEY_NAME];
  if (!KEY) {
    console.error(`${KEY_NAME} 환경 변수가 없습니다.`);
    process.exit(1);
  }
  const client = ENGINE === "claude" ? new (await import("@anthropic-ai/sdk")).default({ apiKey: KEY, maxRetries: 1, timeout: 120_000 }) : null;
  if (ENGINE === "openai") console.log(`엔진: ChatGPT API (${SPEC_OPENAI.model}, 웹 검색 최대 ${SPEC_OPENAI.max_tool_calls}회)`);

  const cap = COST_CAP[MODE];
  const done = MODE === "smoke" ? new Set() : alreadyDone(file);
  const jobs = (MODE === "smoke" ? all.slice(0, 1) : all).filter((j) => !done.has(`${j.qid}#${j.rep}`));
  if (done.size > 0) console.log(`이미 끝난 ${done.size}회는 건너뜁니다.`);
  if (jobs.length === 0) {
    console.log("남은 호출이 없습니다.");
    return;
  }
  console.log(`호출 ${jobs.length}회 시작 (예상 $${(jobs.length * EST_PER_CALL).toFixed(2)}, 중단 기준 추정 $${cap}) → ${file}`);

  let total = 0;
  let ok = 0;
  let consecutiveErrors = 0;
  for (const [n, job] of jobs.entries()) {
    if (total > cap) {
      console.error(`추정 누적 비용 $${total.toFixed(3)} > $${cap}. 중단합니다.`);
      break;
    }
    const startedAt = new Date().toISOString();
    console.log(`[${n + 1}/${jobs.length}] ${job.qid} r${job.rep} 호출 중... (30초 넘게 걸릴 수 있어요)`);
    try {
      if (ENGINE === "openai") {
        const resp = await askOpenAi(KEY, job.prompt);
        const ex = extractOpenAi(resp);
        const cost = openAiCost(resp.usage, ex.searchCalls);
        const truncated = resp.status === "incomplete" && resp.incomplete_details?.reason === "max_output_tokens";
        total += cost;
        ok++;
        consecutiveErrors = 0;
        const { searchCalls, ...fields } = ex;
        fs.appendFileSync(file, JSON.stringify({ site: site.id, ...job, spec: SPEC_OPENAI, templates: templates.version, startedAt, model: resp.model, stop_reason: truncated ? "max_tokens" : resp.status,
          truncated, search_count: searchCalls, usage: resp.usage, est_cost: cost, ...fields, raw_output: resp.output }) + "\n");
        const flags = [truncated ? "잘림" : "", searchCalls === 0 ? "검색 안 함" : "", ex.searchErrors.length ? "검색 오류" : ""].filter(Boolean).join(", ");
        console.log(`    ok  검색 ${searchCalls}회  입력 ${resp.usage?.input_tokens ?? "?"} / 출력 ${resp.usage?.output_tokens ?? "?"} 토큰  $${cost.toFixed(4)}  누적 $${total.toFixed(3)}${flags ? `  [${flags}]` : ""}`);
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      const msg = await client.messages.create({
        model: SPEC.model,
        max_tokens: SPEC.max_tokens,
        output_config: { effort: SPEC.effort },
        tools: [SPEC.tool],
        messages: [{ role: "user", content: job.prompt }],
      });
      const cost = costOf(msg.usage);
      const ex = extract(msg);
      const searches = msg.usage?.server_tool_use?.web_search_requests ?? 0;
      total += cost;
      ok++;
      consecutiveErrors = 0;
      fs.appendFileSync(file, JSON.stringify({ site: site.id, ...job, spec: SPEC, templates: templates.version, startedAt, model: msg.model, stop_reason: msg.stop_reason,
        truncated: msg.stop_reason === "max_tokens", search_count: searches, usage: msg.usage, est_cost: cost, ...ex, raw_content: msg.content }) + "\n");
      const flags = [msg.stop_reason === "max_tokens" ? "잘림" : "", searches === 0 ? "검색 안 함" : "", ex.searchErrors.length ? `검색 오류 ${ex.searchErrors.join(",")}` : ""].filter(Boolean).join(", ");
      console.log(`    ok  검색 ${searches}회  입력 ${msg.usage?.input_tokens ?? "?"} / 출력 ${msg.usage?.output_tokens ?? "?"} 토큰  $${cost.toFixed(4)}  누적 $${total.toFixed(3)}${flags ? `  [${flags}]` : ""}`);
    } catch (err) {
      consecutiveErrors++;
      fs.appendFileSync(file, JSON.stringify({ site: site.id, ...job, spec: ENGINE === "openai" ? SPEC_OPENAI : SPEC, startedAt, error: String(err?.message ?? err), status: err?.status }) + "\n");
      console.error(`    오류: ${err?.status ?? ""} ${err?.message ?? err}`);
      if (consecutiveErrors >= 3) {
        console.error("연속 오류 3회. 중단합니다. 같은 명령을 다시 실행하면 남은 것만 이어서 합니다.");
        break;
      }
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  console.log(`끝. 성공 ${ok}회. 추정 총비용 $${total.toFixed(3)}, 호출당 평균 $${(ok ? total / ok : 0).toFixed(4)} (${ENGINE === "openai" ? "OpenAI" : "Claude Console"} 사용 내역의 실제 금액과 비교해 주세요)`);
  console.log(`다음: node report.mjs --site ${SITE_FILE} --results ${file}`);
}

main();
