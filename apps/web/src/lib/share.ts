import type { Report } from "../api";

/** 공유 카드·헤드라인·공유 문구. 전부 측정값에서 만든다 (새 수치 없음). */
const NICK: Record<string, string> = { discovery: "인맥 넓은", recommendation: "에이스", citation: "자료 잘 챙기는", accuracy: "꼼꼼한" };
const WEAK: Record<string, string> = { discovery: "발견도", recommendation: "추천도", citation: "인용도", accuracy: "정확도" };

export interface CardData {
  heading: "발 령" | "서류 전형";
  company: string;
  dept: string;
  rankLine: string;
  stat: string;
  quote: string | null;
  next: string;
  sealTop: string;
  footer: string;
  date: string;
}

/** 받침에 맞는 조사. 한글이 아니면 병기 (예: "Notion을(를)"). */
export function josa(word: string, pair: "을/를" | "은/는"): string {
  const [withB, without] = pair.split("/") as [string, string];
  const last = word.trim().at(-1) ?? "";
  const code = last.charCodeAt(0) - 0xac00;
  if (code < 0 || code > 11171) return `${word}${withB}(${without})`;
  return `${word}${code % 28 === 0 ? without : withB}`;
}

export function headline(r: Report, who: string): string | null {
  const s = r.score;
  if (!s) return null;
  const { k, n } = s.metrics.discovery;
  if (!/[가-힣]$/.test(who.trim())) {
    // 도메인·영문 이름은 조사를 붙이면 어색해서 문장 구조를 바꾼다
    return k === 0 ? `${who}, AI에게 ${n}번 물었더니 아직 한 번도 안 나왔습니다` : `${who}, AI에게 ${n}번 물었더니 ${k}번 나왔습니다`;
  }
  return k === 0 ? `AI에게 ${n}번 물었더니, ${josa(who, "은/는")} 아직 한 번도 안 나왔습니다` : `AI에게 ${n}번 물었더니, ${k}번 ${josa(who, "을/를")} 말했습니다`;
}

/** 별명: 원래 기준은 카테고리 안 백분위(판정기준 v2). 비교 데이터가 쌓이기 전까지 지표 달성률로 대신한다. */
function nickAndWeak(r: Report): { nick: string; weak: string } {
  const m = r.score!.metrics;
  const fill: [string, number][] = [["discovery", m.discovery.points / m.discovery.maxPoints], ["recommendation", m.recommendation.points / m.recommendation.maxPoints], ["citation", m.citation.points / m.citation.maxPoints]];
  if (!m.accuracy.pending) fill.push(["accuracy", m.accuracy.points / m.accuracy.maxPoints]);
  fill.sort((a, b) => b[1] - a[1]);
  return { nick: NICK[fill[0]![0]] ?? "", weak: WEAK[fill[fill.length - 1]![0]] ?? "" };
}

export function cardFor(r: Report, who: string): CardData | null {
  const s = r.score;
  if (!r.registered || !s) return null;
  const date = (r.measuredAt ?? s.computedAt ?? "").slice(0, 10);
  const dept = r.category?.name ?? "-";
  const { k, n } = s.metrics.discovery;
  const footer = `Claude 웹 검색 API 기준 · AI 답변 ${n}개 · 실제 앱 답변과 다를 수 있음`;
  const stat = `AI에게 ‘${dept}’ 서비스를 ${n}번 물었더니 ${k === 0 ? "아직 0번 나왔습니다" : `${k}번 나왔습니다`}`;
  const quote = r.insights?.quote?.sentence ?? null;
  if (k === 0) {
    const passed = r.screening?.passed ?? s.metrics.docs.k;
    return { heading: "서류 전형", company: who, dept, rankLine: `서류 ${passed}/6`, stat, quote: null,
      next: "매주 월요일 다시 측정합니다. 0에서 시작합니다.", sealTop: "심사중", footer, date };
  }
  const { nick, weak } = nickAndWeak(r);
  const promo = s.pointsToPromotion !== null && s.pointsToPromotion > 0 ? `승진까지 ${s.pointsToPromotion.toFixed(1)}점 · ` : "";
  return { heading: "발 령", company: who, dept, rankLine: `${nick} ${s.rankName ?? ""}`.trim(), stat, quote,
    next: `${promo}승진 과제 ${weak}`, sealTop: s.rankName ?? "", footer, date };
}

export function shareText(c: CardData, url: string): string {
  return `${c.company}, AI 회사 직급 ‘${c.rankLine}’\n${c.stat}.\n${url}`;
}
