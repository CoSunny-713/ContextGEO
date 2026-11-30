import { describe, expect, it } from "vitest";
import { docsItemPoints, isScored } from "./advice";

describe("advice", () => {
  it("기본기 1항목 점수 = 13/4 = 3.25 → 3.3 (s3: 점수 항목 4개)", () => {
    expect(docsItemPoints()).toBe(3.3);
  });
  it("수치·외부 출처는 참고 항목 (점수 밖)", () => {
    expect(isScored("numbers")).toBe(false);
    expect(isScored("sources")).toBe(false);
    expect(isScored("text_basics")).toBe(true);
  });
});
