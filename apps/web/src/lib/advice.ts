import { DEFAULT_SCORING } from "@geo/core/src/scoring-config";
import { DOCS_SCORED_COUNT } from "@geo/core/src/spec";
import { SCORED_CHECKS, type Check, type CheckId, type Insights, type Score, type Screening } from "../api";

/**
 * 원인(사유서)과 할 일(업무 지시)을 측정 근거에서 만든다.
 * 규칙: 근거 없는 예상 점수는 쓰지 않는다. 기본기 항목만 "+N점 즉시"(계산값), AI 지표는 "다음 측정에서 확인".
 */
export const CHECK_LABEL: Record<CheckId, { pass: string; fail: string; fix: string[] }> = {
  robots_ai_bots: { pass: "AI 검색 봇을 막지 않음", fail: "robots.txt가 AI 검색 봇을 막음", fix: ["robots.txt에서 OAI-SearchBot·Claude-SearchBot·PerplexityBot 차단 줄 삭제"] },
  indexable: { pass: "검색 색인·스니펫 허용", fail: "검색 색인 또는 스니펫이 막혀 있음", fix: ["noindex·nosnippet 메타 태그와 X-Robots-Tag 헤더 제거"] },
  text_basics: { pass: "가격·대상·기능이 글자로 있음", fail: "가격·대상·기능이 글자로 없음", fix: ["요금표를 이미지 대신 글자 표로", "대상(누구를 위한)과 핵심 기능 3개를 첫 화면 글자로"] },
  numbers: { pass: "수치·통계 있음", fail: "구체적 수치가 거의 없음", fix: ["사용 고객 수, 절감 시간 같은 확인 가능한 숫자를 문장으로"] },
  sources: { pass: "인용·외부 출처 있음", fail: "인용·외부 출처 없음", fix: ["고객 후기 인용이나 기사·리뷰 링크 추가"] },
  listed_on_cited_sites: { pass: "AI가 인용하는 외부 사이트에 등장", fail: "AI가 인용하는 외부 사이트에 아직 없음", fix: ["이 카테고리에서 AI가 인용한 리뷰·비교 사이트 확인", "각 사이트의 등록·제보 경로로 서비스 정보 제출"] },
};

export function checkTitle(c: Check): string {
  const l = CHECK_LABEL[c.id];
  if (c.status === "pass") return l.pass;
  if (c.status === "fail") return l.fail;
  return `${l.pass.replace(/ 있음$| 허용$| 않음$| 등장$/, "")} — 확인 불가`;
}

const DOCS_ITEM = DEFAULT_SCORING.metrics.docs.weight / DOCS_SCORED_COUNT;

/** 점수에 들어가는 기본기 항목인가 (v4: 4개. 수치·외부 출처는 근거가 약해 참고만) */
export const isScored = (id: CheckId) => SCORED_CHECKS.includes(id);

/** 기본기 1항목이 총점에서 몇 점인가. 소수 첫째 자리. (s3: 13점 ÷ 4항목) */
export function docsItemPoints(): number {
  return Math.round(DOCS_ITEM * 10) / 10;
}

/** 근거 강도: A 대규모 데이터·규칙 / B 업체 사례(통제군 없음) / C 추론. 출처는 planning/0퍼센트리스크 문서 3장. */
export interface Basis { strength: "A" | "B" | "C"; label: string; url?: string }
export const BASIS = {
  crawl: { strength: "A", label: "Brave 검색 크롤러 규칙 (Googlebot이 못 읽는 페이지·noindex는 제외)", url: "https://safe.search.brave.com/help/brave-search-crawler" },
  factPage: { strength: "B", label: "Seer Interactive 고객 사례: 사실 정리 페이지 4곳 중 3곳 효과 (통제군 없음)", url: "https://www.seerinteractive.com/insights/llms.txt-vs-ai-info-page" },
  mentions: { strength: "A", label: "Ahrefs 7.5만 브랜드: AI 노출과 가장 상관 큰 요인은 웹상 언급 (상관, 인과 아님)", url: "https://ahrefs.com/blog/ai-overview-brand-correlation/" },
  geoPaper: { strength: "A", label: "GEO 논문(KDD 2024): 인용구·통계·출처 추가 시 답변 반영 증가 (이미 검색에 잡힌 페이지 기준, 시뮬레이션)", url: "https://arxiv.org/pdf/2311.09735v2.pdf" },
} as const satisfies Record<string, Basis>;

