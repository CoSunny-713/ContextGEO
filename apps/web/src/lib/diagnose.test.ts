import { describe, expect, it } from "vitest";
import { BOTTLENECK, brandLine, changeLine, weekLine } from "./diagnose";
import type { BrandDiagnosis } from "../api";

describe("diagnose", () => {
  it("0번이면 '최대 N%'로 위쪽만 말한다", () => {
    expect(weekLine({ date: "", k: 0, n: 20, low: 0, high: 0.161 })).toBe("답변 20개에 한 번도 안 나왔어요. 실제로는 많아야 16% 정도로 봐요.");
    expect(weekLine({ date: "", k: 3, n: 20 })).toBe("답변 20개 중 3번 나왔어요");
  });
  it("지난주 대비: 오차 범위 안이면 '비슷해요'", () => {
    const last = { date: "", k: 4, n: 20 };
    expect(changeLine("same", last)).toBe("지난주는 20개 중 4번. 지난주와 비슷해요 (오차 범위 안).");
    expect(changeLine(undefined, last)).toContain("비슷해요");
    expect(changeLine("up", last)).toContain("오차 범위를 넘어 늘었어요");
    expect(changeLine("same", null)).toContain("첫 주");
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
