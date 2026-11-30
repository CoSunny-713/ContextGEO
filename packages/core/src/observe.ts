import { isOwnDomain, mentions, type CompanyIdentity } from "./match";
import { isRecommended } from "./judge";
import type { ResponseObs } from "./score";

/** 저장된 응답 + 판정(재검증 완료)을 회사 하나의 관측값으로 바꾼다. */
export interface StoredResponse {
  promptId: string;
  text: string;
  citationUrls: string[];
  /** revalidateRecommendations를 통과한 브랜드 목록. 판정 실패 시 null */
  recommended: string[] | null;
}

export function observe(r: StoredResponse, who: CompanyIdentity): ResponseObs {
  const httpsCites = r.citationUrls.filter((u) => u.startsWith("https://"));
  return {
    promptId: r.promptId,
    mentioned: mentions(r.text, who),
    recommended: r.recommended !== null && isRecommended(r.recommended, who),
    hasCitations: httpsCites.length > 0,
    citesOwnDomain: httpsCites.some((u) => isOwnDomain(u, who.domain)),
  };
}
