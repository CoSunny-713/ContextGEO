import { describe, expect, it } from "vitest";
import { wilson } from "../src/wilson";

describe("wilson", () => {
  it("20번 중 8번 → 약 22~61% (측정 스펙 문서 값, ±1%p)", () => {
    const { low, high } = wilson(8, 20);
    expect(low).toBeCloseTo(0.22, 1);
    expect(Math.abs(low - 0.22)).toBeLessThan(0.01);
    expect(Math.abs(high - 0.61)).toBeLessThan(0.01);
  });
  it("5번 중 2번 → 약 12~77%", () => {
    const { low, high } = wilson(2, 5);
    expect(Math.abs(low - 0.12)).toBeLessThan(0.01);
    expect(Math.abs(high - 0.77)).toBeLessThan(0.01);
  });
  it("판정기준 v3 표: 40% 기준 40·60응답 범위", () => {
    const a = wilson(16, 40);
    expect(Math.abs(a.low - 0.26)).toBeLessThan(0.01);
    expect(Math.abs(a.high - 0.55)).toBeLessThan(0.01);
    const b = wilson(24, 60);
    expect(Math.abs(b.low - 0.29)).toBeLessThan(0.01);
    expect(Math.abs(b.high - 0.53)).toBeLessThan(0.01);
  });
  it("경계값", () => {
    expect(wilson(0, 0)).toEqual({ low: 0, high: 1 });
    expect(wilson(0, 20).low).toBe(0);
    expect(wilson(20, 20).high).toBe(1);
    expect(() => wilson(3, 2)).toThrow();
  });
});
