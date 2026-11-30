import { describe, expect, it } from "vitest";
import { DEFAULT_TIER_PLAN, enabledTiers, fillTemplate, type TierPlan } from "../src/tiers";
import { estimateMonthlyCost } from "../src/cost";

const base = { usdPerCall: 0.011, categories: 4, companies: 100, newCompaniesPerMonth: 30, ownerRequestShare: 0.2, ownerRequestsPerMonth: 4 };

describe("비용 버그 재현과 수정", () => {
  it("v3 원안(브랜드 주 1회 × 100곳)은 약 $14.3/월 — 문서의 $1.4는 오기", () => {
    const old: TierPlan = structuredClone(DEFAULT_TIER_PLAN);
    old.tiers.brand.triggers = ["weekly"];
    const c = estimateMonthlyCost(old, base);
    expect(c.brandUsd).toBeCloseTo(14.29, 1);
    expect(c.categoryUsd).toBeCloseTo(3.81, 1);
  });
  it("수정안(등록 시 1회 + 소유자 요청 주 1회 한도)은 $10 상한 안", () => {
    const c = estimateMonthlyCost(DEFAULT_TIER_PLAN, base);
    // 등록 30곳×3 + 100곳×20%×4회×3 = 90 + 240 = 330회 ≈ $3.63
    expect(c.brandUsd).toBeCloseTo(3.63, 1);
    expect(c.totalUsd).toBeLessThan(9);
  });
});

describe("tier 설정", () => {
  it("기본은 사다리 꺼짐, usecase 비활성", () => {
    expect(DEFAULT_TIER_PLAN.ladderEnabled).toBe(false);
    expect(enabledTiers(DEFAULT_TIER_PLAN, "weekly").map((t) => t.id)).toEqual(["category"]);
    expect(enabledTiers(DEFAULT_TIER_PLAN, "on_register").map((t) => t.id)).toEqual(["brand"]);
  });
  it("템플릿", () => {
    expect(fillTemplate("{brand}은 어떤 서비스야?", { brand: "다글로" })).toBe("다글로은 어떤 서비스야?");
    expect(() => fillTemplate("{evil}", {})).toThrow();
    expect(() => fillTemplate("{brand}", {})).toThrow();
  });
});
