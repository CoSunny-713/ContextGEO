import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import { NonRetryableError } from "cloudflare:workflows";
import { DEFAULT_TIER_PLAN } from "@geo/core";
import { budgetStub } from "./budget-do";
import { runTier, type RunRequest, type StepLike } from "./engine";
import type { Env } from "./env";
import { AnthropicLlm, OpenAiAsker } from "./llm";
import { unconfiguredMail } from "./mail";
import { notifyWeeklyResults } from "./notify";

/** 측정 Workflow: API 호출 1개 = step 1개 (무료 플랜 스텝당 CPU 10ms, 인스턴스당 1,024스텝). */
export class MeasureWorkflow extends WorkflowEntrypoint<Env, RunRequest> {
  async run(event: WorkflowEvent<RunRequest>, step: WorkflowStep) {
    if (!this.env.GEO_CLAUDE_KEY) throw new NonRetryableError("GEO_CLAUDE_KEY secret is not set");
    const adapter: StepLike = {
      do: <T>(name: string, fn: () => Promise<T>) =>
        step.do(name, { retries: { limit: 2, delay: "10 seconds", backoff: "exponential" }, timeout: "2 minutes" }, fn as never) as Promise<T>,
      // 주간 측정을 일주일에 나눌 때 하루씩 쉰다 (쉬는 동안은 CPU·요금 없음)
      sleep: (name: string, ms: number) => step.sleep(name, ms),
    };
    const outcome = await runTier(
      {
        db: this.env.DB,
        llm: new AnthropicLlm(this.env.GEO_CLAUDE_KEY),
        budget: budgetStub(this.env.BUDGET),
        plan: DEFAULT_TIER_PLAN,
        fetcher: (input, init) => fetch(input, init),
        // ChatGPT: 키가 있을 때만. 질문은 ChatGPT, 판정은 같은 규칙을 위해 Claude. 예산은 따로
        ...(this.env.GEO_OPENAI_KEY ? { extra: { openai: { asker: new OpenAiAsker(this.env.GEO_OPENAI_KEY), budget: budgetStub(this.env.BUDGET, "openai") } } } : {}),
      },
      adapter,
      event.payload,
    );
    // 주간 업종 측정이 끝났으면 결과 메일 (발송 서비스 설정 전엔 조용히 실패, 측정 결과엔 영향 없음)
    if (event.payload.tier === "category" && event.payload.trigger === "weekly" && event.payload.categoryId !== null && (event.payload.engine ?? "claude") === "claude") {
      const categoryId = event.payload.categoryId;
      await step.do("notify-weekly", async () => notifyWeeklyResults(this.env.DB, unconfiguredMail, categoryId, this.env.PUBLIC_ORIGIN));
    }
    return outcome;
  }
}
