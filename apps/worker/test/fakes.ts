import { BudgetLedger, emptyLedger, type BudgetPort, type Pool } from "../src/budget";
import type { AskResult, LlmClient, Usage } from "../src/llm";

export const USAGE: Usage = { input_tokens: 9000, output_tokens: 800, server_tool_use: { web_search_requests: 1 } };

export class LedgerBudget implements BudgetPort {
  ledger: BudgetLedger;
  n = 0;
  constructor(dailyUsd = 1, monthlyUsd = 9) {
    this.ledger = new BudgetLedger(emptyLedger(new Date()), { dailyMicro: dailyUsd * 1e6, monthlyMicro: monthlyUsd * 1e6 });
  }
  pools: Pool[] = [];
  async reserve(a: number, pool: Pool = "shared") {
    this.pools.push(pool);
    return this.ledger.reserve(a, new Date(), `r${this.n++}`, pool);
  }
  async settle(id: string, actual: number) {
    this.ledger.settle(id, actual, new Date());
  }
  async release(id: string) {
    this.ledger.release(id);
  }
}

/** 가짜 LLM: 질문별로 정해진 답을 돌려준다. 실제 API 호출 없음. */
export class FakeLlm implements LlmClient {
  asks: string[] = [];
  judges = 0;
  failNextAsk = 0;
  constructor(
    private answer: (prompt: string, n: number) => Omit<AskResult, "usage" | "model" | "stopReason" | "search"> & Partial<Pick<AskResult, "search" | "stopReason">>,
    private judgeOut: (user: string) => unknown = (u) => ({ recommended: [...u.matchAll(/\d\. ([^\n]+)/g)].map((m) => m[1]) }),
  ) {}
  async ask(prompt: string): Promise<AskResult> {
    if (this.failNextAsk > 0) {
      this.failNextAsk--;
      throw new Error("transient");
    }
    this.asks.push(prompt);
    const a = this.answer(prompt, this.asks.length);
    return {
      search: { searched: true, queries: [prompt], results: a.citations.map((c) => ({ url: c.url, title: c.title })), error: null },
      stopReason: "end_turn",
      ...a,
      usage: USAGE,
      model: "claude-haiku-5-5",
    };
  }
  async judge(_system: string, user: string) {
    this.judges++;
    return { json: this.judgeOut(user), usage: { input_tokens: 2000, output_tokens: 100 }, model: "claude-haiku-5-5" };
  }
}

/** Workflows step 대역: 같은 이름 step은 결과를 재사용(재시작 시 캐시와 같은 의미), 실패는 limit번 재시도 */
export function fakeStep(retries = 2) {
  const cache = new Map<string, unknown>();
  const names: string[] = [];
  return {
    names,
    cache,
    async do<T>(name: string, fn: () => Promise<T>): Promise<T> {
      if (cache.has(name)) return cache.get(name) as T;
      names.push(name);
      let lastErr: unknown;
      for (let i = 0; i <= retries; i++) {
        try {
          const v = await fn();
          cache.set(name, v);
          return v;
        } catch (e) {
          lastErr = e;
        }
      }
      throw lastErr;
    },
  };
}
