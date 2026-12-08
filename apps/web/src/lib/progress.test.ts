import { describe, expect, it } from "vitest";
import type { GapEntry, Report } from "../api";
import { gapKey, gapProgress, gapSummary, nextStatus, pctRange, statusOf } from "./progress";

const entry = (url: string, status: GapEntry["status"]): GapEntry => ({ url, title: null, host: new URL(url).hostname, retrieved: 3, cited: 1, prompts: 2, kind: "comparison", owner: null, status, brands: status === "gap" ? ["A"] : [], reason: null, howTo: "" });
const base: Report = { domain: "x.kr", registered: true, screening: null };

describe("처방 진행", () => {
  it("기록이 없으면 할 일, 누를 때마다 할 일 → 하는 중 → 했어요 → 할 일", () => {
    expect(statusOf(base, "price").status).toBe("todo");
    expect(nextStatus("todo")).toBe("doing");
    expect(nextStatus("doing")).toBe("done");
    expect(nextStatus("done")).toBe("todo");
  });
  it("출처 갭: 페이지에 우리 이름이 있으면 누르지 않아도 확인됨, 아니면 저장된 상태", () => {
    const r: Report = { ...base, prescriptionStatus: [{ key: gapKey("https://a.com/x"), status: "done", updatedAt: "2026-12-01" }] };
    expect(gapProgress(r, entry("https://a.com/x", "gap"))).toBe("done");
    expect(gapProgress(r, entry("https://b.com/x", "in"))).toBe("verified");
    expect(gapProgress(r, entry("https://c.com/x", "gap"))).toBe("todo");
  });
});

describe("gapSummary", () => {
  it("검사 기록이 없으면 null (다음 측정부터)", () => {
    expect(gapSummary(base)).toBeNull();
    expect(gapSummary({ ...base, sourceGap: { runId: 1, answers: 20, competitors: [], entries: [], own: [], checked: 0, checkedAt: null } })).toBeNull();
  });
  it("갭·이미 들어간 곳·못 읽은 곳을 나눈다", () => {
    const s = gapSummary({ ...base, sourceGap: { runId: 1, answers: 20, competitors: ["A"], entries: [entry("https://a.com/x", "gap"), entry("https://b.com/x", "in"), entry("https://c.com/x", "unread"), entry("https://d.com/x", "none")], own: [], checked: 4, checkedAt: "2026-12-01" } })!;
    expect(s.gaps).toHaveLength(1);
    expect(s.inside).toHaveLength(1);
    expect(s.unread).toBe(1);
    expect(s.line).toContain("4개 중 1개");
  });
});

it("pctRange", () => {
  expect(pctRange(0.024, 0.413)).toBe("2~41%");
});
