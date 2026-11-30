import { describe, expect, it } from "vitest";
import { OPENINGS, pickOpening } from "./openings";

describe("pickOpening", () => {
  it("?c=로 업종 지정", () => {
    expect(pickOpening("?c=tax-accounting").question).toContain("세무");
  });
  it("모르는 값·없으면 무작위 (범위 안)", () => {
    expect(pickOpening("?c=nope", () => 0).slug).toBe(OPENINGS[0]!.slug);
    expect(pickOpening("", () => 0.99).slug).toBe(OPENINGS.at(-1)!.slug);
  });
  it("업종마다 지어낸 이름 3개", () => {
    for (const o of OPENINGS) expect(new Set(o.names).size).toBe(3);
  });
});
