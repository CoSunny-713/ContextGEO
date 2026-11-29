import { MEASUREMENT_SPEC } from "./spec";
import type { Interval } from "./wilson";

/**
 * 질문 단위 상관을 반영한 비율 범위 (레드팀 2-1).
 * 같은 질문의 반복 응답은 서로 비슷하게 나오므로 응답 수 그대로 Wilson을 쓰면 범위가 실제보다 좁다.
 * 설계효과 deff = 1 + (질문당 평균 응답 수 - 1) × ICC 로 실효 표본을 줄여 Wilson을 계산한다.
 * ICC는 데이터로 추정하되 iccFloor보다 작게 잡지 않는다 (추정치가 불안정한 작은 표본에서 범위를 좁히지 않으려고).
 */
export interface ClusterObs { cluster: string; hit: boolean }
export interface ClusteredRate {
  k: number;
  n: number;
  rate: number;
  interval: Interval;
  clusters: number;
  icc: number;
  deff: number;
  nEff: number;
}

/** Wilson (실수 표본). n은 실효 표본이라 정수가 아닐 수 있다. */
export function wilsonReal(p: number, n: number, z = 1.96): Interval {
  if (n <= 0) return { low: 0, high: 1 };
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return { low: Math.max(0, center - half), high: Math.min(1, center + half) };
}

/** 이항 자료의 ICC (일원분산분석 추정). 계산할 수 없으면 null. */
export function estimateIcc(obs: ClusterObs[]): number | null {
  const groups = new Map<string, { m: number; k: number }>();
  for (const o of obs) {
    const g = groups.get(o.cluster) ?? { m: 0, k: 0 };
    g.m++;
    if (o.hit) g.k++;
    groups.set(o.cluster, g);
  }
  const G = groups.size;
  const N = obs.length;
  if (G < 2 || N - G < 1) return null;
  const p = obs.filter((o) => o.hit).length / N;
  let ssb = 0, ssw = 0, sumM2 = 0;
  for (const { m, k } of groups.values()) {
    const pi = k / m;
    ssb += m * (pi - p) ** 2;
    ssw += m * pi * (1 - pi);
    sumM2 += m * m;
  }
  const msb = ssb / (G - 1);
  const msw = ssw / (N - G);
  const m0 = (N - sumM2 / N) / (G - 1);
  const den = msb + (m0 - 1) * msw;
  if (den <= 0) return null;
  return Math.max(0, Math.min(1, (msb - msw) / den));
}

export function clusteredRate(obs: ClusterObs[], iccFloor: number = MEASUREMENT_SPEC.iccFloor): ClusteredRate {
  const n = obs.length;
  const k = obs.filter((o) => o.hit).length;
  const clusters = new Set(obs.map((o) => o.cluster)).size;
  const rate = n === 0 ? 0 : k / n;
  const icc = Math.max(iccFloor, estimateIcc(obs) ?? iccFloor);
  const mBar = clusters === 0 ? 1 : n / clusters;
  const deff = 1 + (mBar - 1) * icc;
  const nEff = n / deff;
  return { k, n, rate, interval: wilsonReal(rate, nEff), clusters, icc, deff, nEff };
}

export type Change = "up" | "down" | "same";

/**
 * 두 주의 비율 차이가 우연한 흔들림을 넘는가 (레드팀 2-2).
 * 설계효과를 반영한 두 비율 z 검정, 양측 95%. 넘지 않으면 "same" → 화면은 "지난주와 비슷해요(오차 범위 안)".
 */
export function compareRates(now: ClusteredRate, before: ClusteredRate, z = 1.96): Change {
  if (now.n === 0 || before.n === 0) return "same";
  const pooled = (now.k + before.k) / (now.n + before.n);
  if (pooled === 0 || pooled === 1) return "same";
  const se = Math.sqrt(pooled * (1 - pooled) * (now.deff / now.n + before.deff / before.n));
  const d = now.rate - before.rate;
  if (Math.abs(d) <= z * se) return "same";
  return d > 0 ? "up" : "down";
}

/**
 * 총점 변화가 오차를 넘는가. 두 점수의 범위(95%)를 각각 정규 근사로 보고 차이의 표준오차를 합친다.
 */
export function compareTotals(now: { total: number; low: number; high: number }, before: { total: number; low: number; high: number }, z = 1.96): Change {
  const seNow = (now.high - now.low) / (2 * z);
  const seBefore = (before.high - before.low) / (2 * z);
  const se = Math.sqrt(seNow ** 2 + seBefore ** 2);
  const d = now.total - before.total;
  if (se === 0) return d === 0 ? "same" : d > 0 ? "up" : "down";
  if (Math.abs(d) <= z * se) return "same";
  return d > 0 ? "up" : "down";
}
