import { describe, expect, it } from "vitest";
import type { Score, Screening } from "../api";
import { docsItemPoints, immediateGain, tasks } from "./advice";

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
  it("기본기 1항목 점수 = 13/4 = 3.25 → 3.3 (s3: 점수 항목 4개)", () => {
    expect(docsItemPoints()).toBe(3.3);
  });
  it("즉시 올릴 수 있는 점수는 점수 항목만 (외부 등재·참고 항목 제외)", () => {
    // text_basics(점수) + sources(참고) 실패 → 1항목 × 13/4
    expect(immediateGain(screening)).toBe(3.3);
  });
  it("할 일: 점수 항목 실패는 즉시, 오정보는 이번 주, 외부 언급은 몇 주, 참고 항목은 맨 뒤", () => {
    expect(tasks(score(false), screening).map((t) => t.when)).toEqual(["즉시 반영", "이번 주 1회", "몇 주 이상", "다음 측정"]);
  });
  it("참고 항목(수치·외부 출처)은 점수를 약속하지 않음", () => {
    const t = tasks(score(false), screening).find((x) => x.title.includes("인용"))!;
    expect(t.verify).not.toMatch(/\+\d/);
  });
  it("정확도 미확인이면 오정보 할 일 없음, 원인에 '미확인'", () => {
    expect(tasks(score(true), screening).some((t) => t.title.includes("오정보"))).toBe(false);
  });
  it("수치·인용 보강은 항상 외부 소개 뒤로 (검색에 잡힌 뒤에만 의미, 점수 밖)", () => {
    const zero = score(false);
    zero.metrics.discovery = m(0, 20);
    const sc: Screening = { ...screening, checks: screening.checks.map((c) => (c.id === "numbers" ? { ...c, status: "fail" as const } : c)) };
    expect(tasks(zero, sc).map((t) => t.title)).toEqual(["가격·대상·기능이 글자로 없음", "AI 오정보 바로잡기", "AI가 읽는 사이트에 소개되기", "구체적 수치가 거의 없음", "인용·외부 출처 없음"]);
  });
  it("외부 소개 할 일은 이번 주 실제 인용 사이트를 이름으로 (우리 사이트 제외)", () => {
    const ins = { total: 20, judged: 20, withCitations: 14, quote: null, alsoRecommended: [], citedSites: [{ host: "x.com", count: 3, ours: true }, { host: "review.kr", count: 9, ours: false }] };
    const t = tasks(score(false), screening, ins).find((x) => x.title.includes("소개"))!;
    expect(t.evidence).toBe("이번 주 AI가 가장 많이 인용한 곳: review.kr(답변 9개)");
    expect(t.basis?.strength).toBe("A");
  });
  it("기본기 기록이 없어도 깨지지 않음", () => {
    expect(tasks(null, null).map((t) => t.title)).toEqual(["기본기 점검 먼저 받기", "AI가 읽는 사이트에 소개되기"]);
  });
});
