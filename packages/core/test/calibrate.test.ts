import { describe, expect, it } from "vitest";
import type { ScoringConfig } from "../src/scoring-config";
import { calibrateFullAt, discrimination, percentileOf } from "../src/calibrate";
import { computeScore, type ResponseObs } from "../src/score";

const obs = (mentioned: number, n = 20): ResponseObs[] =>
  Array.from({ length: n }, (_, i) => ({ promptId: `P${i % 5}`, mentioned: i < mentioned, recommended: i < mentioned, hasCitations: true, citesOwnDomain: i < Math.floor(mentioned / 2) }));

describe("calibrateFullAt", () => {
  it("대조군 상위 분위로 만점 기준을 잡고 하한을 지킴", () => {
    const cfg = calibrateFullAt({ discovery: [0.9, 0.7, 0.6], citation: [0.05, 0.1, 0.02] }, { version: "s2-test" });
    expect(cfg.metrics.discovery.fullAt).toBeCloseTo(percentileOf([0.9, 0.7, 0.6], 0.9), 5);
    expect(cfg.metrics.citation.fullAt).toBe(0.15); // floor
    expect(cfg.metrics.recommendation.fullAt).toBe(0.4); // 데이터 없으면 그대로
    expect(cfg.version).toBe("s2-test");
  });
});

describe("변별력: 기준이 너무 낮으면 신생도 높게 나옴 → 보정 후 분리", () => {
  // 가상: 선두 3곳은 20번 중 16~18번 등장, 신생 5곳은 3~6번 (AI가 조금 앎)
  const control = [18, 17, 16];
  const fresh = [6, 5, 4, 3, 6];
  const score = (m: number, cfg?: ScoringConfig) => computeScore({ docsPassed: 4, responses: obs(m), claims: null }, { config: cfg, iterations: 50 }).total;

  it("임시 기준에서는 차이가 약하면 weak/too_easy로 경고", () => {
    const loose = calibrateFullAt({ discovery: [0.15], recommendation: [0.15], citation: [0.15] }, { version: "loose", percentile: 0.5 });
    const r = discrimination(control.map((m) => score(m, loose)), fresh.map((m) => score(m, loose)));
    expect(["weak", "too_easy"]).toContain(r.verdict);
  });
  it("대조군 기준으로 보정하면 분리됨", () => {
    const cfg = calibrateFullAt(
      { discovery: control.map((m) => m / 20), recommendation: control.map((m) => m / 20), citation: control.map((m) => Math.floor(m / 2) / 20) },
      { version: "s2" },
    );
    const r = discrimination(control.map((m) => score(m, cfg)), fresh.map((m) => score(m, cfg)));
    expect(r.separated).toBe(true);
    expect(r.verdict).toBe("ok");
  });
});
