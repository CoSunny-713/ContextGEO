import { DEFAULT_SCORING } from "@geo/core/src/scoring-config";
import { DOCS_SCORED_COUNT } from "@geo/core/src/spec";
import { SCORED_CHECKS, type Check, type CheckId } from "../api";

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
  braveSubmit: { strength: "A", label: "Brave 검색 도움말: 사이트 주인이 URL 제출 양식으로 읽기를 요청할 수 있음", url: "https://safe.search.brave.com/help/brave-search-crawler" },
  // A가 아니다: 대상 페이지를 모델 입력에 미리 넣어 준 생성 단계 실험이라 실제 웹 검색 효과로 옮기는 건 추론 (2026-12-08 리서치 레드팀)
  geoPaper: { strength: "C", label: "GEO 논문(KDD 2024): 페이지를 AI에 미리 넣어 준 실험에서 인용구·통계·출처 추가 시 반영 증가. 실제 검색에서도 그런지는 추론", url: "https://arxiv.org/pdf/2311.09735v2.pdf" },
} as const satisfies Record<string, Basis>;

export function pct(x: number): string {
  return `${Math.round(x * 100)}%`;
}
