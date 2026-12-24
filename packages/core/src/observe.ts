import { hostOf, isOwnDomain, mentions, type CompanyIdentity } from "./match";
import { isRecommended } from "./judge";
import type { ResponseObs } from "./score";

/** 모델이 실제로 한 검색 (API 응답에 같이 오는 데이터, 추가 호출 없음). v4.0부터 저장. */
export interface SearchTrace {
  /** 검색 도구를 한 번이라도 썼는가 */
  searched: boolean;
  /** 모델이 던진 검색어 */
  queries: string[];
  /** 검색 결과로 받은 페이지 (인용 여부와 무관) */
  results: Array<{ url: string; title?: string }>;
  /** 검색 도구 오류 코드 */
  error: string | null;
}

/** 저장된 응답 + 판정(재검증 완료)을 회사 하나의 관측값으로 바꾼다. */
export interface StoredResponse {
  promptId: string;
  text: string;
  citationUrls: string[];
  /** revalidateRecommendations를 통과한 브랜드 목록. 판정 실패 시 null */
  recommended: string[] | null;
  /** v4.0 이전 응답은 null (검색 기록 없음) */
  search?: SearchTrace | null;
  /** 출력 상한에 걸려 잘린 답변 */
  truncated?: boolean;
}

/**
 * 검색 횟수 한도(max_uses)를 넘긴 두 번째 시도에서 나는 오류 코드.
 * 앞선 검색이 결과를 돌려줬다면 답변은 그 결과를 근거로 끝까지 나온 정상 답변이다.
 * 실측 2026-12-08 doppia 파일럿: 업종 답변 20개 중 8개가 이 경우였다 (모두 결과 9~10개, stop_reason end_turn).
 */
const MAX_USES_EXCEEDED = "max_uses_exceeded";

/** 표본에서 뺄 답변: 잘렸거나 검색 도구가 오류를 내서 검색 결과 없이 답했다 (레드팀 2-5). 검색을 안 한 답변은 실제 답변이므로 표본에 남긴다. */
export function isUsable(r: StoredResponse): boolean {
  if (r.truncated) return false;
  const err = r.search?.error;
  if (!err) return true;
  return err === MAX_USES_EXCEEDED && (r.search?.results.length ?? 0) > 0;
}

export function observe(r: StoredResponse, who: CompanyIdentity): ResponseObs {
  const httpsCites = r.citationUrls.filter((u) => u.startsWith("https://"));
  return {
    promptId: r.promptId,
    mentioned: mentions(r.text, who),
    recommended: r.recommended !== null && isRecommended(r.recommended, who),
    hasCitations: httpsCites.length > 0,
    citesOwnDomain: httpsCites.some((u) => isOwnDomain(u, who.domain)),
    usable: isUsable(r),
  };
}

/**
 * 답변마다 "어디서 빠졌나" (레드팀 추가 F-2). 모델 호출 없이 코드로 나눈다. 앞 단계일수록 먼저 고칠 곳.
 * - excluded: 잘렸거나 검색 오류 → 판단하지 않음
 * - unknown: 검색 기록이 없는 옛 답변
 * - no_search: 검색 없이 기억으로 답함 → 모델이 원래 아는 회사만 나온다
 * - not_found: 검색했지만 우리 페이지가 결과에 없음 → 검색 노출 문제
 * - found_not_cited: 결과에는 있었지만 인용 안 됨 → 페이지 내용 문제
 * - mentioned_not_recommended: 이름이 나오거나 인용됐지만 추천 목록엔 없음 → 경쟁에서 밀림
 * - recommended: 추천됨
 */
export type Stage = "excluded" | "unknown" | "no_search" | "not_found" | "found_not_cited" | "mentioned_not_recommended" | "recommended";
export const STAGES: Stage[] = ["no_search", "not_found", "found_not_cited", "mentioned_not_recommended", "recommended"];

export function stageOf(r: StoredResponse, who: CompanyIdentity): Stage {
  if (!isUsable(r)) return "excluded";
  const o = observe(r, who);
  if (o.recommended) return "recommended";
  if (o.mentioned || o.citesOwnDomain) return "mentioned_not_recommended";
  if (!r.search) return "unknown";
  if (r.search.results.some((x) => isOwnDomain(x.url, who.domain))) return "found_not_cited";
  return r.search.searched ? "not_found" : "no_search";
}

export interface Diagnosis {
  /** 단계별 답변 수 */
  stages: Record<Stage, number>;
  /** 판단한 답변 수 (excluded·unknown 제외) */
  judged: number;
  searched: number;
  /** 모델이 던진 검색어와 횟수 (많은 순) */
  queries: Array<{ query: string; count: number }>;
  /** 검색 결과에 자주 잡힌 사이트 (우리 포함 여부 표시) */
  resultHosts: Array<{ host: string; count: number; ours: boolean }>;
  /** 가장 많이 막힌 단계 (추천 제외). 판단한 답변이 없으면 null */
  bottleneck: Exclude<Stage, "excluded" | "unknown" | "recommended"> | null;
}

export function diagnose(rows: StoredResponse[], who: CompanyIdentity): Diagnosis {
  const stages = { excluded: 0, unknown: 0, no_search: 0, not_found: 0, found_not_cited: 0, mentioned_not_recommended: 0, recommended: 0 } as Record<Stage, number>;
  const q = new Map<string, number>();
  const hosts = new Map<string, number>();
  let searched = 0;
  for (const r of rows) {
    stages[stageOf(r, who)]++;
    if (!r.search || !isUsable(r)) continue;
    if (r.search.searched) searched++;
    for (const query of r.search.queries) {
      const k = query.trim();
      if (k) q.set(k, (q.get(k) ?? 0) + 1);
    }
    const seen = new Set<string>();
    for (const x of r.search.results) {
      const h = hostOf(x.url);
      if (h && !seen.has(h)) { seen.add(h); hosts.set(h, (hosts.get(h) ?? 0) + 1); }
    }
  }
  const judged = rows.length - stages.excluded - stages.unknown;
  const blockers = (["no_search", "not_found", "found_not_cited", "mentioned_not_recommended"] as const).filter((s) => stages[s] > 0);
  const bottleneck = blockers.length === 0 ? null : blockers.reduce((a, b) => (stages[b] > stages[a] ? b : a));
  return {
    stages,
    judged,
    searched,
    queries: [...q.entries()].map(([query, count]) => ({ query, count })).sort((a, b) => b.count - a.count).slice(0, 15),
    resultHosts: [...hosts.entries()].map(([host, count]) => ({ host, count, ours: isOwnDomain(`https://${host}`, who.domain) })).sort((a, b) => b.count - a.count).slice(0, 8),
    bottleneck,
  };
}
