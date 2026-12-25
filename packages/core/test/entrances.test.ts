import { describe, expect, it } from "vitest";
import { ENTRANCES, isStale } from "../src/entrances";

describe("입구 지도", () => {
  it("모든 길에 https 출처와 확인 날짜가 있다", () => {
    for (const a of ENTRANCES) for (const r of a.routes) {
      expect(r.sources.length, r.id).toBeGreaterThan(0);
      for (const s of r.sources) expect(s.url).toMatch(/^https:\/\//);
      expect(r.checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
  it("공식 출처가 없는 길은 '누구나 가능'이라고 하지 않는다", () => {
    for (const a of ENTRANCES) for (const r of a.routes) if (r.status === "open") expect(r.sources.some((s) => s.kind === "official"), r.id).toBe(true);
  });
  it("id가 겹치지 않는다", () => {
    const ids = ENTRANCES.flatMap((a) => a.routes.map((r) => r.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("30일이 지나면 오래된 정보다", () => {
    expect(isStale("2026-12-25", Date.parse("2027-01-20T00:00:00Z"))).toBe(false);
    expect(isStale("2026-12-25", Date.parse("2027-01-26T00:00:00Z"))).toBe(true);
  });
});
