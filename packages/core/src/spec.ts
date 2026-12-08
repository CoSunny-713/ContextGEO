/**
 * 측정 사양 — 유일한 기준 (판정기준 v4, 2026-11-29).
 * 문구·모델·반복 수를 바꾸면 반드시 SPEC_VERSION을 올린다. 이전 버전과 추이는 끊어서 표시한다.
 *
 * v4.0 (2026-11-29, 측정엔진 레드팀 승인분):
 * - 카테고리 질문 5 × 4 → 10 × 2 (같은 20응답, 서로 다른 질문이 늘어 실효 표본이 커짐). 일주일에 나눠 실행.
 * - 출력 상한 2,000 → 4,000 (비교형 질문이 잘리던 문제, 파일럿 스크립트와 통일)
 * - 브랜드 질문 3개는 카테고리와 무관하게 회사마다 실행 (진단용)
 *
 * v4.1 (2026-12-08, 사용자 결정): 웹 검색 답변당 최대 1회 → 3회.
 * - 공식 문서상 비교형 질문은 보통 여러 번 검색하고, doppia 파일럿에서 20개 중 8개가 두 번째 검색을 시도했다.
 *   1회로 자르면 '검색 결과에 없음' 진단이 Claude의 실제 검색보다 좁은 범위만 본다. 질문 문구는 그대로.
 */
export const SPEC_VERSION = "v4.1" as const;

export const MEASUREMENT_SPEC = {
  version: SPEC_VERSION,
  /** [결정] Haiku급 고정. 모델 ID를 바꾸면 방법론 페이지에 날짜와 함께 기록. */
  engine: "claude",
  model: "claude-haiku-5-5",
  /**
   * 기본형(직접 호출)을 쓴다. 20260209 이후 버전의 동적 필터링은 검색 결과를 코드 실행 안에서 걸러 모델에 넘기므로,
   * 우리가 저장하는 "검색 결과에 있었나" 관측의 뜻이 달라진다. 파일럿과 같은 조건 유지 (docs/DECISIONS.md 2026-12-08).
   */
  webSearchTool: "web_search_20250305",
  webSearchMaxUses: 3,
  /** 파일럿(pilot-2026-11-28)과 동일 조건: 시스템 프롬프트 없음, effort low, 한국 위치 */
  effort: "low",
  userLocation: { type: "approximate", country: "KR", timezone: "Asia/Seoul" },
  maxTokens: 4000,
  category: { prompts: 10, runs: 2 }, // 10 × 2 = 20응답 / 주
  brand: { prompts: 3, runs: 1 },
  /** 주간 측정을 며칠에 나눠 실행하나. 같은 질문의 두 번째 실행은 다른 날에 돈다. 첫 측정은 나누지 않고 즉시. */
  spreadDays: 7,
  /** 점수에 쓰는 표본: 최근 3회 측정 누적 (최대 60응답) */
  rollingRuns: 3,
  /** 정확도: 판정 가능한 주장이 이 수 미만이면 보류 */
  minAccuracyClaims: 3,
  /**
   * 같은 질문 반복 응답의 상관(ICC) 하한 [가정]. 레드팀 2-1에서 0.3~0.7로 가정.
   * 데이터로 추정한 값이 이보다 작으면 이 값을 쓴다 → 범위를 좁게 잡지 않는다. 파일럿 실측 후 교체.
   */
  iccFloor: 0.3,
} as const;

export type MetricKey = "docs" | "discovery" | "recommendation" | "accuracy" | "citation";

/** 기본기 점검 항목 (6개 검사, 점수에는 4개만). */
export const DOCS_CHECK_COUNT = 6;
/**
 * 점수에 들어가는 기본기 항목. "수치"와 "외부 출처"는 이미 검색에 잡힌 페이지에서만 효과가 확인돼(GEO 논문)
 * 근거가 약해 참고 표시로 내림 (레드팀 3-6, 2026-11-29 승인).
 */
export const DOCS_SCORED_IDS = ["robots_ai_bots", "indexable", "text_basics", "listed_on_cited_sites"] as const;
export const DOCS_SCORED_COUNT = DOCS_SCORED_IDS.length;