export type When = "즉시 반영" | "이번 주 1회" | "다음 측정" | "몇 주 이상";
export interface Task { title: string; when: When; evidence: string; todo: string[]; verify: string; basis?: Basis }

const CHECK_BASIS: Partial<Record<CheckId, Basis>> = {
  robots_ai_bots: BASIS.crawl, indexable: BASIS.crawl, text_basics: BASIS.factPage, numbers: BASIS.geoPaper, sources: BASIS.geoPaper,
};

/**
 * 할 일. 순서는 근거 문서의 사다리 순서: 읽히게 → 사실 정리 → 외부 언급 → 문구 강화.
 * 문구 강화(수치·인용)는 검색에 잡힌 뒤에만 의미가 있어, AI 답변에 아직 안 나온 회사에선 뒤로 보낸다.
 */
export function tasks(score: Score | null | undefined, screening: Screening | null, insights?: Insights | null): Task[] {
  const per = docsItemPoints();
  const unseen = !score || score.metrics.discovery.k === 0;
  const first: Task[] = [];
  const late: Task[] = [];
  if (!screening) {
    first.push({ title: "기본기 점검 먼저 받기", when: "즉시 반영", evidence: "기본기 점검 기록 없음", todo: ["첫 화면에 도메인을 넣고 사이트 점검 받기 (AI 호출 없음)"], verify: `항목 하나 통과마다 +${per.toFixed(1)}점 (기본기)`, basis: BASIS.crawl });
  }
  for (const c of screening?.checks ?? []) {
    if (c.status !== "fail" || c.id === "listed_on_cited_sites") continue;
    const scored = isScored(c.id);
    const t: Task = {
      title: CHECK_LABEL[c.id].fail,
      when: scored ? "즉시 반영" : "다음 측정",
      evidence: c.detail,
      todo: CHECK_LABEL[c.id].fix,
      verify: scored ? `고치고 다시 검사하면 +${per.toFixed(1)}점 (기본기)` : "점수엔 안 들어가요. 검색 결과에 잡힌 뒤 답변에 쓰일 가능성을 높이는 참고 항목이에요",
      basis: CHECK_BASIS[c.id],
    };
    (scored ? first : late).push(t);
  }
  if (score && !score.metrics.accuracy.pending && score.metrics.accuracy.n > score.metrics.accuracy.k) {
    first.push({ title: "AI 오정보 바로잡기", when: "이번 주 1회", evidence: `틀린 주장 ${score.metrics.accuracy.n - score.metrics.accuracy.k}건`, todo: ["틀린 내용의 정답을 공식 페이지에 문장으로"], verify: "'정확도 다시 묻기'로 확인. 웹 검색이 새 페이지를 읽으면 바뀌고, 못 읽으면 그대로일 수 있음", basis: BASIS.factPage });
  }
  const listed = screening?.checks.find((c) => c.id === "listed_on_cited_sites");
  const others = (insights?.citedSites ?? []).filter((x) => !x.ours).slice(0, 3);
  if (listed?.status === "fail" || unseen) {
    first.push({
      title: "AI가 읽는 사이트에 소개되기",
      when: "몇 주 이상",
      evidence: others.length > 0
        ? `이번 주 AI가 가장 많이 인용한 곳: ${others.map((x) => `${x.host}(답변 ${x.count}개)`).join(", ")}`
        : listed?.detail ?? "이번 주 답변에서 아직 안 보임",
      todo: others.length > 0
        ? [`${others[0]!.host}에 이 카테고리 서비스가 어떻게 소개되는지 확인`, "각 사이트의 등록·제보 경로로 서비스 정보 제출 (대행·가짜 후기는 금지)"]
        : CHECK_LABEL.listed_on_cited_sites.fix,
      verify: "다음 측정부터 발견도·추천도·인용도로 확인. 반영까지 몇 주 걸릴 수 있음",
      basis: BASIS.mentions,
    });
  }
  return [...first, ...late];
}

/** 오늘 바로 올릴 수 있는 점수 = 실패한 점수 항목 수 × 1항목 점수 (외부 등재는 즉시 아님, 참고 항목은 0점) */
export function immediateFails(screening: Screening | null): Check[] {
  return (screening?.checks ?? []).filter((c) => c.status === "fail" && isScored(c.id) && c.id !== "listed_on_cited_sites");
}
export function immediateGain(screening: Screening | null): number {
  const n = immediateFails(screening).length;
  return Math.round(n * DOCS_ITEM * 10) / 10;
}

export function pct(x: number): string {
  return `${Math.round(x * 100)}%`;
}
