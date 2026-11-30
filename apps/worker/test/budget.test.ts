import { describe, expect, it } from "vitest";
import { BudgetLedger, capsFromEnv, emptyLedger } from "../src/budget";

const caps = { dailyMicro: 50_000, monthlyMicro: 1_000_000 }; // 일 $0.05

describe("BudgetLedger (P2-2 수용 테스트)", () => {
  it("상한 $0.05에서 정확히 그 지점에서 거부", () => {
    const now = new Date("2026-12-01T00:00:00Z");
    const l = new BudgetLedger(emptyLedger(now), caps);
    let ok = 0;
    for (let i = 0; i < 20; i++) {
      const r = l.reserve(11_000, now, `r${i}`);
      if (!r.ok) {
        expect(r.reason).toBe("daily_cap");
        break;
      }
      l.settle(r.id, 11_000, now);
      ok++;
    }
    expect(ok).toBe(4); // 4 × 0.011 = 0.044, 5번째면 0.055 > 0.05
    expect(l.state.daySpent).toBeLessThanOrEqual(caps.dailyMicro);
  });

  it("동시 예약 50개에서도 초과 0 (정산 전 예약분 포함)", async () => {
    const now = new Date("2026-12-01T00:00:00Z");
    const l = new BudgetLedger(emptyLedger(now), caps);
    const results = await Promise.all(Array.from({ length: 50 }, (_, i) => Promise.resolve().then(() => l.reserve(16_000, now, `c${i}`))));
    const granted = results.filter((r) => r.ok).length;
    expect(granted).toBe(3); // 3 × 0.016 = 0.048
    expect(granted * 16_000).toBeLessThanOrEqual(caps.dailyMicro);
  });

  it("실제 비용이 예약보다 크면 실제값으로 기록되어 다음 예약이 막힘", () => {
    const now = new Date("2026-12-01T00:00:00Z");
    const l = new BudgetLedger(emptyLedger(now), caps);
    const r = l.reserve(10_000, now, "a");
    if (!r.ok) throw new Error();
    l.settle("a", 45_000, now);
    expect(l.reserve(10_000, now, "b").ok).toBe(false);
  });

  it("release는 비용 없이 예약만 해제", () => {
    const now = new Date("2026-12-01T00:00:00Z");
    const l = new BudgetLedger(emptyLedger(now), caps);
    l.reserve(40_000, now, "a");
    expect(l.reserve(20_000, now, "b").ok).toBe(false);
    l.release("a");
    expect(l.reserve(20_000, now, "b").ok).toBe(true);
  });

  it("날짜가 바뀌면 일 한도 초기화, 월 누적은 유지", () => {
    const d1 = new Date("2026-12-01T23:59:00Z");
    const l = new BudgetLedger(emptyLedger(d1), caps);
    const r = l.reserve(50_000, d1, "a");
    if (r.ok) l.settle("a", 50_000, d1);
    expect(l.reserve(1, d1, "x").ok).toBe(false);
    const d2 = new Date("2026-12-02T00:01:00Z");
    expect(l.reserve(1_000, d2, "b").ok).toBe(true);
    expect(l.state.monthSpent).toBe(50_000);
  });

  it("월 한도", () => {
    const now = new Date("2026-12-01T00:00:00Z");
    const l = new BudgetLedger({ ...emptyLedger(now), monthSpent: 995_000 }, caps);
    expect(l.reserve(10_000, now, "a")).toEqual({ ok: false, reason: "monthly_cap" });
  });

  it("10분 넘게 정산 안 된 예약은 쓴 것으로 처리 (보수적)", () => {
    const t0 = new Date("2026-12-01T00:00:00Z");
    const l = new BudgetLedger(emptyLedger(t0), caps);
    l.reserve(30_000, t0, "lost");
    const t1 = new Date(t0.getTime() + 11 * 60 * 1000);
    l.snapshot(t1);
    expect(l.state.daySpent).toBe(30_000);
    expect(l.state.reservations).toEqual({});
  });

  it("환경 변수 상한 파싱", () => {
    expect(capsFromEnv({})).toEqual({ dailyMicro: 1_000_000, monthlyMicro: 9_000_000 });
    expect(() => capsFromEnv({ DAILY_CAP_USD: "-1" })).toThrow();
  });
});
