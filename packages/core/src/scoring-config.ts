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
  // s2 (2026-11-29 사용자 결정): 정확도를 총점에서 뺌. 정답을 회사가 직접 정해 맞춰 넣으면 100%가 되고,
  // 등장 0번이어도 기본기+정확도만으로 대리(35)에 닿았다 (레드팀 2-6). 정확도는 "AI가 틀리게 말한 것 N건"으로 따로 보여준다.
  // 나머지 네 지표는 s1의 비율(10:30:20:15)을 정수로 반올림해 100점에 맞춤 → 기존 "정확도 미확인 환산"과 지표별 0.4점 이내 차이.
  // s3 (2026-11-29 레드팀 3-6 승인): 기본기 6항목 중 근거 약한 2개(수치·외부 출처)를 점수에서 빼 4항목으로 13점. 배점 자체는 s2와 같다.
  version: "s3-provisional", // [임시값] 파일럿 대조군으로 보정 전
  metrics: {
    docs: { weight: 13, fullAt: 1.0, label: "기본기" },
    discovery: { weight: 40, fullAt: 0.5, label: "발견도" },
    recommendation: { weight: 27, fullAt: 0.4, label: "추천도" },
    accuracy: { weight: 0, fullAt: 1.0, label: "정확도 (총점 제외)" },
    citation: { weight: 20, fullAt: 0.3, label: "인용도" },
  },
};

/** 하위 호환 */
export const METRICS = DEFAULT_SCORING.metrics;
