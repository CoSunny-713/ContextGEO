import { describe, expect, it } from "vitest";
import type { Report, Score } from "../api";
import { copula, josa, shareText, viewOf } from "./view";

const m = (k: number, n: number) => ({ key: "", k, n, rate: n ? k / n : 0, interval: { low: 0, high: 1 }, points: 0, maxPoints: 1, pending: false });
const score = (k: number, total: number, rank: string): Score => ({
  total, range: { low: total, high: total }, rank, rankName: "", title: "", badge: null, pointsToPromotion: null, sampleSize: 20,
  accuracyUnverified: true, specVersion: "v3.0", scoringVersion: "s1", computedAt: "2026-11-28",
  metrics: { docs: m(4, 6), discovery: m(k, 20), recommendation: m(0, 20), accuracy: { ...m(0, 0), pending: true }, citation: m(0, 20) },
});
const rep = (k: number, total: number, rank: string, extra: Partial<Report> = {}): Report => ({ domain: "s.kr", registered: true, name: "샘플노트", score: score(k, total, rank), screening: null, ...extra });

describe("view", () => {
  it("조사·서술어", () => {
    expect(josa("다글로", "을/를")).toBe("다글로를");
    expect(josa("뤼튼", "은/는")).toBe("뤼튼은");
    expect(josa("caret.so", "은/는")).toBe("caret.so은(는)");
    expect(copula("인턴")).toBe("인턴이에요");
    expect(copula("대리")).toBe("대리예요");
  });
  it("0번 나온 회사: '샘플노트는 인턴이에요' + 아직 모르는 회사", () => {
    const r0 = rep(0, 8.9, "intern");
    r0.score!.metrics.discovery.interval = { low: 0, high: 0.161 };
    const v = viewOf(r0, "샘플노트")!;
    expect(v.title).toBe("샘플노트는\n인턴이에요");
    expect(v.line).toBe("최근 Claude 답변 20개에 한 번도 안 나왔어요. 실제로 나오는 비율은 많아야 16% 정도예요.");
    expect(v.next).toEqual({ name: "사원", points: 11.1 });
  });
  it("카드 화면: 인턴은 출발로 말하고 점수·'안 나왔어요'를 쓰지 않는다", () => {
    const v = viewOf(rep(0, 8.9, "intern"), "샘플노트")!;
    expect(v.cardTitle).toBe("샘플노트\n이제 막 입사했어요");
    expect(v.cardLine).toBe("AI가 아직 이름을 모르는 단계예요. 여기가 출발선이에요.");
    expect(shareText(v, "https://x")).not.toMatch(/\d점|안 나왔/);
    const up = viewOf(rep(5, 21, "staff"), "샘플노트")!;
    expect(up.cardTitle).toBe(up.title);
    expect(up.cardLine).toBe("AI 답변 20개 중 5번 이름이 나왔어요.");
  });
  it("재방문: 한 칸 오름 + 지난주 대비 점수", () => {
    const v = viewOf(rep(5, 21, "staff", { weekAgo: { date: "2026-11-21", total: 16, rank: "intern", discovery: { k: 3, n: 20 }, docs: 6 } }), "샘플노트")!;
    expect(v.returnTitle).toBe("이번 주는\n사원이에요");
    expect(v.delta).toBe("인턴에서 한 칸 올랐어요. 지난주보다 +5.0점.");
  });
  it("두 칸 이상 오르면 칸 수를 그대로", () => {
    const v = viewOf(rep(12, 42.9, "assistant_manager", { weekAgo: { date: "2026-11-21", total: 15.8, rank: "intern", discovery: { k: 4, n: 20 }, docs: 4 } }), "샘플노트")!;
    expect(v.delta).toBe("인턴에서 두 칸 올랐어요. 지난주보다 +27.1점.");
  });
  it("점수 차이가 오차 범위 안이면 '+N점' 대신 '비슷해요'", () => {
    const v = viewOf(rep(5, 21, "staff", { scoreChange: "same", weekAgo: { date: "2026-11-21", total: 18, rank: "staff", discovery: { k: 4, n: 20 }, docs: 3 } }), "샘플노트")!;
    expect(v.delta).toBe("지난주와 비슷해요 (오차 범위 안).");
  });
  it("기록 없으면 지난주 대비 없음", () => {
    expect(viewOf(rep(5, 21, "staff"), "샘플노트")!.delta).toBeNull();
  });
  it("등록 전 도메인: 기본기 임시 직급, 도메인은 조사 대신 문장 구조", () => {
    const r: Report = { domain: "newco.kr", registered: false, screening: null, provisional: { total: 8.9, rank: "intern", rankName: "인턴", docsPassed: 4 }, aiSearch: { checked: 20, mentioned: 0 } };
    const v = viewOf(r, "newco.kr")!;
    expect(v.title).toBe("newco.kr\n지금은 인턴이에요");
    expect(v.line).toContain("최근 Claude 답변 20개에서 이 도메인은 한 번도 안 보였어요");
  });
});
