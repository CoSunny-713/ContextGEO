import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { EngineRate } from "../api";
import { EngineCompare } from "./EngineCompare";

afterEach(cleanup);

const rate = (engine: EngineRate["engine"], k: number): EngineRate => ({
  engine, label: engine === "claude" ? "Claude API" : "ChatGPT API", model: engine === "claude" ? "claude-haiku-5-5" : "gpt-6-luna",
  measuredAt: "2026-12-08 10:00:00", mentioned: { k, n: 20, low: 0, high: 0.2 }, recommended: { k, n: 20, low: 0, high: 0.2 }, cited: 0, inResults: 0, traced: 20,
});

describe("엔진별 등장 비교", () => {
  it("엔진이 하나뿐이면 아무것도 안 그린다", () => {
    const { container } = render(<EngineCompare engines={[rate("claude", 0)]} who="doppia" />);
    expect(container.textContent).toBe("");
  });
  it("Claude 0, ChatGPT엔 나옴 → 엔진마다 다르다고 말하고, 빈도·답변 수만 (순위 없음)", () => {
    render(<EngineCompare engines={[rate("claude", 0), rate("openai", 5)]} who="doppia" />);
    expect(screen.getByText(/Claude 답변에는 안 나왔는데 ChatGPT에는 나왔어요/)).toBeTruthy();
    expect(screen.getByText("20개 중 5개")).toBeTruthy();
    expect(screen.getByText(/직급 점수는 Claude 답변으로만/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\d+위/);
  });
});
