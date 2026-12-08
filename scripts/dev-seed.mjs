// 도메인은 IANA 예약 example.com 하위만 사용.
// 로컬 화면 확인용 가상 데이터 (wrangler dev --local 전용). 실제 회사·수치 아님. 측정 사양 v4.1 모양.
// 사용: node scripts/dev-seed.mjs > /tmp/seed.sql && (cd apps/worker && npx wrangler d1 execute context-geo --local --file /tmp/seed.sql)
import { createHash } from "node:crypto";
const sha = (s) => createHash("sha256").update(s).digest("hex");
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const MANAGE = "dev-manage-token-0123456789abcdef";
const V = "v4.1";
const prompts = [
  "회의 녹음하면 자동으로 회의록 정리해주는 AI 서비스 추천해줘.",
  "한국어 회의 요약이 잘 되는 AI 회의록 툴 뭐가 있어?",
  "스타트업 팀이 쓰기 좋은 AI 회의록 서비스 비교해줘.",
  "줌이나 구글 미트 회의를 자동으로 기록하고 요약해주는 국내 서비스 알려줘.",
  "무료로 쓸 수 있는 AI 회의록 앱 추천해줘.",
  "회의 끝나고 회의록 정리하는 데 시간이 너무 오래 걸려. 줄일 방법이나 도구 있어?",
  "회의 녹음을 받아쓰고 할 일까지 뽑아주는 서비스 알려줘.",
  "한국어랑 영어가 섞인 회의도 정확하게 기록해주는 AI 회의록 있어?",
  "팀 5명 정도가 쓸 AI 회의록 서비스, 가격 기준으로 골라줘.",
  "회사 회의 내용을 외부에 맡기기 불안한데, 보안 괜찮은 회의 녹음 요약 서비스 있어?",
];
const brandPrompts = ["{brand} 서비스에 대해 알려줘. 어떤 서비스고 가격과 주요 기능은 어때?", "{brand} 서비스는 누구에게 잘 맞아?", "{brand} 써본 사람들 평가와 장단점 알려줘."];
const queries = ["AI 회의록 추천", "회의록 자동 정리 앱", "회의 요약 툴 비교 2026", "무료 회의록 앱", "회의 녹음 받아쓰기 서비스"];
const out = [];
out.push(`INSERT INTO categories (id, slug, name) VALUES (1, 'ai-meeting-notes', 'AI 회의록 (가상 데이터)');`);
prompts.forEach((p, i) => out.push(`INSERT INTO prompts (id, category_id, tier, ordinal, template, spec_version) VALUES (${i + 1}, 1, 'category', ${i + 1}, ${q(p)}, '${V}');`));
brandPrompts.forEach((p, i) => out.push(`INSERT INTO prompts (id, category_id, tier, ordinal, template, spec_version) VALUES (${101 + i}, NULL, 'brand', ${i + 1}, ${q(p)}, '${V}');`));
out.push(`INSERT INTO companies (id, domain, name, aliases_json, category_id, verified_at, manage_token_hash, consent_required_at) VALUES (1, 'samplenote.example.com', '샘플노트', '["SampleNote"]', 1, datetime('now'), ${q(sha(MANAGE))}, datetime('now'));`);
out.push(`INSERT INTO companies (id, domain, name, aliases_json, category_id) VALUES (2, 'newbie.example.com', '뉴비노트', '[]', 1);`);
// 카테고리 없이 등록한 회사: 브랜드 진단만
out.push(`INSERT INTO companies (id, domain, name, aliases_json, category_id, verified_at, consent_required_at) VALUES (3, 'solo.example.com', '솔로툴', '[]', NULL, datetime('now'), datetime('now'));`);

const trace = (searched, qi, results, error = null) => JSON.stringify({ searched, queries: searched ? [queries[qi % queries.length]] : [], results: results.map((url) => ({ url, title: "가상 페이지" })), error });
const USAGE = '{"input_tokens":9000,"output_tokens":800,"server_tool_use":{"web_search_requests":1}}';

