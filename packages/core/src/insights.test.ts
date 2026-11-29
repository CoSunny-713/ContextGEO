import { describe, expect, it } from "vitest";
import { categoryInsights, quoteFor } from "./insights";

const who = { name: "샘플노트", aliases: ["SampleNote"], domain: "samplenote.kr" };

describe("categoryInsights", () => {
  const rows = [
    { prompt: "Q1", text: "**플랜에이**를 추천합니다.\n2. 샘플노트는 한국어 요약이 강점입니다. 다만 유료입니다.", citationUrls: ["https://www.review.kr/a", "https://review.kr/b", "https://samplenote.kr/p"], recommended: ["플랜에이", "샘플노트"] },
    { prompt: "Q2", text: "플랜에이, 캘린더리를 추천합니다.", citationUrls: ["https://review.kr/c"], recommended: ["플랜에이", "캘린더리", "플랜에이"] },
    { prompt: "Q3", text: "판정 실패", citationUrls: [], recommended: null },
  ];
  const r = categoryInsights(rows, who);
  it("우리 이름은 빼고, 응답당 한 번만 센다", () => {
    expect(r.alsoRecommended).toEqual([{ name: "플랜에이", count: 2 }, { name: "캘린더리", count: 1 }]);
    expect(r.judged).toBe(2);
  });
  it("사이트는 www 제거·응답당 한 번, 우리 도메인 표시", () => {
    expect(r.citedSites).toEqual([{ host: "review.kr", count: 2, ours: false }, { host: "samplenote.kr", count: 1, ours: true }]);
    expect(r.withCitations).toBe(2);
  });
  it("우리 이름이 나온 실제 문장 (번호·마크다운 제거)", () => {
    expect(r.quote).toEqual({ prompt: "Q1", sentence: "샘플노트는 한국어 요약이 강점입니다." });
  });
  it("목록의 이름 한 줄은 문장으로 치지 않음", () => {
    const r2 = categoryInsights([{ prompt: "Q", text: "1. 플랜에이\n2. 샘플노트", citationUrls: [], recommended: null }, rows[0]!], who);
    expect(r2.quote?.sentence).toBe("샘플노트는 한국어 요약이 강점입니다.");
  });
  it("등장하지 않으면 인용 없음", () => {
    expect(categoryInsights([rows[1]!], who).quote).toBeNull();
  });
});

describe("quoteFor", () => {
  it("긴 문장은 이름 주변 140자로 자름", () => {
    const long = `${"가".repeat(200)} 샘플노트 ${"나".repeat(200)}`;
    const q = quoteFor(long, who)!;
    expect(q).toContain("샘플노트");
    expect(q.length).toBeLessThanOrEqual(143);
    expect(q.startsWith("…")).toBe(true);
  });
});
