import type { MetricKey } from "./spec";

/**
 * 배점·만점 기준. 측정 사양(spec.ts)과 분리: 질문을 바꾸지 않고 점수 환산만 보정할 수 있게.
 * 만점 기준은 대조군(카테고리 선두 서비스) 실측으로 보정하고 분기 동안 고정한다 (판정기준 v2 2-2).
 * 값을 바꾸면 version을 올린다.
 */
export interface ScoringConfig {
  version: string;
  metrics: Record<MetricKey, { weight: number; fullAt: number; label: string }>;
}

export const DEFAULT_SCORING: ScoringConfig = {
  version: "s1-provisional", // [임시값] 파일럿 대조군으로 보정 전
  metrics: {
    docs: { weight: 10, fullAt: 1.0, label: "서류" },
    discovery: { weight: 30, fullAt: 0.5, label: "발견도" },
    recommendation: { weight: 20, fullAt: 0.4, label: "추천도" },
    accuracy: { weight: 25, fullAt: 1.0, label: "정확도" },
    citation: { weight: 15, fullAt: 0.3, label: "인용도" },
  },
};

/** 하위 호환 */
export const METRICS = DEFAULT_SCORING.metrics;