// 이번 주(run 1): 10질문 × 2회. 단계가 고루 나오게 지어낸 값
out.push(`INSERT INTO measurement_runs (id, category_id, tier, trigger, spec_version, model, status, finished_at) VALUES (1, 1, 'category', 'weekly', '${V}', 'claude-haiku-5-5', 'done', datetime('now'));`);
let id = 1;
for (let r = 1; r <= 2; r++) {
  for (let p = 1; p <= 10; p++) {
    const slot = (r - 1) * 10 + p;
    const mention = slot % 4 === 0;
    const reco = mention && slot % 8 === 0;
    const text = mention
      ? `회의록 서비스로는 플랜에이노트와 캘린더리를 먼저 추천합니다.${reco ? "\n1. 플랜에이노트\n2. 샘플노트" : "\n샘플노트도 있지만 유료만 있어 작은 팀엔 부담일 수 있습니다."}\n<img src=x onerror="alert(1)"> 같은 글자도 그대로 보여야 합니다.`
      : "회의록 서비스로는 플랜에이노트, 캘린더리를 추천합니다.\n1. 플랜에이노트\n2. 캘린더리";
    const cites = JSON.stringify([{ url: "https://review-hub.example.com/meeting", title: "회의록 앱 비교 (가상)" }, ...(slot === 4 ? [{ url: "https://samplenote.example.com/pricing", title: "샘플노트 요금" }] : [])]);
    const recoList = JSON.stringify(reco ? ["플랜에이노트", "샘플노트"] : ["플랜에이노트", "캘린더리"]);
    // 검색 안 함 3, 결과에 우리 없음 다수, 결과에 있지만 인용 안 됨 3, 잘림 1
    const results = ["https://review-hub.example.com/meeting", "https://blog.example.com/top5", ...(slot % 7 === 0 ? ["https://samplenote.example.com/"] : [])];
    const search = slot % 6 === 1 ? trace(false, slot, []) : trace(true, slot, results);
    const stop = slot === 19 ? "max_tokens" : "end_turn";
    out.push(`INSERT INTO responses (id, run_id, prompt_id, repetition, prompt_text, model, stop_reason, text, citations_json, usage_json, cost_micro_usd, search_json) VALUES (${id}, 1, ${p}, ${r}, ${q(prompts[p - 1])}, 'claude-haiku-5-5', '${stop}', ${q(text)}, ${q(cites)}, '${USAGE}', 11000, ${q(search)});`);
    out.push(`INSERT INTO judgements (response_id, judge_model, recommended_json) VALUES (${id}, 'claude-haiku-5-5', ${q(recoList)});`);
    id++;
  }
}
// 재방문 화면용: 지난주 측정(run 0)과 지난 점수 기록 3개. 모두 지어낸 값.
out.push(`INSERT INTO measurement_runs (id, category_id, tier, trigger, spec_version, model, status, finished_at) VALUES (0, 1, 'category', 'weekly', '${V}', 'claude-haiku-5-5', 'done', datetime('now', '-7 days'));`);
for (let r = 1; r <= 2; r++) {
  for (let p = 1; p <= 10; p++) {
    const text = (p + r) % 5 === 0 ? "회의록 서비스로는 플랜에이노트와 샘플노트가 있습니다." : "회의록 서비스로는 플랜에이노트, 캘린더리를 추천합니다.";
    out.push(`INSERT INTO responses (id, run_id, prompt_id, repetition, prompt_text, model, stop_reason, text, citations_json, usage_json, cost_micro_usd, search_json) VALUES (${100 + id}, 0, ${p}, ${r}, ${q(prompts[p - 1])}, 'claude-haiku-5-5', 'end_turn', ${q(text)}, '[]', '{}', 0, ${q(trace(true, p, ["https://review-hub.example.com/meeting"]))});`);
    id++;
  }
}
[[21, 8.4, 2, 2], [14, 11.2, 3, 2], [7, 15.8, 4, 3]].forEach(([d, total, k, docs]) => {
  out.push(`INSERT INTO scores (company_id, spec_version, scoring_version, total, ci_low, ci_high, rank, sample_size, metrics_json, computed_at) VALUES (1, '${V}', 's3-provisional', ${total}, ${total - 6}, ${total + 6}, 'intern', 20, ${q(JSON.stringify({ discovery: { k, n: 20 }, docs: { k: docs } }))}, datetime('now', '-${d} days'));`);
});

