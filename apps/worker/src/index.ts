import { createApp } from "./app";
import { budgetStub } from "./budget-do";
import type { Env } from "./env";
import { unconfiguredMail } from "./mail";

export { BudgetCounter } from "./budget-do";
export { MeasureWorkflow } from "./workflow";

const app = createApp({
  mail: unconfiguredMail,
  fetcher: (input, init) => fetch(input, init),
  startMeasurement: async (env, req) => (await env.MEASURE_WORKFLOW.create({ params: req })).id,
  budgetStatus: (env) => budgetStub(env.BUDGET).status(),
});

export default {
  fetch: app.fetch,
  /** 주간 cron (월 03시 KST = 일 18시 UTC): 카테고리마다 측정 Workflow 1개 */
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    const { results } = await env.DB.prepare("SELECT id FROM categories").all<{ id: number }>();
    ctx.waitUntil(Promise.all(results.map((r) => env.MEASURE_WORKFLOW.create({ params: { tier: "category", trigger: "weekly", categoryId: r.id } }))));
  },
} satisfies ExportedHandler<Env>;
