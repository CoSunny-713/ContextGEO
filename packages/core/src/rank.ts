import type { Interval } from "./wilson";
import type { MetricKey } from "./spec";

/** 직급 구간 [임시값] — 판정기준 v2 2-2 */
export const RANKS = [
  { id: "intern", name: "인턴", min: 0 },
  { id: "staff", name: "사원", min: 20 },
  { id: "assistant_manager", name: "대리", min: 35 },
  { id: "manager", name: "과장", min: 50 },
  { id: "general_manager", name: "부장", min: 65 },
  { id: "ceo", name: "사장", min: 80 },
] as const;
export type RankId = (typeof RANKS)[number]["id"];

function indexOf(id: RankId): number {
  return RANKS.findIndex((r) => r.id === id);
}

export function rankForScore(score: number): RankId {
  let idx = 0;
  for (let i = 0; i < RANKS.length; i++) if (score >= RANKS[i]!.min) idx = i;
  return RANKS[idx]!.id;
}

/**
 * 히스테리시스 직급 변경 (판정기준 v3 3-3).
 * 승진: 점수 ≥ 다음 기준 AND 오차 하한 ≥ 현재 기준. 강등: 점수 < 현재 기준 AND 오차 상한 < 현재 기준.
 * 이전 직급이 없으면 점수 구간 그대로.
 */
export function nextRank(previous: RankId | null, score: number, ci: Interval): RankId {
  if (previous === null) return rankForScore(score);
  let idx = indexOf(previous);
  // 승진 (여러 단계 가능)
  while (idx + 1 < RANKS.length && score >= RANKS[idx + 1]!.min && ci.low >= RANKS[idx]!.min) idx++;
  // 강등 (여러 단계 가능)
  while (idx > 0 && score < RANKS[idx]!.min && ci.high < RANKS[idx]!.min) idx--;
  return RANKS[idx]!.id;
}

export type Badge =
  | { kind: "threshold"; label: string; target: RankId }
  | { kind: "boundary"; label: string; current: RankId }
  | null;

/** 경계 배지: 오차 범위가 다음 기준을 넘으면 "과장 문턱", 현재 기준 아래로 걸치면 "대리 유지 중(경계)". */
export function badgeFor(rank: RankId, ci: Interval): Badge {
  const idx = indexOf(rank);
  const cur = RANKS[idx]!;
  const next = RANKS[idx + 1];
  if (next && ci.high >= next.min) return { kind: "threshold", label: `${next.name} 문턱`, target: next.id };
  if (idx > 0 && ci.low < cur.min) return { kind: "boundary", label: `${cur.name} 유지 중(경계)`, current: cur.id };
  return null;
}

/** 승진까지 남은 점수 (사장이면 null) */
export function pointsToPromotion(rank: RankId, score: number): number | null {
  const next = RANKS[indexOf(rank) + 1];
  return next ? Math.max(0, Math.ceil((next.min - score) * 10) / 10) : null;
}

/** 별명 [추천값]: 카테고리 내 백분위가 가장 높은 지표. 가장 낮은 지표 = 승진 과제. */
export const NICKNAMES: Record<Exclude<MetricKey, "docs">, string> = {
  discovery: "인맥 넓은",
  recommendation: "에이스",
  accuracy: "꼼꼼한",
  citation: "자료 잘 챙기는",
};

export function nicknameFor(percentiles: Partial<Record<Exclude<MetricKey, "docs">, number>>): {
  nickname: string | null;
  strongest: Exclude<MetricKey, "docs"> | null;
  weakest: Exclude<MetricKey, "docs"> | null;
} {
  const order: Exclude<MetricKey, "docs">[] = ["discovery", "recommendation", "accuracy", "citation"];
  const entries = order.filter((k) => percentiles[k] !== undefined).map((k) => [k, percentiles[k]!] as const);
  if (entries.length === 0) return { nickname: null, strongest: null, weakest: null };
  let best = entries[0]!;
  let worst = entries[0]!;
  for (const e of entries) {
    if (e[1] > best[1]) best = e;
    if (e[1] < worst[1]) worst = e;
  }
  return { nickname: NICKNAMES[best[0]], strongest: best[0], weakest: worst[0] };
}

/** 직급 표시 문구. 발견 0% → "서류 전형 중 N/6" (판정기준 v2 2-2, 실행계획 P1-3) */
export function displayTitle(args: { discoveryZero: boolean; docsPassed: number; rank: RankId }): string {
  if (args.discoveryZero) {
    return args.docsPassed >= 6 ? "서류 합격 · 인턴 발령 대기" : `서류 전형 중 · ${args.docsPassed}/6`;
  }
  return RANKS[indexOf(args.rank)]!.name;
}
