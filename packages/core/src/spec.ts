/**
 * 측정 사양 — 유일한 기준 (판정기준 v3, 2026-11-28).
 * 문구·모델·반복 수를 바꾸면 반드시 SPEC_VERSION을 올린다. 이전 버전과 추이는 끊어서 표시한다.
 */
export const SPEC_VERSION = "v3.0" as const;

export const MEASUREMENT_SPEC = {
  version: SPEC_VERSION,
  /** [결정] Haiku급 고정. 모델 ID를 바꾸면 방법론 페이지에 날짜와 함께 기록. */
  model: "claude-haiku-5-5",
  /** Haiku 5.5는 web_search_20260209 지원 목록에 없어 기본형을 쓴다 (claude-api 스킬 문서, 2026-11-03 캐시). */
  webSearchTool: "web_search_20250305",
  webSearchMaxUses: 1,
  /** 파일럿(pilot-2026-11-28)과 동일 조건: 시스템 프롬프트 없음, effort low, 한국 위치 */
  effort: "low",
  userLocation: { type: "approximate", country: "KR", timezone: "Asia/Seoul" },
  maxTokens: 2000,
  category: { prompts: 5, runs: 4 }, // 5 × 4 = 20응답 / 주
  brand: { prompts: 3, runs: 1 },
  /** 점수에 쓰는 표본: 최근 3회 측정 누적 (최대 60응답) */
  rollingRuns: 3,
  /** 정확도: 판정 가능한 주장이 이 수 미만이면 보류 */
  minAccuracyClaims: 3,
} as const;

export type MetricKey = "docs" | "discovery" | "recommendation" | "accuracy" | "citation";

/** 배점과 만점 기준 [임시값: 첫 실측 후 조정] */
export const METRICS: Record<MetricKey, { weight: number; fullAt: number; label: string }> = {
  docs: { weight: 10, fullAt: 1.0, label: "서류" },
  discovery: { weight: 30, fullAt: 0.5, label: "발견도" },
  recommendation: { weight: 20, fullAt: 0.4, label: "추천도" },
  accuracy: { weight: 25, fullAt: 1.0, label: "정확도" },
  citation: { weight: 15, fullAt: 0.3, label: "인용도" },
};

export const DOCS_CHECK_COUNT = 6;
