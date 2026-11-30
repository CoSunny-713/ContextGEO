import { describe, expect, it } from "vitest";
import type { Report } from "../api";
import { ladderSteps } from "./ladder";

const base: Report = { domain: "x.kr", registered: true, screening: null, ladder: { brand: null, usecaseEnabled: false } };

describe("ladderSteps", () => {
  it("브랜드 질문 전이면 1칸이 지금 여기", () => {
    const { steps, focus } = ladderSteps(base);
    expect(steps.map((s) => s.title)).toEqual(["AI가 이름을 안다", "무슨 서비스인지 안다", "추천할 때 이름을 꺼낸다"]);
    expect(focus).toBe(1);
  });
  it("이름은 알고 사실이 하나 틀리면 2칸", () => {
    const r: Report = { ...base, ladder: { usecaseEnabled: false, brand: { measuredAt: "", responses: 3, ownDomainCited: 2, claims: { correct: 2, total: 3 } } } };
    const { steps, focus } = ladderSteps(r);
    expect(steps[1]!.status).toBe("AI가 틀리게 말한 것 1건 (사실 3개 중)");
    expect(focus).toBe(2);
  });
  it("등록 전 도메인은 '등록하면 측정해요'", () => {
    expect(ladderSteps({ ...base, registered: false }).steps[0]!.status).toBe("등록하면 측정해요");
  });
});
