/**
 * 질문 단계(tier) 설정.
 * 3단 사다리(브랜드 → 용도 → 카테고리)는 파일럿 실측 결과를 보고 확정한다 (0퍼센트리스크 문서 2-5).
 * 그 전까지는 판정기준 v3 그대로: category(점수) + brand(정확도). usecase는 꺼둔다.
 * 사다리를 켜는 건 이 설정만 바꾸면 되도록, 엔진은 tier를 하드코딩하지 않는다.
 */
export type TierId = "brand" | "usecase" | "category";

/** 언제 실행하나. weekly = 주간 cron, on_register = 회사 등록 시 1회, on_owner_request = 소유자 요청 */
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
      prompts: 5,
      runs: 4,
      triggers: ["weekly"],
      sharedAcrossCategory: true,
    },
    brand: {
      id: "brand",
      enabled: true,
      feeds: ["accuracy"],
      prompts: 3,
      runs: 1,
      // 비용 버그 수정: 주 1회 전체 재측정(100곳 ≈ $14.3/월) 대신 등록 시 1회 + 소유자 요청(주 1회 한도)
      triggers: ["on_register", "on_owner_request"],
      sharedAcrossCategory: false,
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
