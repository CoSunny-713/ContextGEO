import type { TierPlan } from "./tiers";

/**
 * 월 비용 추정 (가정값). 실제 단가는 첫 실측(P2-4) 후 usage로 교체한다.
 * [가정] 응답 1개 ≈ $0.011 (검색 1회 $0.01 + Haiku 토큰) — 자율개발루프 실행계획 1장.
 */
export const WEEKS_PER_MONTH = 4.33;

export interface CostAssumptions {
  usdPerCall: number;
  categories: number;
  companies: number;
  /** 회사 등록이 월에 몇 곳 새로 생기나 */
  newCompaniesPerMonth: number;
  /** 소유자 요청 재측정을 하는 회사 비율과 월 횟수 */
  ownerRequestShare: number;
  ownerRequestsPerMonth: number;
}

export interface CostBreakdown { categoryUsd: number; brandUsd: number; totalUsd: number }

export function estimateMonthlyCost(plan: TierPlan, a: CostAssumptions): CostBreakdown {
  const cat = plan.tiers.category;
  const categoryCalls = cat.enabled && cat.triggers.includes("weekly") ? a.categories * cat.prompts * cat.runs * WEEKS_PER_MONTH : 0;
  const usecase = plan.tiers.usecase;
  const usecaseCalls = usecase.enabled && usecase.triggers.includes("weekly")
    ? (usecase.sharedAcrossCategory ? a.categories : a.companies) * usecase.prompts * usecase.runs * WEEKS_PER_MONTH
    : 0;

  const b = plan.tiers.brand;
  const perRun = b.prompts * b.runs;
  let brandCalls = 0;
  if (b.enabled) {
    if (b.triggers.includes("weekly")) brandCalls += a.companies * perRun * WEEKS_PER_MONTH;
    if (b.triggers.includes("on_register")) brandCalls += a.newCompaniesPerMonth * perRun;
    if (b.triggers.includes("on_owner_request")) {
      const maxPerMonth = b.ownerRequestCooldownDays ? 30 / b.ownerRequestCooldownDays : Infinity;
      brandCalls += a.companies * a.ownerRequestShare * Math.min(a.ownerRequestsPerMonth, maxPerMonth) * perRun;
    }
  }
  const categoryUsd = (categoryCalls + usecaseCalls) * a.usdPerCall;
  const brandUsd = brandCalls * a.usdPerCall;
  return { categoryUsd, brandUsd, totalUsd: categoryUsd + brandUsd };
}