// 브랜드 진단 (샘플노트, 솔로툴): 이름으로 물었을 때 우리 사이트가 검색 결과에 있었나
const brandRun = (runId, companyId, name, domain, found) => {
  out.push(`INSERT INTO measurement_runs (id, category_id, company_id, tier, trigger, spec_version, model, status, finished_at) VALUES (${runId}, NULL, ${companyId}, 'brand', 'on_register', '${V}', 'claude-haiku-5-5', 'done', datetime('now'));`);
  brandPrompts.forEach((t, i) => {
    const prompt = t.replace("{brand}", name);
    const results = found[i] ? [`https://${domain}/`, "https://blog.example.com/review"] : ["https://blog.example.com/review", "https://other.example.com/"];
    const text = found[i] ? `${name}는 회의 녹음을 요약해 주는 서비스로, 월 9,900원부터입니다.` : `${name}에 대한 정보는 많지 않습니다. 비슷한 이름의 다른 서비스가 검색됩니다.`;
    const cites = found[i] && i === 0 ? JSON.stringify([{ url: `https://${domain}/pricing`, title: "요금" }]) : "[]";
    out.push(`INSERT INTO responses (id, run_id, prompt_id, repetition, prompt_text, model, stop_reason, text, citations_json, usage_json, cost_micro_usd, search_json) VALUES (${1000 + runId * 10 + i}, ${runId}, ${101 + i}, 1, ${q(prompt)}, 'claude-haiku-5-5', 'end_turn', ${q(text)}, ${q(cites)}, '${USAGE}', 11000, ${q(JSON.stringify({ searched: true, queries: [`${name} 가격`], results: results.map((url) => ({ url })), error: null }))});`);
    const claims = found[i] ? [{ field: "price", quote: "월 9,900원부터입니다", verdict: i === 0 ? "wrong" : "correct" }] : [];
    out.push(`INSERT INTO judgements (response_id, judge_model, claims_json) VALUES (${1000 + runId * 10 + i}, 'claude-haiku-5-5', ${q(JSON.stringify(claims))});`);
  });
};
brandRun(10, 1, "샘플노트", "samplenote.example.com", [true, true, false]);
brandRun(11, 3, "솔로툴", "solo.example.com", [false, false, false]);

const check = (id, status, detail) => ({ id, status, detail });
const scored = ["robots_ai_bots", "indexable", "text_basics", "listed_on_cited_sites"];
const screening = (domain, checks, page) => ({ domain, passed: checks.filter((c) => c.status === "pass" && scored.includes(c.id)).length, scored, checks, ...(page ? { page } : {}) });
const sn = screening("samplenote.example.com", [
  check("robots_ai_bots", "pass", "AI 검색 봇을 막지 않음"),
  check("indexable", "pass", "noindex/nosnippet 없음"),
  check("text_basics", "fail", "글자로 찾지 못함: 가격"),
  check("numbers", "pass", "수치 4개 발견"),
  check("sources", "fail", "인용문·외부 출처가 없음"),
  check("listed_on_cited_sites", "pass", "AI가 인용한 외부 페이지 1곳에 등장"),
], {
  title: "Sample | 회의를 더 빠르게",
  h1: "회의는 짧게, 기록은 정확하게",
  nameInHeading: false,
  queryTerms: [
    { query: "AI 회의록 추천", found: ["ai", "회의록"], missing: [] },
    { query: "회의록 자동 정리 앱", found: ["회의록", "자동"], missing: ["정리", "앱"] },
    { query: "회의 녹음 받아쓰기 서비스", found: ["회의", "녹음"], missing: ["받아쓰기", "서비스"] },
  ],
});
const so = screening("solo.example.com", [
  check("robots_ai_bots", "fail", "robots.txt가 막는 봇: Claude-SearchBot"),
  check("indexable", "pass", "noindex/nosnippet 없음"),
  check("text_basics", "pass", "가격·대상·기능이 글자로 있음"),
  check("numbers", "fail", "구체적 수치·통계가 거의 없음"),
  check("sources", "fail", "인용문·외부 출처가 없음"),
  check("listed_on_cited_sites", "unknown", "아직 이 카테고리 측정 데이터가 없음"),
]);
// 등록 전 도메인: 결과 화면 안 소유 확인 패널 확인용
const fr = screening("fresh.example.com", [
  check("robots_ai_bots", "pass", "AI 검색 봇을 막지 않음"),
  check("indexable", "pass", "noindex/nosnippet 없음"),
  check("text_basics", "fail", "글자로 찾지 못함: 가격, 대상"),
  check("numbers", "fail", "구체적 수치·통계가 거의 없음"),
  check("sources", "fail", "인용문·외부 출처가 없음"),
  check("listed_on_cited_sites", "unknown", "아직 이 카테고리 측정 데이터가 없음"),
]);
for (const s of [sn, so, fr]) out.push(`INSERT INTO screenings (domain, passed, results_json) VALUES (${q(s.domain)}, ${s.passed}, ${q(JSON.stringify(s))});`);
console.log(out.join("\n"));
console.error(`manage token (dev only): ${MANAGE}`);
