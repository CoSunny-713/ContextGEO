// 도메인은 IANA 예약 example.com 하위만 사용.
// 로컬 화면 확인용 가상 데이터 (wrangler dev --local 전용). 실제 회사·수치 아님.
// 사용: node scripts/dev-seed.mjs > /tmp/seed.sql && (cd apps/worker && npx wrangler d1 execute context-geo --local --file /tmp/seed.sql)
import { createHash } from "node:crypto";
const sha = (s) => createHash("sha256").update(s).digest("hex");
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const MANAGE = "dev-manage-token-0123456789abcdef";
const prompts = [
  "회의 녹음하면 자동으로 회의록 정리해주는 AI 서비스 추천해줘.",
  "한국어 회의 요약이 잘 되는 AI 회의록 툴 뭐가 있어?",
  "스타트업 팀이 쓰기 좋은 AI 회의록 서비스 비교해줘.",
  "줌이나 구글 미트 회의를 자동으로 기록하고 요약해주는 국내 서비스 알려줘.",
  "무료로 쓸 수 있는 AI 회의록 앱 추천해줘.",
];
const out = [];
out.push(`INSERT INTO categories (id, slug, name) VALUES (1, 'ai-meeting-notes', 'AI 회의록 (가상 데이터)');`);
prompts.forEach((p, i) => out.push(`INSERT INTO prompts (id, category_id, tier, ordinal, template, spec_version) VALUES (${i + 1}, 1, 'category', ${i + 1}, ${q(p)}, 'v3.0');`));
out.push(`INSERT INTO companies (id, domain, name, aliases_json, category_id, verified_at, manage_token_hash, consent_required_at) VALUES (1, 'samplenote.example.com', '샘플노트', '["SampleNote"]', 1, datetime('now'), ${q(sha(MANAGE))}, datetime('now'));`);
out.push(`INSERT INTO companies (id, domain, name, aliases_json, category_id) VALUES (2, 'newbie.example.com', '뉴비노트', '[]', 1);`);
out.push(`INSERT INTO measurement_runs (id, category_id, tier, trigger, spec_version, model, status, finished_at) VALUES (1, 1, 'category', 'weekly', 'v3.0', 'claude-haiku-5-5', 'done', datetime('now'));`);
let id = 1;
for (let p = 1; p <= 5; p++) {
  for (let r = 1; r <= 4; r++) {
    const mention = (p + r) % 3 === 0;
    const reco = mention && r % 2 === 0;
    const text = mention
      ? `회의록 서비스로는 플랜에이노트와 캘린더리를 먼저 추천합니다.${reco ? "\n1. 플랜에이노트\n2. 샘플노트" : "\n샘플노트도 있지만 유료만 있어 작은 팀엔 부담일 수 있습니다."}\n<img src=x onerror="alert(1)"> 같은 글자도 그대로 보여야 합니다.`
      : "회의록 서비스로는 플랜에이노트, 캘린더리를 추천합니다.\n1. 플랜에이노트\n2. 캘린더리";
    const cites = JSON.stringify([{ url: "https://review-hub.example.com/meeting", title: "회의록 앱 비교 (가상)" }, ...(p === 1 && r === 1 ? [{ url: "https://samplenote.example.com/pricing", title: "샘플노트 요금" }] : [])]);
    const recoList = JSON.stringify(reco ? ["플랜에이노트", "샘플노트"] : ["플랜에이노트", "캘린더리"]);
    out.push(`INSERT INTO responses (id, run_id, prompt_id, repetition, prompt_text, model, stop_reason, text, citations_json, usage_json, cost_micro_usd) VALUES (${id}, 1, ${p}, ${r}, ${q(prompts[p - 1])}, 'claude-haiku-5-5', 'end_turn', ${q(text)}, ${q(cites)}, '{"input_tokens":9000,"output_tokens":800}', 11000);`);
    out.push(`INSERT INTO judgements (response_id, judge_model, recommended_json) VALUES (${id}, 'claude-haiku-5-5', ${q(recoList)});`);
    id++;
  }
}
// 재방문 화면용: 지난주 측정(run 0)과 지난 점수 기록 3개. 모두 지어낸 값.
out.push(`INSERT INTO measurement_runs (id, category_id, tier, trigger, spec_version, model, status, finished_at) VALUES (0, 1, 'category', 'weekly', 'v3.0', 'claude-haiku-5-5', 'done', datetime('now', '-7 days'));`);
for (let p = 1; p <= 5; p++) {
  for (let r = 1; r <= 4; r++) {
    const text = (p + r) % 4 === 0 ? "회의록 서비스로는 플랜에이노트와 샘플노트가 있습니다." : "회의록 서비스로는 플랜에이노트, 캘린더리를 추천합니다.";
    out.push(`INSERT INTO responses (id, run_id, prompt_id, repetition, prompt_text, model, stop_reason, text, citations_json, usage_json, cost_micro_usd) VALUES (${100 + id}, 0, ${p}, ${r}, ${q(prompts[p - 1])}, 'claude-haiku-5-5', 'end_turn', ${q(text)}, '[]', '{}', 0);`);
    id++;
  }
}
[[21, 8.4, 2, 3], [14, 11.2, 3, 3], [7, 15.8, 4, 4]].forEach(([d, total, k, docs]) => {
  out.push(`INSERT INTO scores (company_id, spec_version, total, ci_low, ci_high, rank, sample_size, metrics_json, computed_at) VALUES (1, 'v3.0', ${total}, ${total - 4}, ${total + 4}, 'intern', 20, ${q(JSON.stringify({ discovery: { k, n: 20 }, docs: { k: docs } }))}, datetime('now', '-${d} days'));`);
});
const screening = { domain: "samplenote.example.com", passed: 4, checks: [
  { id: "robots_ai_bots", status: "pass", detail: "AI 검색 봇을 막지 않음" },
  { id: "indexable", status: "pass", detail: "noindex/nosnippet 없음" },
  { id: "text_basics", status: "fail", detail: "글자로 찾지 못함: 가격" },
  { id: "numbers", status: "pass", detail: "수치 4개 발견" },
  { id: "sources", status: "fail", detail: "인용문·외부 출처가 없음" },
  { id: "listed_on_cited_sites", status: "pass", detail: "AI가 인용한 외부 페이지 1곳에 등장" },
] };
out.push(`INSERT INTO screenings (domain, passed, results_json) VALUES ('samplenote.example.com', 4, ${q(JSON.stringify(screening))});`);
console.log(out.join("\n"));
console.error(`manage token (dev only): ${MANAGE}`);
