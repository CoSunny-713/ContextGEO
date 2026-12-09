import type { Report } from "../api";
import type { RankKey } from "../components/Character";

/**
 * 결과 화면·공유 카드에 쓰는 문장. 전부 측정값에서 만든다 (새 수치 없음).
 * 예상도: 공개 화면 "샘플노트는 인턴이에요", 재방문 "이번 주는 사원이에요" + 지난주 대비.
 */
export const RANK_ORDER: { id: RankKey; name: string; min: number }[] = [
  { id: "intern", name: "인턴", min: 0 },
  { id: "staff", name: "사원", min: 20 },
  { id: "assistant_manager", name: "대리", min: 35 },
  { id: "manager", name: "과장", min: 50 },
  { id: "general_manager", name: "부장", min: 65 },
  { id: "ceo", name: "사장", min: 80 },
];

const hangulCode = (w: string) => (w.trim().at(-1) ?? "").charCodeAt(0) - 0xac00;
const isHangulEnd = (w: string) => { const c = hangulCode(w); return c >= 0 && c <= 11171; };
const hasBatchim = (w: string) => hangulCode(w) % 28 !== 0;

/** 받침에 맞는 조사. 한글이 아니면 병기 (예: "Notion을(를)"). */
export function josa(word: string, pair: "을/를" | "은/는" | "이/가"): string {
  const [withB, without] = pair.split("/") as [string, string];
  if (!isHangulEnd(word)) return `${word}${withB}(${without})`;
  return `${word}${hasBatchim(word) ? withB : without}`;
}
/** "인턴이에요" / "대리예요" */
export const copula = (word: string) => `${word}${isHangulEnd(word) && !hasBatchim(word) ? "예요" : "이에요"}`;

export interface View {
  who: string;
  rank: RankKey;
  rankName: string;
  total: number;
  next: { name: string; points: number } | null;
  /** 공개 화면 제목 (줄바꿈 포함) */
  title: string;
  /** 재방문 제목 */
  returnTitle: string;
  /** 제목 아래 한 줄 (심화 화면: 측정값 그대로) */
  line: string;
  /** 카드 화면·공유 카드 제목. 인턴은 평가가 아니라 출발로 말한다 (2026-12-09 사용자 결정) */
  cardTitle: string;
  /** 카드 화면·공유 카드 한 줄. 점수는 쓰지 않는다 */
  cardLine: string;
  /** 지난주 대비 (재방문). 기록이 없으면 null */
  delta: string | null;
  registered: boolean;
}

function nextOf(total: number, rank: RankKey) {
  const i = RANK_ORDER.findIndex((r) => r.id === rank);
  const nx = RANK_ORDER[i + 1];
  return nx ? { name: nx.name, points: Math.max(0, Math.round((nx.min - total) * 10) / 10) } : null;
}

export function viewOf(r: Report, who: string): View | null {
  const s = r.score;
  let rank: RankKey;
  let total: number;
  let line: string;
  let cardLine: string;
  if (s) {
    rank = s.rank as RankKey;
    total = s.total;
    const { k, n } = s.metrics.discovery;
    const hi = Math.round(s.metrics.discovery.interval.high * 100);
    // 0번이면 범위 위쪽만 말한다 ("많아야 N%")
    line = k === 0 ? `최근 Claude 답변 ${n}개에 한 번도 안 나왔어요. 실제로 나오는 비율은 많아야 ${hi}% 정도예요.` : `최근 Claude 답변 ${n}개 중 ${k}번 나왔어요.`;
    cardLine = k === 0 ? "AI가 아직 이름을 모르는 단계예요. 여기가 출발선이에요." : `AI 답변 ${n}개 중 ${k}번 이름이 나왔어요.`;
  } else if (r.provisional) {
    rank = r.provisional.rank as RankKey;
    total = r.provisional.total;
    const a = r.aiSearch;
    line = !a || a.checked === 0
      ? `기본기 ${r.provisional.docsPassed}/4만으로 매긴 직급이에요. 등록하면 매주 Claude 답변 20개에서 찾아요.`
      : `최근 Claude 답변 ${a.checked}개에서 이 도메인은 ${a.mentioned === 0 ? "한 번도 안 보였어요" : `${a.mentioned}번 보였어요`}. 사이트 주인이면 아래에서 이름으로도 물어볼 수 있어요.`;
    cardLine = "사이트 기본기만 보고 먼저 매긴 직급이에요. 여기가 출발선이에요.";
  } else return null;
  const rankName = RANK_ORDER.find((x) => x.id === rank)?.name ?? "인턴";
  const title = isHangulEnd(who) ? `${josa(who, "은/는")}\n${copula(rankName)}` : `${who}\n지금은 ${copula(rankName)}`;
  const cardTitle = rank === "intern" ? `${who}\n이제 막 입사했어요` : title;
  let delta: string | null = null;
  if (s && r.weekAgo) {
    const before = RANK_ORDER.findIndex((x) => x.id === r.weekAgo!.rank);
    const now = RANK_ORDER.findIndex((x) => x.id === rank);
    const d = Math.round((total - r.weekAgo.total) * 10) / 10;
    // 점수 차이가 오차 범위 안이면(scoreChange "same") 숫자 차이를 변화로 부르지 않는다 (레드팀 2-2)
    const same = r.scoreChange === "same" || d === 0;
    const pts = same ? "비슷해요 (오차 범위 안)" : `${d > 0 ? "+" : ""}${d.toFixed(1)}점`;
    const steps = ["", "한", "두", "세", "네", "다섯"][Math.abs(now - before)];
    const vs = same ? `점수는 ${pts}` : `지난주보다 ${pts}`;
    delta = now > before ? `${RANK_ORDER[before]!.name}에서 ${steps} 칸 올랐어요. ${vs}.`
      : now < before ? `${RANK_ORDER[before]!.name}에서 ${steps} 칸 내려왔어요. ${vs}.`
      : same ? "지난주와 비슷해요 (오차 범위 안)." : `지난주보다 ${pts}.`;
  }
  return { who, rank, rankName, total, next: nextOf(total, rank), title, returnTitle: `이번 주는\n${copula(rankName)}`, line, cardTitle, cardLine, delta, registered: r.registered };
}

export function shareText(v: View, url: string): string {
  return `${v.who}, AI 회사 직급 ‘${v.rankName}’ (Claude API 기준)\n${v.cardLine}\n${url}`;
}
