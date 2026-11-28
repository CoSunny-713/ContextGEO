/**
 * 전역 예산 카운터 (레드팀 필수 3번, 실행계획 P2-2).
 * 호출 전 예약(reserve) → 호출 후 정산(settle). 예약 합계까지 포함해 상한을 넘으면 거부한다.
 * Durable Object는 인스턴스 하나가 요청을 순서대로 처리하므로 동시 요청에서도 초과가 생기지 않는다.
 * 단위: micro-USD (정수).
 */
export interface LedgerState {
  day: string; // YYYY-MM-DD (UTC)
  month: string; // YYYY-MM
  daySpent: number;
  monthSpent: number;
  reservations: Record<string, { amount: number; at: number }>;
}

export interface Caps { dailyMicro: number; monthlyMicro: number }
export type ReserveResult = { ok: true; id: string } | { ok: false; reason: "daily_cap" | "monthly_cap" };

/** 10분 넘게 정산되지 않은 예약은 쓴 것으로 본다 (보수적). */
const STALE_MS = 10 * 60 * 1000;

export function emptyLedger(now: Date): LedgerState {
  const iso = now.toISOString();
  return { day: iso.slice(0, 10), month: iso.slice(0, 7), daySpent: 0, monthSpent: 0, reservations: {} };
}

export class BudgetLedger {
  constructor(public state: LedgerState, private caps: Caps) {}

  private roll(now: Date) {
    const iso = now.toISOString();
    if (iso.slice(0, 7) !== this.state.month) {
      this.state.month = iso.slice(0, 7);
      this.state.monthSpent = 0;
    }
    if (iso.slice(0, 10) !== this.state.day) {
      this.state.day = iso.slice(0, 10);
      this.state.daySpent = 0;
    }
    for (const [id, r] of Object.entries(this.state.reservations)) {
      if (now.getTime() - r.at > STALE_MS) {
        this.state.daySpent += r.amount;
        this.state.monthSpent += r.amount;
        delete this.state.reservations[id];
      }
    }
  }

  private reserved(): number {
    return Object.values(this.state.reservations).reduce((s, r) => s + r.amount, 0);
  }

  reserve(amount: number, now: Date, id: string): ReserveResult {
    if (!Number.isInteger(amount) || amount <= 0) throw new RangeError("amount");
    this.roll(now);
    const held = this.reserved();
    if (this.state.daySpent + held + amount > this.caps.dailyMicro) return { ok: false, reason: "daily_cap" };
    if (this.state.monthSpent + held + amount > this.caps.monthlyMicro) return { ok: false, reason: "monthly_cap" };
    this.state.reservations[id] = { amount, at: now.getTime() };
    return { ok: true, id };
  }

  /** 실제 비용으로 정산. 실제가 예약보다 커도 기록은 실제값 (다음 예약이 막힌다). */
  settle(id: string, actual: number, now: Date): void {
    this.roll(now);
    const r = this.state.reservations[id];
    if (!r) return; // 이미 stale 처리됨 → 예약액이 이미 반영됨
    delete this.state.reservations[id];
    const spent = Math.max(0, Math.round(actual));
    this.state.daySpent += spent;
    this.state.monthSpent += spent;
  }

  /** 호출이 실패해 비용이 발생하지 않았을 때 */
  release(id: string): void {
    delete this.state.reservations[id];
  }

  snapshot(now: Date) {
    this.roll(now);
    return { ...this.state, reservedMicro: this.reserved(), caps: this.caps };
  }
}

export function capsFromEnv(env: { DAILY_CAP_USD?: string; MONTHLY_CAP_USD?: string }): Caps {
  const d = Number(env.DAILY_CAP_USD ?? "1");
  const m = Number(env.MONTHLY_CAP_USD ?? "9");
  if (!(d > 0) || !(m > 0)) throw new Error("invalid budget caps");
  return { dailyMicro: Math.round(d * 1e6), monthlyMicro: Math.round(m * 1e6) };
}

/** 엔진이 쓰는 포트. DO가 아니어도(테스트) 같은 인터페이스. */
export interface BudgetPort {
  reserve(amountMicro: number): Promise<ReserveResult>;
  settle(id: string, actualMicro: number): Promise<void>;
  release(id: string): Promise<void>;
}
