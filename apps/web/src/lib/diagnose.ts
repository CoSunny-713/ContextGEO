import type { BrandDiagnosis, Diagnosis, Stage, WeekCount, Change } from "../api";

/**
 * GEO 진단 문장. 답변 하나가 어디서 막혔는지(5단계)를 사람 말로 바꾼다.
 * 순서는 AI가 답을 만드는 순서: 검색함 → 검색 결과에 우리 페이지 → 답변에 이름 → 추천.
 * 모든 수치는 서버 진단값 그대로 (새 수치 없음).
 */
export const FUNNEL: { stage: Stage; label: string; hint: string }[] = [
  { stage: "no_search", label: "검색 없이 답함", hint: "AI가 웹을 찾지 않고 이미 아는 것만으로 답했어요" },
  { stage: "not_found", label: "검색했지만 우리 페이지가 결과에 없음", hint: "검색은 했는데 우리 사이트가 결과 목록에 없었어요" },
  { stage: "found_not_cited", label: "결과엔 있었지만 답변에 안 씀", hint: "우리 페이지를 찾고도 답변에는 쓰지 않았어요" },
  { stage: "mentioned_not_recommended", label: "이름은 나왔지만 추천 목록엔 없음", hint: "언급은 됐지만 추천 목록에 들지 못했어요" },
  { stage: "recommended", label: "추천됨", hint: "추천 목록에 들었어요" },
];

export interface Bottleneck { title: string; why: string; todo: string[] }

/** 가장 많이 막힌 단계 → 할 일. 단계의 뜻은 레드팀 보고서 F-2(기억에 없음 / 색인·노출 / 페이지 내용 / 경쟁), 처방 문구는 추론. */
export const BOTTLENECK: Partial<Record<Stage, Bottleneck>> = {
  no_search: {
    title: "AI가 검색 없이 기억만으로 답해요",
    why: "검색을 안 한 답변은 AI가 원래 아는 이름만 꺼내요. 기억에 우리가 없으면 여기서 빠져요.",
    todo: ["외부 리뷰·비교 글에 이름이 쌓이게 하기 (몇 주 이상)", "검색을 하는 질문에서 먼저 잡히도록 아래 단계를 우선 처리"],
  },
  not_found: {
    title: "검색 결과에 우리 페이지가 없어요",
    why: "AI가 쓴 검색어로 찾았을 때 우리 사이트가 결과에 없었어요. 답변에 나오려면 먼저 결과에 잡혀야 해요.",
    todo: ["아래 'Claude는 이렇게 검색했어요'의 검색어를 우리 페이지 제목·첫 문단에 그대로 쓰기", "결과에 자주 잡힌 사이트(리뷰·비교 글)에 소개되기"],
  },
  found_not_cited: {
    title: "찾고도 답변에 안 써요",
    why: "검색 결과엔 우리 페이지가 있었는데 다른 페이지를 골랐어요. 답에 바로 쓸 문장이 없으면 이렇게 돼요.",
    todo: ["가격·대상·핵심 기능을 한 문장씩 글자로 (이미지·탭 안에 숨기지 않기)", "질문 문장에 바로 답하는 짧은 문단 만들기"],
  },
  mentioned_not_recommended: {
    title: "이름은 나오는데 추천은 안 돼요",
    why: "AI가 우리를 알지만 '누구에게 맞는지'를 고를 근거가 부족해요.",
    todo: ["누구에게 맞는지(팀 규모·상황)를 페이지에 분명히", "비교 글에서 우리 장점이 드러나는 기준(가격·한국어·보안 등) 정리"],
  },
};

export function topStage(d: Diagnosis): { stage: Stage; n: number } | null {
  if (!d.bottleneck) return null;
  return { stage: d.bottleneck, n: d.stages[d.bottleneck] };
}

/** 이번 주 등장 문장. 0번이면 오차 범위 위쪽만 말한다 ("최대 N%"). */
export function weekLine(w: WeekCount): string {
  if (w.k === 0) {
    const hi = w.high !== undefined ? ` 실제로는 많아야 ${Math.round(w.high * 100)}% 정도로 봐요.` : "";
    return `답변 ${w.n}개에 한 번도 안 나왔어요.${hi}`;
  }
  return `답변 ${w.n}개 중 ${w.k}번 나왔어요`;
}

/** 지난주 대비. 오차 범위 안이면 '비슷해요'라고 말하고 숫자 차이를 변화로 부르지 않는다 (레드팀 2-2). */
export function changeLine(change: Change | null | undefined, last: WeekCount | null): string {
  if (!last) return "첫 주예요. 다음 측정부터 지난주와 비교해요.";
  const before = `지난주는 ${last.n}개 중 ${last.k}번.`;
  if (change === "up") return `${before} 오차 범위를 넘어 늘었어요.`;
  if (change === "down") return `${before} 오차 범위를 넘어 줄었어요.`;
  return `${before} 지난주와 비슷해요 (오차 범위 안).`;
}

/** 이름으로 물었을 때 (브랜드 진단) 한 줄 요약 */
export function brandLine(b: BrandDiagnosis): string {
  if (b.traced === 0) return `이름으로 물은 답변 ${b.responses}개. 검색 기록이 없어 결과 확인은 못 했어요.`;
  if (b.ownInResults === 0) return `이름으로 물어도 ${b.traced}번 모두 우리 사이트가 검색 결과에 없었어요.`;
  return `이름으로 물은 ${b.traced}번 중 ${b.ownInResults}번 우리 사이트가 결과에 있었고, ${b.ownCited}번 답변에 인용됐어요.`;
}
