import { describe, expect, it } from "vitest";
import { BOTTLENECK, brandLine, changeLine, weekCounts } from "./diagnose";
import type { BrandDiagnosis } from "../api";

describe("diagnose", () => {
  it("지난주 대비 문장에는 주별 개수를 넣지 않고(숫자 기준 하나), 범위 안이면 '비슷해요'", () => {
    const last = { date: "", k: 4, n: 20 };
    expect(changeLine("same", last)).toBe("이번 주와 지난주는 비슷해요 (차이가 오차 범위 안).");
    expect(changeLine(undefined, last)).toContain("비슷해요");
    expect(changeLine("up", last)).toContain("늘었어요 (오차 범위를 넘음)");
    expect(changeLine("same", null)).toContain("첫 주");
    expect(changeLine("down", last)).not.toMatch(/\d+개/);
  });
  it("주별 개수는 근거 자료용 한 줄로만", () => {
    expect(weekCounts({ date: "", k: 5, n: 19 }, { date: "", k: 4, n: 20 })).toBe("이번 주 19개 중 5번 · 지난주 20개 중 4번");
    expect(weekCounts(null, null)).toBeNull();
  });
  it("검색·인용·경쟁 단계마다 할 일이 있다 (추천됨 제외)", () => {
    for (const st of ["no_search", "not_found", "found_not_cited", "mentioned_not_recommended"] as const) expect(BOTTLENECK[st]?.todo.length).toBeGreaterThan(0);
    expect(BOTTLENECK.recommended).toBeUndefined();
  });
  it("이름 진단 한 줄", () => {
    const b: BrandDiagnosis = { measuredAt: "", responses: 3, ownInResults: 0, ownCited: 0, traced: 3, answers: [], claims: { correct: 0, wrong: 0, total: 0, wrongQuotes: [] } };
    expect(brandLine(b)).toBe("이름으로 물어도 3번 모두 우리 사이트가 검색 결과에 없었어요.");
    expect(brandLine({ ...b, ownInResults: 2, ownCited: 1 })).toBe("이름으로 물은 3번 중 2번 우리 사이트가 결과에 있었고, 1번 답변에 인용됐어요.");
  });
});
