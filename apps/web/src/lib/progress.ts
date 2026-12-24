import type { ChangeKind, GapEntry, Report, RxStatus, SourceKind } from "../api";

/**
 * 처방 진행: 소유자가 바꾼 상태(할 일 → 하는 중 → 했어요) + 기계 확인.
 * "확인됨"은 저장하지 않는다. 출처 갭은 그 페이지를 다시 읽어 우리 이름이 있으면(status "in") 확인됨.
 */
export type Progress = RxStatus | "verified";

export const gapKey = (url: string) => `gap:${url}`;

export function statusOf(r: Report, key: string): { status: RxStatus; updatedAt: string | null } {
  const hit = r.prescriptionStatus?.find((p) => p.key === key);
  return hit ? { status: hit.status, updatedAt: hit.updatedAt } : { status: "todo", updatedAt: null };
}

export function nextStatus(s: RxStatus): RxStatus {
  return s === "todo" ? "doing" : s === "doing" ? "done" : "todo";
}

/** 출처 하나의 진행 상태. 우리 이름이 그 페이지에 있으면 소유자가 누르지 않았어도 확인됨 */
export function gapProgress(r: Report, e: GapEntry): Progress {
  if (e.status === "in") return "verified";
  return statusOf(r, gapKey(e.url)).status;
}

export const PROGRESS_LABEL: Record<Progress, string> = { todo: "할 일", doing: "하는 중", done: "했어요", verified: "확인됨" };

export const KIND_LABEL: Record<SourceKind, string> = {
  competitor: "경쟁사 자사 글",
  comparison: "비교·추천 글",
  directory: "서비스 목록 사이트",
  community: "커뮤니티",
  blog: "개인 블로그",
  article: "기사·글",
};

export const CHANGE_LABEL: Record<ChangeKind, string> = {
  page: "페이지 문구",
  price: "가격 표시",
  comparison: "비교 글",
  outreach: "외부 글 요청",
  listing: "목록 사이트 등록",
  robots: "robots·색인",
  other: "그 밖",
};

/** 출처 갭 요약 한 줄. 검사 기록이 없으면 null (다음 측정부터) */
export function gapSummary(r: Report): { gaps: GapEntry[]; inside: GapEntry[]; unread: number; line: string } | null {
  const g = r.sourceGap;
  if (!g || g.checked === 0 || g.entries.length === 0) return null;
  const gaps = g.entries.filter((e) => e.status === "gap");
  const inside = g.entries.filter((e) => e.status === "in");
  const unread = g.entries.filter((e) => e.status === "unread").length;
  const line = gaps.length === 0
    ? `Claude가 이번 주 2번 이상 읽은 글 ${g.entries.length}개 중 경쟁사만 있고 우리가 없는 곳은 없어요.`
    : `Claude가 이번 주 2번 이상 읽은 글 ${g.entries.length}개 중 ${gaps.length}개에 경쟁사는 있고 우리는 없어요.`;
  return { gaps, inside, unread, line };
}

/** 등장률 범위 표기: "2~41%" */
export function pctRange(low: number, high: number): string {
  return `${Math.round(low * 100)}~${Math.round(high * 100)}%`;
}
