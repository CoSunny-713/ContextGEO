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
  /** 회사별 질문(이름 진단 등)에 쓴 몫. 옛 기록엔 없을 수 있다 */
  dayCompanySpent?: number;
  monthCompanySpent?: number;
  reservations: Record<string, { amount: number; at: number; pool?: Pool }>;
}

/**
 * shared: 업종 질문 (모든 회사가 같이 쓰는 주간 측정)
 * company: 회사 하나를 위한 질문 (이름 진단·정확도). 소유 확인만 하면 누구나 시작할 수 있으므로
 * 상한의 일부만 쓰게 해서, 도메인 여러 개로 이름 진단을 돌려도 업종 측정 몫은 남게 한다 (리뷰 H3, 11-30).
 */
export type Pool = "shared" | "company";
/**
 * 회사별 질문이 쓸 수 있는 몫 (일·월 상한 대비). 50%는 가정값 [추론]:
 * 업종 1개의 주간 측정은 하루 질문 3개 + 판정 3개 정도라 나머지 50%로 업종 3~4개를 돌릴 수 있고,
 * 이름 진단(질문 3개)은 하루 몇 건까지 바로 돈다. 실측 단가가 나오면 다시 정한다.
 */
export const COMPANY_POOL_SHARE = 0.5;

export interface Caps { dailyMicro: number; monthlyMicro: number }
export type ReserveResult = { ok: true; id: string } | { ok: false; reason: "daily_cap" | "monthly_cap" | "company_daily_cap" | "company_monthly_cap" };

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
      this.state.monthCompanySpent = 0;
    }
    if (iso.slice(0, 10) !== this.state.day) {
      this.state.day = iso.slice(0, 10);
      this.state.daySpent = 0;
      this.state.dayCompanySpent = 0;
    }
    for (const [id, r] of Object.entries(this.state.reservations)) {
      if (now.getTime() - r.at > STALE_MS) {
        this.add(r.amount, r.pool);
        delete this.state.reservations[id];
      }
    }
  }

  private add(amount: number, pool: Pool | undefined) {
    this.state.daySpent += amount;
    this.state.monthSpent += amount;
    if (pool === "company") {
      this.state.dayCompanySpent = (this.state.dayCompanySpent ?? 0) + amount;
      this.state.monthCompanySpent = (this.state.monthCompanySpent ?? 0) + amount;
    }
  }

  private reserved(pool?: Pool): number {
    return Object.values(this.state.reservations).filter((r) => pool === undefined || r.pool === pool).reduce((s, r) => s + r.amount, 0);
  }

  reserve(amount: number, now: Date, id: string, pool: Pool = "shared"): ReserveResult {
    if (!Number.isInteger(amount) || amount <= 0) throw new RangeError("amount");
    this.roll(now);
    const held = this.reserved();
    if (this.state.daySpent + held + amount > this.caps.dailyMicro) return { ok: false, reason: "daily_cap" };
    if (this.state.monthSpent + held + amount > this.caps.monthlyMicro) return { ok: false, reason: "monthly_cap" };
    if (pool === "company") {
      const heldC = this.reserved("company");
      if ((this.state.dayCompanySpent ?? 0) + heldC + amount > this.caps.dailyMicro * COMPANY_POOL_SHARE) return { ok: false, reason: "company_daily_cap" };
      if ((this.state.monthCompanySpent ?? 0) + heldC + amount > this.caps.monthlyMicro * COMPANY_POOL_SHARE) return { ok: false, reason: "company_monthly_cap" };
    }
    this.state.reservations[id] = { amount, at: now.getTime(), pool };
    return { ok: true, id };
  }

  /** 실제 비용으로 정산. 실제가 예약보다 커도 기록은 실제값 (다음 예약이 막힌다). */
  settle(id: string, actual: number, now: Date): void {
    this.roll(now);
    const r = this.state.reservations[id];
    if (!r) return; // 이미 stale 처리됨 → 예약액이 이미 반영됨
    delete this.state.reservations[id];
    this.add(Math.max(0, Math.round(actual)), r.pool);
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

export interface CapsEnv { DAILY_CAP_USD?: string; MONTHLY_CAP_USD?: string; OPENAI_DAILY_CAP_USD?: string; OPENAI_MONTHLY_CAP_USD?: string }

/**
 * 엔진별 예산 상한. Claude는 하루 $1·월 $9 (기존). ChatGPT는 하루 $0.5·월 $2 [제안]:
 * 충전 크레딧 $5에서 격주 업종 1개(20답변 ≈ 최악 $0.7)를 몇 달 돌릴 수 있는 크기.
 */
export function capsFromEnv(env: CapsEnv, engine: "claude" | "openai" = "claude"): Caps {
  const d = Number(engine === "openai" ? env.OPENAI_DAILY_CAP_USD ?? "0.5" : env.DAILY_CAP_USD ?? "1");
  const m = Number(engine === "openai" ? env.OPENAI_MONTHLY_CAP_USD ?? "2" : env.MONTHLY_CAP_USD ?? "9");
  if (!(d > 0) || !(m > 0)) throw new Error("invalid budget caps");
  return { dailyMicro: Math.round(d * 1e6), monthlyMicro: Math.round(m * 1e6) };
}

/** 엔진이 쓰는 포트. DO가 아니어도(테스트) 같은 인터페이스. */
export interface BudgetPort {
  reserve(amountMicro: number, pool?: Pool): Promise<ReserveResult>;
  settle(id: string, actualMicro: number): Promise<void>;
  release(id: string): Promise<void>;
}
