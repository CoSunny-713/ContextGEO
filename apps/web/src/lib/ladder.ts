import type { Report } from "../api";

/**
 * 3단 사다리 (planning/0퍼센트리스크 문서 2-5, 파일럿 후 확정 예정).
 * 칸마다 실측 상태만 보여준다. 통과 기준을 새로 만들지 않고, "지금 집중할 칸"은 문제가 보이는 가장 낮은 칸.
 */
export type StepState = "ok" | "todo" | "unmeasured" | "off";
export interface Step { no: number; title: string; how: string; status: string; state: StepState }

export function ladderSteps(r: Report): { steps: Step[]; focus: number | null } {
  const s = r.score;
  const docs = r.screening;
  const brand = r.ladder?.brand ?? null;
  const steps: Step[] = [
    {
      no: 0, title: "AI가 사이트를 읽을 수 있다", how: "사이트 점검 6항목 · AI 호출 없음",
      status: docs ? `${docs.passed}/6 통과` : "아직 점검 안 함",
      state: !docs ? "unmeasured" : docs.checks.some((c) => c.status === "fail" && c.id !== "listed_on_cited_sites") ? "todo" : "ok",
    },
    {
      no: 1, title: "AI가 우리를 안다", how: "회사 이름으로 묻는 질문 3개",
      status: brand
        ? `${brand.responses}개 답변 중 우리 사이트 인용 ${brand.ownDomainCited}개${brand.claims.total > 0 ? ` · 사실 ${brand.claims.total}개 중 정확 ${brand.claims.correct}개` : ""}`
        : "소유 확인 후 정답을 등록하면 측정",
      state: !brand ? "unmeasured" : brand.ownDomainCited === 0 || brand.claims.correct < brand.claims.total ? "todo" : "ok",
    },
    {
      no: 2, title: "구체적인 용도로 물으면 나온다", how: "회사 소개에서 만든 용도 질문",
      status: r.ladder?.usecaseEnabled ? "측정 예정" : "준비 중 (파일럿 결과를 보고 켭니다)",
      state: "off",
    },
    {
      no: 3, title: "카테고리로 물으면 나온다", how: "카테고리 공통 질문 5개 × 4번",
      status: s ? `${s.metrics.discovery.n}번 중 ${s.metrics.discovery.k}번 등장 · 추천 ${s.metrics.recommendation.k}번` : "첫 측정 전",
      state: !s ? "unmeasured" : s.metrics.discovery.k === 0 ? "todo" : "ok",
    },
  ];
  const focus = steps.find((x) => x.state === "todo" || (x.state === "unmeasured" && x.no <= 1));
  return { steps, focus: focus ? focus.no : null };
}
