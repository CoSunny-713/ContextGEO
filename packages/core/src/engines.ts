import { MEASUREMENT_SPEC } from "./spec";

/**
 * 측정 엔진 목록 (2026-12-08, 사용자: "충전해놓은 거 활용 + 두 번째 엔진").
 *
 * - 점수·직급·진단은 지금까지처럼 주 엔진(Claude) 하나로만 계산한다. 엔진마다 검색 방식이 달라 한 점수로 섞으면
 *   "어느 AI에서 빠졌나"가 흐려진다. 다른 엔진은 같은 질문·같은 판정 규칙으로 잰 "엔진별 등장 비교"로만 보여준다.
 * - 질문 문구·반복 수·출력 상한·한국 위치·판정(추천 추출, Claude가 같은 규칙으로)은 MEASUREMENT_SPEC과 같다.
 *   엔진이 다르면 바뀌는 것(모델·검색 도구·단가)만 여기에 둔다. 이 파일의 값을 바꾸면 그 엔진의 version을 올린다.
 * - Gemini는 아직 없다: Gemini API 추가 약관이 검색 기반 답변의 분석을 금지한다 (docs/DECISIONS.md 2026-12-08).
 */
export type EngineId = "claude" | "openai";
export const PRIMARY_ENGINE = "claude" as const satisfies EngineId;

export interface ExtraEngineSpec {
  id: Exclude<EngineId, "claude">;
  /** 화면 라벨. 항상 "API 기준"과 같이 쓴다 (앱 답변이 아니다) */
  label: string;
  /** 이 엔진 설정의 버전. 모델·도구·상한을 바꾸면 올린다. 측정 기록(measurement_runs.engine_version)에 남는다 */
  version: string;
  model: string;
  /** 검색 도구 호출 상한. Claude의 webSearchMaxUses와 같은 값으로 맞춘다 */
  maxToolCalls: number;
  maxOutputTokens: number;
  /** 이 엔진으로 돌리는 질문 단계. 비용 때문에 업종 질문만 (이름 진단·정확도는 Claude만) */
  tiers: readonly ["category"];
  /** 몇 주에 한 번 자동으로 재나. 충전 크레딧을 아껴 쓰려고 격주 [제안] */
  everyWeeks: number;
  /** 100만 토큰당 달러, 검색 1회당 달러. 출처는 docs/DECISIONS.md */
  price: { inPerM: number; cachedInPerM: number; outPerM: number; perSearch: number };
}

export const EXTRA_ENGINES: Record<ExtraEngineSpec["id"], ExtraEngineSpec> = {
  openai: {
    id: "openai",
    label: "ChatGPT API",
    version: "openai-1",
    // 2026-11-29 파일럿(pilot_openai.mjs)의 기본 모델. 웹 검색 지원은 --smoke로 확인 전 [미확인]
    model: "gpt-6-luna",
    maxToolCalls: MEASUREMENT_SPEC.webSearchMaxUses,
    maxOutputTokens: MEASUREMENT_SPEC.maxTokens,
    tiers: ["category"],
    everyWeeks: 2,
    price: { inPerM: 0.05, cachedInPerM: 0.005, outPerM: 0.25, perSearch: 0.01 },
  },
};

export const ENGINE_LABELS: Record<EngineId, string> = { claude: "Claude API", openai: EXTRA_ENGINES.openai.label };

export function isEngineId(x: unknown): x is EngineId {
  return x === "claude" || x === "openai";
}

/** 호출 전 예약액(micro-USD): 검색 상한 × 단가 + 입력 50K + 출력 상한. Claude 예약과 같은 방식 */
export function extraEngineReserveMicro(spec: ExtraEngineSpec): number {
  const usd = spec.maxToolCalls * spec.price.perSearch + (50_000 * spec.price.inPerM) / 1e6 + (spec.maxOutputTokens * spec.price.outPerM) / 1e6;
  return Math.ceil(usd * 1e6);
}

/** 이번 주가 이 엔진을 자동으로 재는 주인가 (UTC 기준 1970-01-05 월요일부터 센 주 번호) */
export function isEngineWeek(spec: Pick<ExtraEngineSpec, "everyWeeks">, nowMs: number): boolean {
  const week = Math.floor((nowMs - Date.UTC(1970, 0, 5)) / (7 * 86400_000));
  return week % spec.everyWeeks === 0;
}
