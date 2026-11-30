import { MEASUREMENT_SPEC } from "./spec";

/**
 * 질문 단계(tier) 설정.
 * 3단 사다리(브랜드 → 용도 → 카테고리)는 파일럿 실측 결과를 보고 확정한다 (0퍼센트리스크 문서 2-5).
 * 그 전까지는 판정기준 v4: category(점수) + brand(진단·정확도, 카테고리와 무관하게 회사마다). usecase는 꺼둔다.
 * 사다리를 켜는 건 이 설정만 바꾸면 되도록, 엔진은 tier를 하드코딩하지 않는다.
 */
export type TierId = "brand" | "usecase" | "category";

/** 언제 실행하나. weekly = 주간 cron(일주일에 나눠 실행), on_register = 소유 확인 시 1회, on_owner_request = 소유자 요청 */
export type Trigger = "weekly" | "on_register" | "on_owner_request";

export interface TierConfig {
  id: TierId;
  enabled: boolean;
  /** 이 tier 응답이 어떤 지표에 쓰이는가 */
  feeds: Array<"discovery" | "recommendation" | "citation" | "accuracy">;
  prompts: number;
  runs: number;
  triggers: Trigger[];
  /** true면 같은 카테고리 회사가 응답을 공유(비용 고정), false면 회사별 호출 */
  sharedAcrossCategory: boolean;
  /** true면 회사에 카테고리가 없어도 실행 (질문이 카테고리에 묶이지 않음) */
  categoryIndependent?: boolean;
  /** 소유자 요청 시 최소 간격(일) */
  ownerRequestCooldownDays?: number;
}

export interface TierPlan {
  ladderEnabled: boolean;
  tiers: Record<TierId, TierConfig>;
}

export const DEFAULT_TIER_PLAN: TierPlan = {
  ladderEnabled: false,
  tiers: {
    category: {
      id: "category",
      enabled: true,
      feeds: ["discovery", "recommendation", "citation"],
      prompts: MEASUREMENT_SPEC.category.prompts,
      runs: MEASUREMENT_SPEC.category.runs,
      triggers: ["weekly"],
      sharedAcrossCategory: true,
    },
    brand: {
      id: "brand",
      enabled: true,
      // 정확도(총점 제외, "틀리게 말한 것 N건")와 진단("이름으로 물으면 우리 사이트를 찾아 읽는가")
      feeds: ["accuracy"],
      prompts: MEASUREMENT_SPEC.brand.prompts,
      runs: MEASUREMENT_SPEC.brand.runs,
      // 비용 버그 수정: 주 1회 전체 재측정(100곳 ≈ $14.3/월) 대신 등록 시 1회 + 소유자 요청(주 1회 한도)
      triggers: ["on_register", "on_owner_request"],
      sharedAcrossCategory: false,
      categoryIndependent: true,
      ownerRequestCooldownDays: 7,
    },
    usecase: {
      id: "usecase",
      enabled: false,
      feeds: ["discovery", "recommendation", "citation"],
      prompts: 0,
      runs: 0,
      triggers: [],
      sharedAcrossCategory: false,
    },
  },
};

export function enabledTiers(plan: TierPlan, trigger: Trigger): TierConfig[] {
  return (Object.values(plan.tiers) as TierConfig[]).filter((t) => t.enabled && t.triggers.includes(trigger));
}

/** 프롬프트 템플릿 채우기. {brand}, {category}, {usecase}만 허용 — 모르는 자리표시자는 오류. */
export function fillTemplate(template: string, vars: Partial<Record<"brand" | "category" | "usecase", string>>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => {
    if (key !== "brand" && key !== "category" && key !== "usecase") throw new Error(`unknown placeholder {${key}}`);
    const v = vars[key];
    if (v === undefined) throw new Error(`missing value for {${key}}`);
    return v;
  });
}
