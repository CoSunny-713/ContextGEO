import { describe, expect, it } from "vitest";
import { computeScore, rollingWindow, type ResponseObs, type ClaimObs } from "../src/score";

function responses(spec: { mentioned: number; recommended: number; withCites: number; ownCites: number }, total = 20): ResponseObs[] {
  const out: ResponseObs[] = [];
  for (let i = 0; i < total; i++) {
    out.push({
      promptId: `P${(i % 5) + 1}`,
      mentioned: i < spec.mentioned,
      recommended: i < spec.recommended,
      hasCitations: i < spec.withCites,
      citesOwnDomain: i < spec.ownCites,
    });
  }
  return out;
}
const claims = (c: number, w: number, u = 0): ClaimObs[] => [
  ...Array(c).fill({ verdict: "correct" }),
  ...Array(w).fill({ verdict: "wrong" }),
  ...Array(u).fill({ verdict: "unverifiable" }),
];

describe("computeScore — 판정기준 v3 3-4 예시", () => {
  const input = {
    docsPassed: 4,
    responses: responses({ mentioned: 8, recommended: 3, withCites: 14, ownCites: 1 }),
    claims: claims(1, 3),
  };
  const r = computeScore(input);
  it("지표별 점수", () => {
    expect(r.metrics.docs.points).toBeCloseTo(6.67, 1);
    expect(r.metrics.discovery.points).toBeCloseTo(24, 5);
    expect(r.metrics.recommendation.points).toBeCloseTo(7.5, 5);
    expect(r.metrics.accuracy.points).toBeCloseTo(6.25, 5);
    expect(r.metrics.citation.points).toBeCloseTo(3.57, 1);
  });
  it("총점 ≈ 48", () => {
    expect(Math.round(r.total)).toBe(48);
  });
  it("오차 범위가 총점을 포함", () => {
    expect(r.ci.low).toBeLessThanOrEqual(r.total);
    expect(r.ci.high).toBeGreaterThanOrEqual(r.total);
    expect(r.ci.high - r.ci.low).toBeGreaterThan(0);
  });
  it("서류 2개 더 통과 → 즉시 +3.3", () => {
    const r2 = computeScore({ ...input, docsPassed: 6 });
    expect(r2.total - r.total).toBeCloseTo(3.33, 1);
  });
  it("같은 seed → 같은 범위 (결정적)", () => {
    expect(computeScore(input).ci).toEqual(r.ci);
  });
});

describe("computeScore — 경계", () => {
  it("만점 기준을 넘으면 배점에서 멈춤", () => {
    const r = computeScore({ docsPassed: 6, responses: responses({ mentioned: 20, recommended: 20, withCites: 20, ownCites: 20 }), claims: claims(5, 0) });
    expect(r.total).toBeCloseTo(100, 5);
  });
  it("판정 가능 주장 3개 미만 → 정확도 보류(0점)", () => {
    const r = computeScore({ docsPassed: 0, responses: [], claims: claims(2, 0, 5) });
    expect(r.metrics.accuracy.pending).toBe(true);
    expect(r.metrics.accuracy.points).toBe(0);
  });
  it("소유 확인 전(null) → 정확도 보류, 나머지 75점을 100점으로 다시 나눔", () => {
    const r = computeScore({ docsPassed: 3, responses: [], claims: null });
    expect(r.metrics.accuracy.pending).toBe(true);
    expect(r.accuracyUnverified).toBe(true);
    expect(r.total).toBeCloseTo((5 * 100) / 75, 5);
  });
  it("정확도 미확인이어도 나머지 만점이면 100점 (75점 상한 없음)", () => {
    const r = computeScore({ docsPassed: 6, responses: responses({ mentioned: 20, recommended: 20, withCites: 20, ownCites: 20 }), claims: null });
    expect(r.total).toBeCloseTo(100, 5);
  });
  it("정확도 확인되면 accuracyUnverified=false", () => {
    const r = computeScore({ docsPassed: 0, responses: [], claims: claims(3, 0) });
    expect(r.accuracyUnverified).toBe(false);
    expect(r.total).toBeCloseTo(25, 5);
  });
  it("인용 있는 응답이 0이면 인용도 0, n=0", () => {
    const r = computeScore({ docsPassed: 0, responses: responses({ mentioned: 1, recommended: 0, withCites: 0, ownCites: 0 }), claims: null });
    expect(r.metrics.citation.n).toBe(0);
    expect(r.metrics.citation.points).toBe(0);
  });
  it("발견 0 → discoveryZero", () => {
    const r = computeScore({ docsPassed: 2, responses: responses({ mentioned: 0, recommended: 0, withCites: 5, ownCites: 0 }), claims: null });
    expect(r.discoveryZero).toBe(true);
  });
  it("서류 범위 밖이면 오류", () => {
    expect(() => computeScore({ docsPassed: 7, responses: [], claims: null })).toThrow();
  });
});

describe("rollingWindow", () => {
  it("최근 3회만, 최대 60응답", () => {
    const runs = [1, 2, 3, 4].map((k) => Array(20).fill(k));
    const w = rollingWindow(runs);
    expect(w).toHaveLength(60);
    expect(w[0]).toBe(2);
  });
  it("첫 주는 20", () => {
    expect(rollingWindow([Array(20).fill(0)])).toHaveLength(20);
  });
});
