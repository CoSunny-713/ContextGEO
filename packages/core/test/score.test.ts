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

describe("computeScore — 판정기준 v3 3-4 예시 (배점 s2: 13/40/27/20, 정확도 제외)", () => {
  const input = {
    docsPassed: 4,
    responses: responses({ mentioned: 8, recommended: 3, withCites: 14, ownCites: 1 }),
    claims: claims(1, 3),
  };
  const r = computeScore(input);
  it("지표별 점수", () => {
    expect(r.metrics.docs.points).toBeCloseTo(8.67, 1);
    expect(r.metrics.discovery.points).toBeCloseTo(32, 5);
    expect(r.metrics.recommendation.points).toBeCloseTo(10.125, 5);
    expect(r.metrics.accuracy.points).toBe(0);
    expect(r.metrics.citation.points).toBeCloseTo(4.76, 1);
  });
  it("총점 ≈ 56, 정확도는 따로 1/4로만 남음", () => {
    expect(Math.round(r.total)).toBe(56);
    expect([r.metrics.accuracy.k, r.metrics.accuracy.n]).toEqual([1, 4]);
  });
  it("오차 범위가 총점을 포함", () => {
    expect(r.ci.low).toBeLessThanOrEqual(r.total);
    expect(r.ci.high).toBeGreaterThanOrEqual(r.total);
    expect(r.ci.high - r.ci.low).toBeGreaterThan(0);
  });
  it("기본기 2개 더 통과 → 즉시 +4.3", () => {
    const r2 = computeScore({ ...input, docsPassed: 6 });
    expect(r2.total - r.total).toBeCloseTo(4.33, 1);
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
  it("소유 확인 전(null) → 정확도 보류, 총점은 기본기만 (13 × 3/6)", () => {
    const r = computeScore({ docsPassed: 3, responses: [], claims: null });
    expect(r.metrics.accuracy.pending).toBe(true);
    expect(r.accuracyUnverified).toBe(true);
    expect(r.total).toBeCloseTo(6.5, 5);
  });
  it("정확도 미확인이어도 나머지 만점이면 100점", () => {
    const r = computeScore({ docsPassed: 6, responses: responses({ mentioned: 20, recommended: 20, withCites: 20, ownCites: 20 }), claims: null });
    expect(r.total).toBeCloseTo(100, 5);
  });
  it("정확도 확인되면 accuracyUnverified=false, 그래도 총점은 0 (정확도는 총점 제외)", () => {
    const r = computeScore({ docsPassed: 0, responses: [], claims: claims(3, 0) });
    expect(r.accuracyUnverified).toBe(false);
    expect(r.total).toBe(0);
  });
  it("레드팀 2-6: 등장 0번이면 기본기 6/6 + 정확도 100%여도 인턴 구간(20점 미만)", () => {
    const r = computeScore({ docsPassed: 6, responses: responses({ mentioned: 0, recommended: 0, withCites: 0, ownCites: 0 }), claims: claims(5, 0) });
    expect(r.total).toBeCloseTo(13, 5);
    expect(r.total).toBeLessThan(20);
  });
  it("정확도 판정 유무로 총점이 바뀌지 않음 (소유 확인해도 손해 없음)", () => {
    const base = { docsPassed: 4, responses: responses({ mentioned: 8, recommended: 3, withCites: 14, ownCites: 1 }) };
    const a = computeScore({ ...base, claims: null }, { iterations: 1 }).total;
    const b = computeScore({ ...base, claims: claims(0, 5) }, { iterations: 1 }).total;
    expect(b).toBeCloseTo(a, 10);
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
  it("기본기 범위 밖이면 오류", () => {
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
