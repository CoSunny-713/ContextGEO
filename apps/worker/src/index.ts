import { createApp } from "./app";
import { budgetStub } from "./budget-do";
import { dailyCleanup } from "./cleanup";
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

const WEEKLY_CRON = "0 18 * * SUN";

export default {
  fetch: app.fetch,
  /**
   * cron 2개 (wrangler.jsonc triggers와 같은 문자열):
   * - WEEKLY_CRON 월 03시 KST = 일 18시 UTC: 카테고리마다 측정 Workflow 1개
   * - 그 밖(매일 04시 KST): 보관 기간 지난 행 정리
   */
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    if (event.cron !== WEEKLY_CRON) {
      ctx.waitUntil(dailyCleanup(env.DB));
      return;
    }
    const { results } = await env.DB.prepare("SELECT id FROM categories").all<{ id: number }>();
    ctx.waitUntil(Promise.all(results.map((r) => env.MEASURE_WORKFLOW.create({ params: { tier: "category", trigger: "weekly", categoryId: r.id } }))));
  },
} satisfies ExportedHandler<Env>;
