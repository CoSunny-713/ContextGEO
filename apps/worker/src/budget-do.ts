import { DurableObject } from "cloudflare:workers";
import { BudgetLedger, capsFromEnv, emptyLedger, type BudgetPort, type LedgerState, type Pool, type ReserveResult } from "./budget";

export class BudgetCounter extends DurableObject<{ DAILY_CAP_USD?: string; MONTHLY_CAP_USD?: string }> {
  private async ledger(): Promise<BudgetLedger> {
    const state = (await this.ctx.storage.get<LedgerState>("ledger")) ?? emptyLedger(new Date());
    return new BudgetLedger(state, capsFromEnv(this.env));
  }
  private async save(l: BudgetLedger) {
    await this.ctx.storage.put("ledger", l.state);
  }
  async reserve(amountMicro: number, pool: Pool = "shared"): Promise<ReserveResult> {
    const l = await this.ledger();
    const r = l.reserve(amountMicro, new Date(), crypto.randomUUID(), pool === "company" ? "company" : "shared");
    await this.save(l);
    return r;
  }
  async settle(id: string, actualMicro: number): Promise<void> {
    const l = await this.ledger();
    l.settle(id, actualMicro, new Date());
    await this.save(l);
  }
  async release(id: string): Promise<void> {
    const l = await this.ledger();
    l.release(id);
    await this.save(l);
  }
  async status() {
    return (await this.ledger()).snapshot(new Date());
  }
}

/** 전역 카운터는 이름 하나로 고정 → 인스턴스 1개 */
export function budgetStub(ns: DurableObjectNamespace<BudgetCounter>): BudgetPort & { status(): Promise<unknown> } {
  return ns.get(ns.idFromName("global")) as unknown as BudgetPort & { status(): Promise<unknown> };
}
