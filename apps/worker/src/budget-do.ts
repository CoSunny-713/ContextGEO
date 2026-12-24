import { DurableObject } from "cloudflare:workers";
import { BudgetLedger, capsFromEnv, emptyLedger, type BudgetPort, type CapsEnv, type LedgerState, type Pool, type ReserveResult } from "./budget";

/** 예산을 따로 세는 엔진. 엔진마다 충전·과금 계정이 달라 상한도 따로 */
export type BudgetEngine = "claude" | "openai";

export class BudgetCounter extends DurableObject<CapsEnv> {
  /** Claude 장부는 예전 키("ledger") 그대로 → 배포해도 이번 달 누적이 이어진다 */
  private key(engine: BudgetEngine) {
    return engine === "claude" ? "ledger" : `ledger:${engine}`;
  }
  private async ledger(engine: BudgetEngine): Promise<BudgetLedger> {
    const state = (await this.ctx.storage.get<LedgerState>(this.key(engine))) ?? emptyLedger(new Date());
    return new BudgetLedger(state, capsFromEnv(this.env, engine));
  }
  private async save(engine: BudgetEngine, l: BudgetLedger) {
    await this.ctx.storage.put(this.key(engine), l.state);
  }
  async reserve(amountMicro: number, pool: Pool = "shared", engine: BudgetEngine = "claude"): Promise<ReserveResult> {
    const l = await this.ledger(engine);
    const r = l.reserve(amountMicro, new Date(), crypto.randomUUID(), pool === "company" ? "company" : "shared");
    await this.save(engine, l);
    return r;
  }
  async settle(id: string, actualMicro: number, engine: BudgetEngine = "claude"): Promise<void> {
    const l = await this.ledger(engine);
    l.settle(id, actualMicro, new Date());
    await this.save(engine, l);
  }
  async release(id: string, engine: BudgetEngine = "claude"): Promise<void> {
    const l = await this.ledger(engine);
    l.release(id);
    await this.save(engine, l);
  }
  async status() {
    return { ...(await this.ledger("claude")).snapshot(new Date()), openai: (await this.ledger("openai")).snapshot(new Date()) };
  }
}

/** 전역 카운터는 이름 하나로 고정 → 인스턴스 1개. engine을 주면 그 엔진 장부로 센다 */
export function budgetStub(ns: DurableObjectNamespace<BudgetCounter>, engine: BudgetEngine = "claude"): BudgetPort & { status(): Promise<unknown> } {
  const stub = ns.get(ns.idFromName("global")) as unknown as {
    reserve(a: number, p: Pool, e: BudgetEngine): Promise<ReserveResult>;
    settle(id: string, a: number, e: BudgetEngine): Promise<void>;
    release(id: string, e: BudgetEngine): Promise<void>;
    status(): Promise<unknown>;
  };
  return {
    reserve: (a, pool = "shared") => stub.reserve(a, pool, engine),
    settle: (id, a) => stub.settle(id, a, engine),
    release: (id) => stub.release(id, engine),
    status: () => stub.status(),
  };
}
