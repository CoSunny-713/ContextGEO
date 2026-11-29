import { describe, expect, it } from "vitest";
import type { Report } from "../api";
import { ladderSteps } from "./ladder";

const base: Report = { domain: "x.kr", registered: true, screening: null, ladder: { brand: null, usecaseEnabled: false } };

describe("ladderSteps", () => {
  it("서류 점검 전이면 0칸에 집중, 용도 칸은 준비 중", () => {
    const { steps, focus } = ladderSteps(base);
    expect(focus).toBe(0);
    expect(steps[2]!.state).toBe("off");
    expect(steps[2]!.status).toContain("준비 중");
  });
  it("서류 통과, 브랜드 미측정이면 1칸", () => {
    const r: Report = { ...base, screening: { domain: "x.kr", passed: 6, checks: [{ id: "robots_ai_bots", status: "pass", detail: "" }] } };
    expect(ladderSteps(r).focus).toBe(1);
  });
  it("브랜드에서 우리 사이트 인용 0이면 1칸에 할 일", () => {
    const r: Report = { ...base, screening: { domain: "x.kr", passed: 6, checks: [] }, ladder: { usecaseEnabled: false, brand: { measuredAt: "", responses: 3, ownDomainCited: 0, claims: { correct: 2, total: 2 } } } };
    const { steps, focus } = ladderSteps(r);
    expect(steps[1]!.status).toBe("3개 답변 중 우리 사이트 인용 0개 · 사실 2개 중 정확 2개");
    expect(focus).toBe(1);
  });
});
