import { z } from "zod";
import { mentions, normalizeText, type CompanyIdentity } from "./match";

/**
 * 판정 모델 출력 스키마. 판정 모델은 '추천 목록'과 '주장'만 뽑는다.
 * 언급(발견도)·인용(인용도)은 코드로 계산하므로 모델에 맡기지 않는다.
 */
export const RecommendationJudgement = z.object({
  recommended: z.array(z.string().min(1).max(80)).max(30),
});
export type RecommendationJudgement = z.infer<typeof RecommendationJudgement>;

export const ClaimJudgement = z.object({
  claims: z
    .array(
      z.object({
        field: z.enum(["price", "target", "feature", "other"]),
        /** 응답 원문에서 그대로 옮긴 문장 조각 */
        quote: z.string().min(2).max(300),
        verdict: z.enum(["correct", "wrong", "unverifiable"]),
      }),
    )
    .max(20),
});
export type ClaimJudgement = z.infer<typeof ClaimJudgement>;

/** 모델이 뽑은 추천 브랜드 중 원문에 실제로 있는 것만 남긴다 (환각·주입 방지). */
export function revalidateRecommendations(rawText: string, j: unknown): string[] {
  const parsed = RecommendationJudgement.safeParse(j);
  if (!parsed.success) return [];
  const hay = normalizeText(rawText);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const b of parsed.data.recommended) {
    const n = normalizeText(b.trim());
    if (n.length < 2 || !hay.includes(n) || seen.has(n)) continue;
    seen.add(n);
    out.push(b.trim());
  }
  return out;
}

export function isRecommended(validatedBrands: string[], who: CompanyIdentity): boolean {
  return validatedBrands.some((b) => mentions(b, who) || [who.name, ...who.aliases].some((a) => normalizeText(a) === normalizeText(b)));
}

/** 주장 판정 재검증: quote가 원문에 그대로 있어야 인정. 스키마 위반이면 전부 버림. */
export function revalidateClaims(rawText: string, j: unknown): ClaimJudgement["claims"] {
  const parsed = ClaimJudgement.safeParse(j);
  if (!parsed.success) return [];
  const hay = normalizeText(rawText);
  return parsed.data.claims.filter((c) => hay.includes(normalizeText(c.quote)));
}
