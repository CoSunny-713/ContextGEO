import { DEFAULT_SCORING, type ScoringConfig } from "./scoring-config";
import type { MetricKey } from "./spec";

/**
 * 변별력 보정 도구.
 * 원칙: 점수는 "카테고리 안에서" 매긴다. 만점 기준 = 그 카테고리 대조군(이미 자리 잡은 선두 서비스)의 실측 비율.
 * 그러면 선두 서비스는 상위 직급, AI가 모르는 신생은 낮게 나온다. 모두 높게 나오면 기준이 너무 낮은 것.
 */
type RateMetric = Exclude<MetricKey, "docs" | "accuracy">;

export function percentileOf(values: number[], p: number): number {
  if (values.length === 0) throw new RangeError("no values");
  const s = [...values].sort((a, b) => a - b);
  const idx = (s.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return s[lo]! + (s[hi]! - s[lo]!) * (idx - lo);
}

/**
 * 대조군 비율로 만점 기준 다시 잡기.
 * fullAt = 대조군 비율의 p분위(기본 상위 = 최댓값에 가까운 0.9), [floor, 1] 범위로 제한.
 * floor: 표본 20응답에서 1~2번 우연히 나온 비율로 만점이 되지 않게 하는 하한.
 */
export function calibrateFullAt(
  controlRates: Partial<Record<RateMetric, number[]>>,
  opts: { percentile?: number; floor?: number; base?: ScoringConfig; version: string },
): ScoringConfig {
  const base = opts.base ?? DEFAULT_SCORING;
  const p = opts.percentile ?? 0.9;
  const floor = opts.floor ?? 0.15;
  const metrics = structuredClone(base.metrics);
  for (const key of Object.keys(controlRates) as RateMetric[]) {
    const v = controlRates[key];
    if (!v || v.length === 0) continue;
    metrics[key].fullAt = Math.min(1, Math.max(floor, percentileOf(v, p)));
  }
  return { version: opts.version, metrics };
}

export interface DiscriminationReport {
  controlMean: number;
  newMean: number;
  gap: number;
  /** 대조군 최저점 > 신생 최고점 */
  separated: boolean;
  /** 신생 중 대조군 평균 이상인 비율 ("개나 소나 높게" 경고) */
  newAboveControlMeanShare: number;
  verdict: "ok" | "too_easy" | "too_hard" | "weak";
}

/** 대조군과 신생 총점 분포로 변별력 진단. */
export function discrimination(control: number[], fresh: number[]): DiscriminationReport {
  const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
  const controlMean = mean(control);
  const newMean = mean(fresh);
  const share = fresh.filter((x) => x >= controlMean).length / fresh.length;
  const separated = Math.min(...control) > Math.max(...fresh);
  let verdict: DiscriminationReport["verdict"] = "ok";
  if (newMean >= 50 && share >= 0.5) verdict = "too_easy";
  else if (controlMean < 35) verdict = "too_hard"; // 선두 서비스도 대리 미만이면 기준이 너무 높음
  else if (controlMean - newMean < 15) verdict = "weak";
  return { controlMean, newMean, gap: controlMean - newMean, separated, newAboveControlMeanShare: share, verdict };
}
