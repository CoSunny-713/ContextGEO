import { describe, expect, it } from "vitest";
import type { Report } from "../api";
import { prescribe } from "./prescribe";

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

describe("처방 (내 사이트 데이터로만)", () => {
  const rx = prescribe(base);
  it("즉시 오르는 것은 사이트 점검 점수 항목만, 나머지는 다음 측정", () => {
    expect(rx.filter((x) => x.now).map((x) => x.id)).toEqual(["robots", "text-basics"]);
    expect(rx.find((x) => x.id === "robots")!.effect).toContain("+3.3점");
  });
  it("AI 검색어 중 홈페이지에 없는 낱말을 원문 그대로 근거로", () => {
    const t = rx.find((x) => x.id === "query-terms")!;
    expect(t.what).toContain("‘보안’");
    expect(t.evidence).toBe("Claude 검색어 ‘회의록 보안 서비스’ → 홈페이지에 없는 낱말 ‘보안’");
    expect(t.inferred).toBe(true);
  });
  it("제목에 서비스 이름이 없으면 지금 제목과 이름 검색 결과를 근거로", () => {
    const t = rx.find((x) => x.id === "name-heading")!;
    expect(t.what).toContain("‘엑스노트’");
    expect(t.evidence).toContain("지금 제목 ‘Home’");
    expect(t.evidence).toContain("이름으로 물은 3번 중 우리 사이트가 결과에 0번");
  });
  it("AI가 틀리게 말한 문장과 결과를 차지한 외부 사이트 (우리 사이트 제외)", () => {
    expect(rx.find((x) => x.id === "wrong-price")!.evidence).toBe("Claude 답변 원문: ‘무료로만 제공돼요’");
    const ext = rx.find((x) => x.id === "external")!;
    expect(ext.what).toContain("review.example.com");
    expect(ext.what).not.toContain("x.example.com");
  });
  it("소유 확인 전(이름 없음)엔 이름 처방을 내지 않는다", () => {
    expect(prescribe({ ...base, name: null }).some((x) => x.id === "name-heading")).toBe(false);
  });
  it("데이터가 없으면 처방도 없다 (지어내지 않음)", () => {
    expect(prescribe({ domain: "y.example.com", registered: false, screening: null })).toEqual([]);
  });
});
