import { describe, expect, it } from "vitest";
import { EXTRA_ENGINES, extraEngineReserveMicro, isEngineId, isEngineWeek, MEASUREMENT_SPEC } from "../src";

describe("엔진 설정", () => {
  it("ChatGPT는 Claude와 같은 검색 상한·출력 상한을 쓴다 (같은 사양)", () => {
    expect(EXTRA_ENGINES.openai.maxToolCalls).toBe(MEASUREMENT_SPEC.webSearchMaxUses);
    expect(EXTRA_ENGINES.openai.maxOutputTokens).toBe(MEASUREMENT_SPEC.maxTokens);
    expect(EXTRA_ENGINES.openai.tiers).toEqual(["category"]);
  });
  it("예약액 = 검색 상한 × 단가 + 입력 50K + 출력 상한 (≈ $0.0335)", () => {
    expect(extraEngineReserveMicro(EXTRA_ENGINES.openai)).toBe(33_500);
  });
  it("격주: 이웃한 두 주 중 정확히 한 주만", () => {
    const mon = Date.UTC(2026, 11, 7, 18);
    const a = isEngineWeek({ everyWeeks: 2 }, mon);
    const b = isEngineWeek({ everyWeeks: 2 }, mon + 7 * 86400_000);
    expect(a).not.toBe(b);
    expect(isEngineWeek({ everyWeeks: 1 }, mon)).toBe(true);
  });
  it("엔진 이름 검사", () => {
    expect(isEngineId("openai")).toBe(true);
    expect(isEngineId("gemini")).toBe(false);
  });
});
