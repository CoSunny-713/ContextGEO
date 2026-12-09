import { describe, expect, it } from "vitest";
import type { Report } from "../api";
import { buildActions, type Action } from "./actions";

const base: Report = {
  domain: "x.example.com",
  registered: true,
  name: "엑스노트",
  screening: {
    domain: "x.example.com",
    passed: 2,
    checks: [
      { id: "robots_ai_bots", status: "fail", detail: "robots.txt가 막는 봇: Claude-SearchBot" },
      { id: "indexable", status: "pass", detail: "noindex/nosnippet 없음" },
      { id: "text_basics", status: "fail", detail: "글자로 찾지 못함: 가격" },
      { id: "numbers", status: "fail", detail: "구체적 수치·통계가 거의 없음" },
      { id: "sources", status: "pass", detail: "외부 링크 2개" },
      { id: "listed_on_cited_sites", status: "pass", detail: "1곳" },
    ],
    page: { title: "Home", h1: "더 빠른 회의", nameInHeading: false, queryTerms: [{ query: "회의록 보안 서비스", found: ["회의록"], missing: ["보안"] }, { query: "AI 회의록 추천", found: ["ai", "회의록"], missing: [] }] },
  },
  diagnosis: {
    stages: { excluded: 0, unknown: 0, no_search: 2, not_found: 12, found_not_cited: 1, mentioned_not_recommended: 3, recommended: 2 },
    judged: 20, searched: 18, queries: [], bottleneck: "not_found",
    resultHosts: [{ host: "review.example.com", count: 14, ours: false }, { host: "x.example.com", count: 1, ours: true }],
  },
  brand: { measuredAt: "", responses: 3, ownInResults: 0, ownCited: 0, traced: 3, answers: [], claims: { correct: 1, wrong: 1, total: 2, wrongQuotes: [{ field: "price", quote: "무료로만 제공돼요" }] } },
};

describe("먼저 할 일 (내 사이트 데이터로만)", () => {
  const acts = buildActions(base);
  const by = (id: string) => acts.find((x) => x.id === id)!;
  it("바로 확인되는 것은 사이트 점검 점수 항목만, 나머지는 다음 측정", () => {
    expect(acts.filter((x) => x.now).map((x) => x.id)).toEqual(["robots", "text-basics"]);
    expect(by("robots").check).toContain("+3.3점");
  });
  it("순서: 읽는 걸 막는 설정 → 이름 → 밖에서 언급 → 페이지에 덧붙이기 → 틀린 정보 → 참고", () => {
    expect(acts.map((x) => x.id)).toEqual(["robots", "name-search", "outside-hosts", "query-terms", "text-basics", "wrong-price", "numbers"]);
  });
  it("AI 검색어 중 홈페이지에 없는 낱말을 원문 그대로 근거로", () => {
    const t = by("query-terms");
    expect(t.steps.join(" ")).toContain("‘보안’");
    expect(t.pairs).toEqual({ ours: "Home", theirs: ["회의록 보안 서비스"] });
    expect(t.why).toBe("AI가 쓴 검색어 ‘회의록 보안 서비스’의 낱말 중 ‘보안’이 홈페이지 글자에 없어요.");
    expect(t.inferred).toBe(true);
  });
  it("페이지에 덧붙이는 일은 첫 화면 문구·디자인을 바꾸라고 하지 않는다", () => {
    expect(by("query-terms").steps[0]).toContain("첫 화면 문구를 바꾸라는 말이 아니에요");
    expect(by("name-search").steps.at(-1)).toContain("화면은 그대로예요");
    // 구조화 데이터는 권하지 않는다: 대조 실험에서 AI 인용이 늘지 않았다 (DECISIONS 2026-12-09)
    for (const a of acts) expect(`${a.title} ${a.steps.join(" ")}`).not.toMatch(/JSON-LD|구조화 데이터/);
    for (const a of acts) expect(`${a.title} ${a.steps.join(" ")}`).not.toMatch(/첫 화면(에|을) .*(넣기|바꾸기|고치기)/);
  });
  it("제목에 서비스 이름이 없으면 지금 제목과 이름 검색 결과를 근거로", () => {
    const t = by("name-search");
    expect(t.steps[0]).toContain("Brave Search에서 도메인을 그대로 검색");
    expect(t.why).toContain("지금 제목 ‘Home’");
    expect(t.why).toContain("이름으로 물은 3번 모두 우리 사이트가 검색 결과에 없었어요");
  });
  it("AI가 틀리게 말한 문장과 결과를 차지한 외부 사이트 (우리 사이트 제외)", () => {
    expect(by("wrong-price").quote).toEqual({ text: "무료로만 제공돼요", cite: "AI 답변 원문 그대로" });
    const ext = by("outside-hosts");
    expect(ext.why).toContain("review.example.com");
    expect(ext.why).not.toContain("x.example.com");
  });
  it("경쟁사만 있는 글이 있으면 글 목록을 붙인 할 일 하나로 묶고, 뭉뚱그린 외부 사이트 항목은 뺀다", () => {
    const entry = (url: string, status: "gap" | "in", brands: string[]) => ({ url, title: null, host: new URL(url).host, retrieved: 3, cited: 2, prompts: 2, kind: "comparison" as const, owner: null, status, brands, reason: null, howTo: "" });
    const withGap = buildActions({ ...base, sourceGap: { runId: 1, answers: 20, competitors: ["가", "나"], checked: 2, checkedAt: "", own: [], entries: [entry("https://a.example.org/best", "gap", ["가", "나"]), entry("https://b.example.org/top", "in", ["가"])] } });
    const g = withGap.find((x) => x.id === "outside-gap")!;
    expect(g.title).toBe("AI가 읽는 비교 글과 같은 글을 우리 사이트에 쓰기");
    expect(g.steps.join(" ")).not.toMatch(/넣어 달라|소개 요청/);
    expect(g.pages!.map((e) => e.url)).toEqual(["https://a.example.org/best"]);
    expect(g.why).toContain("가, 나");
    expect(withGap.some((x) => x.id === "outside-hosts")).toBe(false);
  });
  it("소유 확인 전(이름 없음)엔 이름 할 일을 내지 않는다", () => {
    expect(buildActions({ ...base, name: null }).some((x) => x.id === "name-search")).toBe(false);
  });
  it("덧붙인 항목이 같은 id면 기본 항목을 대신하고 순서는 유지", () => {
    const extra: Action = { ...by("query-terms"), title: "대신" };
    const merged = buildActions(base, [extra]);
    expect(merged.filter((x) => x.id === "query-terms").map((x) => x.title)).toEqual(["대신"]);
    expect(merged.map((x) => x.id)).toEqual(acts.map((x) => x.id));
  });
  it("데이터가 없으면 할 일도 없다 (지어내지 않음)", () => {
    expect(buildActions({ domain: "y.example.com", registered: false, screening: null })).toEqual([]);
  });
});
