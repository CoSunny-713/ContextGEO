import { describe, expect, it } from "vitest";
import { normalizeText } from "../src/match";
import { mulberry32 } from "../src/rng";
import { computeScore, type ClaimObs, type ResponseObs } from "../src/score";
import { DEFAULT_SCORING } from "../src/scoring-config";
import { MEASUREMENT_SPEC, type MetricKey } from "../src/spec";

/**
 * 무료 플랜 CPU를 줄이려고 바꾼 계산이 예전 계산과 같은 값을 내는지 (리뷰 H4, 11-30).
 * 예전 방식(응답을 다시 이어 붙이고 매번 세기)을 여기 그대로 두고 비교한다.
 */
function referenceTotals(input: { docsPassed: number; responses: ResponseObs[]; claims: ClaimObs[] | null }, iterations = 1000, seed = 42): number[] {
  const cfg = DEFAULT_SCORING;
  const pts = (key: MetricKey, rate: number) => cfg.metrics[key].weight * Math.min(1, rate / cfg.metrics[key].fullAt);
  const rate = (k: number, n: number) => (n === 0 ? 0 : k / n);
  const keys: MetricKey[] = ["docs", "discovery", "recommendation", "accuracy", "citation"];
  const rand = mulberry32(seed);
  const by = new Map<string, ResponseObs[]>();
  for (const r of input.responses) if (r.usable !== false) by.set(r.promptId, [...(by.get(r.promptId) ?? []), r]);
  const groups = [...by.values()];
  const out: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const rs: ResponseObs[] = [];
    for (let g = 0; g < groups.length; g++) rs.push(...groups[Math.floor(rand() * groups.length)]!);
    let cs: ClaimObs[] | null = null;
    if (input.claims !== null) {
      cs = [];
      for (let c = 0; c < input.claims.length; c++) cs.push(input.claims[Math.floor(rand() * input.claims.length)]!);
    }
    const wc = rs.filter((x) => x.hasCitations);
    const dec = (cs ?? []).filter((c) => c.verdict !== "unverifiable");
    const accPending = cs === null || dec.length < MEASUREMENT_SPEC.minAccuracyClaims;
    const m: Record<MetricKey, { p: number; w: number; pending: boolean }> = {
      docs: { p: pts("docs", rate(input.docsPassed, 4)), w: cfg.metrics.docs.weight, pending: false },
      discovery: { p: pts("discovery", rate(rs.filter((x) => x.mentioned).length, rs.length)), w: cfg.metrics.discovery.weight, pending: false },
      recommendation: { p: pts("recommendation", rate(rs.filter((x) => x.recommended).length, rs.length)), w: cfg.metrics.recommendation.weight, pending: false },
      accuracy: { p: accPending ? 0 : pts("accuracy", rate(dec.filter((c) => c.verdict === "correct").length, dec.length)), w: cfg.metrics.accuracy.weight, pending: accPending },
      citation: { p: pts("citation", rate(wc.filter((x) => x.citesOwnDomain).length, wc.length)), w: cfg.metrics.citation.weight, pending: false },
    };
    const raw = keys.reduce((s, k) => s + m[k].p, 0);
    const tw = keys.reduce((s, k) => s + m[k].w, 0);
    const aw = keys.reduce((s, k) => s + (m[k].pending ? 0 : m[k].w), 0);
    out.push(aw === 0 ? 0 : (raw * tw) / aw);
  }
  return out.sort((a, b) => a - b);
}

const pct = (s: number[], p: number) => s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))]!;

describe("CPU 절감 후에도 같은 값", () => {
  it("부트스트랩 범위가 예전 계산과 정확히 같다 (무작위 입력 100개)", () => {
    const r = mulberry32(7);
    for (let t = 0; t < 100; t++) {
      const n = Math.floor(r() * 61);
      const responses: ResponseObs[] = Array.from({ length: n }, (_, i) => ({
        promptId: String(i % (1 + Math.floor(r() * 10))), mentioned: r() < 0.4, recommended: r() < 0.3, hasCitations: r() < 0.7, citesOwnDomain: r() < 0.3, usable: r() > 0.1,
      }));
      const claims = r() < 0.4 ? null : Array.from({ length: Math.floor(r() * 8) }, () => ({ verdict: (["correct", "wrong", "unverifiable"] as const)[Math.floor(r() * 3)]! }));
      const input = { docsPassed: Math.floor(r() * 5), responses, claims };
      const got = computeScore(input);
      const ref = referenceTotals(input);
      const anything = responses.some((x) => x.usable !== false) || claims !== null;
      if (anything) {
        expect(got.ci.low).toBe(Math.min(got.total, pct(ref, 0.025)));
        expect(got.ci.high).toBe(Math.max(got.total, pct(ref, 0.975)));
      }
    }
  });

  it("문자 정규화: 빈칸 줄이기가 예전 정규식(\\s+ → 공백 하나)과 같다", () => {
    const r = mulberry32(11);
    const chars = ["a", "B", " ", "  ", "\n", "\t", "　", " ", "가", "다글로", "\r\n", "Ｆ"];
    for (let t = 0; t < 2000; t++) {
      const s = Array.from({ length: Math.floor(r() * 20) }, () => chars[Math.floor(r() * chars.length)]!).join("");
      expect(normalizeText(s)).toBe(s.normalize("NFKC").toLowerCase().replace(/\s+/g, " "));
      expect(normalizeText(s)).toBe(normalizeText(s)); // 캐시에서 꺼내도 같음
    }
  });
});
