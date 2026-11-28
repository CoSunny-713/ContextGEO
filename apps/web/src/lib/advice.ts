import type { Check, CheckId, Score, Screening } from "../api";

/**
 * 원인(사유서)과 할 일(업무 지시)을 측정 근거에서 만든다.
 * 규칙: 근거 없는 예상 점수는 쓰지 않는다. 서류 항목만 "+N점 즉시"(계산값), AI 지표는 "다음 측정에서 확인".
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

/** 서류 1항목이 총점에서 몇 점인가 (정확도 미확인이면 100/75 환산). 소수 첫째 자리. */
export function docsItemPoints(accuracyUnverified: boolean): number {
  const raw = 10 / 6;
  return Math.round(raw * (accuracyUnverified ? 100 / 75 : 1) * 10) / 10;
}

export interface Cause { title: string; status: string; bad: boolean; evidence: string }

export function causes(score: Score | null | undefined, screening: Screening | null): Cause[] {
  const by = (id: CheckId) => screening?.checks.find((c) => c.id === id);
  const crawl = [by("robots_ai_bots"), by("indexable")];
  const crawlBad = crawl.some((c) => c?.status === "fail");
  const info = [by("text_basics"), by("numbers")];
  const infoBad = info.some((c) => c?.status === "fail");
  const out: Cause[] = [
    { title: "AI가 사이트를 읽을 수 있나", status: crawlBad ? "막힘" : crawl.every((c) => c?.status === "pass") ? "통과" : "확인 불가", bad: crawlBad, evidence: crawl.filter(Boolean).map((c) => c!.detail).join(" · ") || "서류 전형 기록 없음" },
    { title: "내 페이지에 핵심 정보가 글자로 있나", status: infoBad ? "부족" : info.every((c) => c?.status === "pass") ? "통과" : "확인 불가", bad: infoBad, evidence: info.filter(Boolean).map((c) => c!.detail).join(" · ") || "서류 전형 기록 없음" },
  ];
  if (score) {
    const cit = score.metrics.citation;
    const listed = by("listed_on_cited_sites");
    out.push({
      title: "다른 사이트가 우리를 언급하나",
      status: listed?.status === "pass" ? "있음" : listed?.status === "fail" ? "없음" : "확인 불가",
      bad: listed?.status === "fail",
      evidence: `인용이 있는 답변 ${cit.n}개 중 우리 도메인 인용 ${cit.k}개${listed ? ` · ${listed.detail}` : ""}`,
    });
    const acc = score.metrics.accuracy;
    out.push({
      title: "AI가 우리를 틀리게 말하나",
      status: acc.pending ? "미확인" : acc.n - acc.k > 0 ? `틀림 ${acc.n - acc.k}건` : "틀림 없음",
      bad: !acc.pending && acc.n - acc.k > 0,
      evidence: acc.pending ? "회사 소유를 확인하고 정답(가격·대상·기능)을 등록하면 판정합니다" : `판정 가능한 주장 ${acc.n}개 중 정확 ${acc.k}개`,
    });
  }
  return out;
}

export interface Task { title: string; when: "즉시 반영" | "이번 주 1회" | "다음 월요일"; evidence: string; todo: string[]; verify: string }

export function tasks(score: Score | null | undefined, screening: Screening | null): Task[] {
  const out: Task[] = [];
  const per = docsItemPoints(score?.accuracyUnverified ?? true);
  if (!screening) {
    out.push({ title: "서류 전형 먼저 받기", when: "즉시 반영", evidence: "서류 전형 기록 없음", todo: ["첫 화면에 도메인을 넣고 사이트 점검 6항목 받기 (AI 호출 없음)"], verify: `항목 하나 통과마다 +${per.toFixed(1)}점 (서류)` });
  }
  for (const c of screening?.checks ?? []) {
    if (c.status !== "fail" || c.id === "listed_on_cited_sites") continue;
    out.push({ title: CHECK_LABEL[c.id].fail, when: "즉시 반영", evidence: c.detail, todo: CHECK_LABEL[c.id].fix, verify: `고치고 다시 검사하면 +${per.toFixed(1)}점 (서류)` });
  }
  if (score && !score.metrics.accuracy.pending && score.metrics.accuracy.n > score.metrics.accuracy.k) {
    out.push({ title: "AI 오정보 바로잡기", when: "이번 주 1회", evidence: `틀린 주장 ${score.metrics.accuracy.n - score.metrics.accuracy.k}건`, todo: ["틀린 내용의 정답을 공식 페이지에 문장으로"], verify: "'정확도 다시 묻기'로 확인. 웹 검색이 새 페이지를 읽으면 바뀌고, 못 읽으면 그대로일 수 있음" });
  }
  const listed = screening?.checks.find((c) => c.id === "listed_on_cited_sites");
  if (listed?.status === "fail" || (score && score.metrics.discovery.k === 0)) {
    out.push({ title: "외부 언급 늘리기", when: "다음 월요일", evidence: listed?.detail ?? "이번 주 답변에서 아직 안 보임", todo: CHECK_LABEL.listed_on_cited_sites.fix, verify: "다음 측정에서 발견도·추천도·인용도 확인" });
  }
  return out;
}

/** 오늘 바로 올릴 수 있는 점수 = 실패한 서류 항목 수 × 1항목 점수 (6번은 외부 등재라 즉시 아님) */
export function immediateGain(score: Score | null | undefined, screening: Screening | null): number {
  const n = (screening?.checks ?? []).filter((c) => c.status === "fail" && c.id !== "listed_on_cited_sites").length;
  const scale = (score?.accuracyUnverified ?? true) ? 100 / 75 : 1;
  return Math.round(n * (10 / 6) * scale * 10) / 10;
}

export function pct(x: number): string {
  return `${Math.round(x * 100)}%`;
}
