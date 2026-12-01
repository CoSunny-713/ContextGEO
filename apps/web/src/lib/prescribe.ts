import type { Report, Stage } from "../api";
import { BASIS, CHECK_LABEL, docsItemPoints, isScored, type Basis } from "./advice";
import { gapSummary } from "./progress";

/**
 * 처방: "내 사이트 어느 곳에 무엇을" 바꿀지. 수집한 데이터(측정 답변·검색어·검색 결과·사이트 점검)로 말할 수 있는 것만 쓴다.
 * - evidence: 그 처방을 내린 실제 데이터 (원문·숫자)
 * - effect: 고치면 어떻게 되는지. 사이트 점검 점수 항목만 "+N점 즉시", AI 지표는 "다음 측정에서 확인"
 * - inferred: 효과가 추론이면 true (화면에 "추론" 표시)
 */
export type Where = "robots.txt" | "홈페이지 <head>" | "홈페이지 제목·첫 화면" | "홈페이지 본문" | "요금·소개 페이지" | "외부 리뷰·비교 사이트";
export interface Rx {
  id: string;
  stage: Stage | "docs";
  where: Where;
  what: string;
  evidence: string;
  now: boolean;
  effect: string;
  inferred: boolean;
  /** 이 처방이 왜 통하는지에 대한 외부 근거 (등급·출처). 없으면 측정값 자체가 근거 */
  basis?: Basis;
}

const q = (s: string) => `‘${s}’`;

export function prescribe(r: Report): Rx[] {
  const out: Rx[] = [];
  const per = docsItemPoints();
  const sc = r.screening;
  const page = sc?.page;
  const d = r.diagnosis ?? null;
  const b = r.brand ?? null;
  const name = r.name ?? null;
  const fail = (id: string) => sc?.checks.find((c) => c.id === id && c.status === "fail");

  // 1) 읽히게 (검색 결과에 못 들어가는 원인 중 사이트 쪽에서 확인된 것)
  const robots = fail("robots_ai_bots");
  if (robots) out.push({ id: "robots", stage: "docs", where: "robots.txt", what: "AI 검색 봇을 막는 Disallow 줄 지우기", evidence: robots.detail, now: true, effect: `다시 확인하면 +${per.toFixed(1)}점. 막혀 있으면 검색 결과에 들어갈 수 없어요`, inferred: false, basis: BASIS.crawl });
  const idx = fail("indexable");
  if (idx) out.push({ id: "indexable", stage: "docs", where: "홈페이지 <head>", what: "noindex·nosnippet 메타 태그(또는 X-Robots-Tag 헤더) 지우기", evidence: idx.detail, now: true, effect: `다시 확인하면 +${per.toFixed(1)}점`, inferred: false, basis: BASIS.crawl });

  // 2) 이름으로 찾히게
  if (page && name && !page.nameInHeading) {
    out.push({
      id: "name-heading", stage: "not_found", where: "홈페이지 제목·첫 화면",
      what: `페이지 제목(<title>)이나 첫 큰 제목(<h1>)에 서비스 이름 ${q(name)} 넣기`,
      evidence: `지금 제목 ${page.title ? q(page.title) : "없음"}, 첫 큰 제목 ${page.h1 ? q(page.h1) : "없음"}${b && b.traced > 0 ? ` · 이름으로 물은 ${b.traced}번 중 우리 사이트가 결과에 ${b.ownInResults}번` : ""}`,
      now: false, effect: "점수 항목은 아니에요. 이름 검색에서 우리 페이지를 찾기 쉬워진다고 봐요", inferred: true,
    });
  }

  // 3) AI가 실제로 쓴 검색어의 낱말이 홈페이지에 없음
  const gaps = (page?.queryTerms ?? []).filter((t) => t.missing.length > 0);
  if (gaps.length > 0) {
    const missing = [...new Set(gaps.flatMap((g) => g.missing))].slice(0, 6);
    out.push({
      id: "query-terms", stage: "not_found", where: "홈페이지 본문",
      what: `${missing.map(q).join(", ")} 같은 말을 첫 문단·기능 소개에 실제 문장으로 쓰기 (해당되는 것만)`,
      evidence: gaps.slice(0, 3).map((g) => `Claude 검색어 ${q(g.query)} → 홈페이지에 없는 낱말 ${g.missing.map(q).join(", ")}`).join(" / "),
      now: false, effect: "다음 측정에서 '검색 결과에 없음'이 줄어드는지 확인. 낱말이 있다고 바로 결과에 잡히는 건 아니에요", inferred: true,
    });
  }

  // 4) 가격·대상·기능을 글자로
  const tb = fail("text_basics");
  if (tb) out.push({ id: "text-basics", stage: "found_not_cited", where: "홈페이지 제목·첫 화면", what: "가격·대상·핵심 기능을 이미지가 아닌 글자 문장으로", evidence: tb.detail, now: true, effect: `다시 확인하면 +${per.toFixed(1)}점. 답변에 옮겨 쓸 문장이 생겨요(추론)`, inferred: false, basis: BASIS.factPage });

  // 5) AI가 틀리게 말한 것
  for (const w of b?.claims.wrongQuotes ?? []) {
    out.push({ id: `wrong-${w.field}`, stage: "mentioned_not_recommended", where: "요금·소개 페이지", what: `${FIELD[w.field] ?? w.field} 정답을 한 문장으로 분명히 쓰기`, evidence: `Claude 답변 원문: ${q(w.quote)}`, now: false, effect: "관리 화면 '정확도 다시 묻기'(주 1회)로 확인", inferred: false });
  }

  // 6) 검색 결과를 차지한 외부 사이트
  const hosts = (d?.resultHosts ?? []).filter((h) => !h.ours).slice(0, 3);
  // 출처 갭 목록(페이지 단위, 경쟁사는 있고 우리는 없는 곳)이 있으면 그쪽이 더 구체적이라 이 뭉뚱그린 처방은 뺀다
  const pageLevel = (gapSummary(r)?.gaps.length ?? 0) > 0;
  if (d && hosts.length > 0 && d.stages.not_found > 0 && !pageLevel) {
    out.push({
      id: "external", stage: "not_found", where: "외부 리뷰·비교 사이트",
      what: `${hosts.map((h) => h.host).join(", ")}에 이 업종 서비스가 어떻게 소개되는지 보고, 등록·제보 경로로 서비스 정보 보내기 (대행·가짜 후기 금지)`,
      evidence: `이번 주 검색 ${d.searched}번 중 ${hosts.map((h) => `${h.host} ${h.count}번`).join(", ")} 결과에 잡힘 · 우리 페이지 없음 ${d.stages.not_found}개`,
      now: false, effect: "몇 주 걸릴 수 있어요. 다음 측정부터 확인", inferred: true, basis: BASIS.mentions,
    });
  }

  // 7) 참고 항목 (점수 밖)
  for (const id of ["numbers", "sources"] as const) {
    const c = fail(id);
    if (c && !isScored(id)) out.push({ id, stage: "found_not_cited", where: "홈페이지 본문", what: CHECK_LABEL[id].fix[0]!, evidence: c.detail, now: false, effect: "점수엔 안 들어가요. 검색 결과에 잡힌 뒤에 의미가 있어요", inferred: true, basis: BASIS.geoPaper });
  }
  return out;
}

const FIELD: Record<string, string> = { price: "가격", target: "대상", feature: "기능" };
