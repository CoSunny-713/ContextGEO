import type { Report } from "../api";

/**
 * "승진하려면" 3단계 (예상도 문구, 3단 사다리 기획 2-5). 통과 기준은 파일럿 뒤 정하므로 화면엔 "기준 만드는 중".
 * 칸마다 실측 상태만 보여준다. 0칸 기본기는 "오늘 올릴 수 있는 점수"에서 따로 다룬다.
 * "지금 여기" = 문제가 보이거나 아직 안 잰 가장 낮은 칸.
 */
export type StepState = "ok" | "todo" | "unmeasured" | "off";
export interface Step { no: number; title: string; how: string; status: string; state: StepState }

export function ladderSteps(r: Report): { steps: Step[]; focus: number | null } {
  const s = r.score;
  const brand = r.ladder?.brand ?? null;
  const steps: Step[] = [
    {
      no: 1, title: "AI가 이름을 안다", how: "회사 이름으로 묻는 질문 3개",
      status: brand ? `답변 ${brand.responses}개 중 우리 사이트를 인용한 답변 ${brand.ownDomainCited}개` : r.registered ? "소유 확인 후 정답을 등록하면 측정해요" : "등록하면 측정해요",
      state: !brand ? "unmeasured" : brand.ownDomainCited === 0 ? "todo" : "ok",
    },
    {
      no: 2, title: "무슨 서비스인지 안다", how: "가격·대상·기능을 맞게 말하는지",
      status: brand && brand.claims.total > 0 ? brand.claims.correct === brand.claims.total ? `사실 ${brand.claims.total}개 모두 맞게 말해요` : `AI가 틀리게 말한 것 ${brand.claims.total - brand.claims.correct}건 (사실 ${brand.claims.total}개 중)` : "정답을 등록하면 측정해요",
      state: !brand || brand.claims.total === 0 ? "unmeasured" : brand.claims.correct < brand.claims.total ? "todo" : "ok",
    },
    {
      no: 3, title: "추천할 때 이름을 꺼낸다", how: "업종 공통 질문 5개 × 4번",
      status: s ? `답변 ${s.metrics.discovery.n}개 중 ${s.metrics.discovery.k}번 등장 · 추천 ${s.metrics.recommendation.k}번` : "등록하면 매주 월요일에 측정해요",
      state: !s ? "unmeasured" : s.metrics.discovery.k === 0 ? "todo" : "ok",
    },
  ];
  const focus = steps.find((x) => x.state !== "ok");
  return { steps, focus: focus ? focus.no : null };
}
