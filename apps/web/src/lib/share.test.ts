import { describe, expect, it } from "vitest";
import type { Report, Score } from "../api";
import { cardFor, headline, shareText } from "./share";

const m = (k: number, n: number, points = 0, maxPoints = 1, pending = false) => ({ key: "", k, n, rate: n ? k / n : 0, interval: { low: 0, high: 1 }, points, maxPoints, pending });
const score = (k: number): Score => ({
  total: 54, range: { low: 40, high: 65 }, rank: "manager", rankName: "과장", title: "과장", badge: null, pointsToPromotion: 11.5, sampleSize: 20,
  accuracyUnverified: true, specVersion: "v3.0", scoringVersion: "s1", computedAt: "2026-11-28 08:00:00",
  metrics: { docs: m(4, 6), discovery: m(k, 20, 21, 30), recommendation: m(4, 20, 10, 20), accuracy: m(0, 0, 0, 25, true), citation: m(1, 20, 2.5, 15) },
});
const rep = (k: number): Report => ({ domain: "s.kr", registered: true, name: "샘플노트", category: { slug: "a", name: "AI 회의록" }, measuredAt: "2026-11-28 08:00:00", score: score(k), screening: null,
  insights: { total: 20, judged: 20, withCitations: 10, alsoRecommended: [], citedSites: [], quote: { prompt: "q", sentence: "샘플노트는 요약이 강점입니다." } } });

describe("share", () => {
  it("헤드라인은 측정값 그대로", () => {
    expect(headline(rep(7), "샘플노트")).toBe("AI에게 20번 물었더니, 7번 샘플노트를 말했습니다");
    expect(headline(rep(0), "샘플노트")).toBe("AI에게 20번 물었더니, 샘플노트는 아직 한 번도 안 나왔습니다");
    expect(headline(rep(7), "newco.kr")).toBe("newco.kr, AI에게 20번 물었더니 7번 나왔습니다");
  });
  it("등장한 회사: 별명 + 직급, 실제 문장, 승진 과제", () => {
    const c = cardFor(rep(7), "샘플노트")!;
    expect(c.heading).toBe("발 령");
    expect(c.rankLine).toBe("인맥 넓은 과장");
    expect(c.quote).toBe("샘플노트는 요약이 강점입니다.");
    expect(c.next).toBe("승진까지 11.5점 · 승진 과제 인용도");
  });
  it("0번인 회사: 서류 전형 카드, 인용 없음", () => {
    const c = cardFor(rep(0), "샘플노트")!;
    expect(c.heading).toBe("서류 전형");
    expect(c.quote).toBeNull();
    expect(c.stat).toContain("아직 0번");
  });
  it("조사는 받침에 맞게, 한글이 아니면 병기", async () => {
    const { josa } = await import("./share");
    expect(josa("다글로", "을/를")).toBe("다글로를");
    expect(josa("클로바노트", "은/는")).toBe("클로바노트는");
    expect(josa("뤼튼", "을/를")).toBe("뤼튼을");
    expect(josa("caret.so", "은/는")).toBe("caret.so은(는)");
  });
  it("공유 문구에 링크", () => {
    expect(shareText(cardFor(rep(7), "샘플노트")!, "https://x/c/s.kr")).toContain("https://x/c/s.kr");
  });
});
