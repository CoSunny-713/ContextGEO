import { describe, expect, it } from "vitest";
import type { Score, Screening } from "../api";
import { causes, docsItemPoints, immediateGain, tasks } from "./advice";

const screening: Screening = {
  domain: "x.com",
  passed: 4,
  checks: [
    { id: "robots_ai_bots", status: "pass", detail: "AI 검색 봇을 막지 않음" },
    { id: "indexable", status: "pass", detail: "noindex 없음" },
    { id: "text_basics", status: "fail", detail: "글자로 찾지 못함: 가격" },
    { id: "numbers", status: "pass", detail: "수치 3개" },
    { id: "sources", status: "fail", detail: "인용 없음" },
    { id: "listed_on_cited_sites", status: "fail", detail: "아직 없음" },
  ],
};
const m = (k: number, n: number, pending = false) => ({ key: "", k, n, rate: n ? k / n : 0, interval: { low: 0, high: 1 }, points: 0, maxPoints: 0, pending });
const score = (accPending: boolean): Score => ({
  total: 40, range: { low: 33, high: 47 }, rank: "staff", title: "사원", badge: null, pointsToPromotion: 0, sampleSize: 20,
  accuracyUnverified: accPending, specVersion: "v3.0", scoringVersion: "s1", computedAt: "",
  metrics: { docs: m(4, 6), discovery: m(8, 20), recommendation: m(3, 20), accuracy: m(1, 4, accPending), citation: m(1, 14) },
});

describe("advice", () => {
  it("서류 1항목 점수: 정확도 확인 1.7, 미확인 2.2", () => {
    expect(docsItemPoints(false)).toBe(1.7);
    expect(docsItemPoints(true)).toBe(2.2);
  });
  it("즉시 올릴 수 있는 점수는 6번(외부 등재) 제외", () => {
    expect(immediateGain(score(false), screening)).toBe(3.3);
  });
  it("할 일: 서류 실패 2개는 즉시, 오정보는 이번 주, 외부 언급은 다음 월요일", () => {
    expect(tasks(score(false), screening).map((t) => t.when)).toEqual(["즉시 반영", "즉시 반영", "이번 주 1회", "다음 월요일"]);
  });
  it("정확도 미확인이면 오정보 할 일 없음, 원인에 '미확인'", () => {
    expect(tasks(score(true), screening).some((t) => t.title.includes("오정보"))).toBe(false);
    expect(causes(score(true), screening).find((c) => c.title.includes("틀리게"))!.status).toBe("미확인");
  });
  it("서류 기록이 없어도 깨지지 않음", () => {
    expect(causes(null, null)).toHaveLength(2);
    expect(tasks(null, null).map((t) => t.title)).toEqual(["서류 전형 먼저 받기"]);
  });
});
