import { EXTRA_ENGINES, isEngineWeek, MEASUREMENT_SPEC } from "@geo/core";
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
    // 이 사양으로 끝난 측정이 있는 카테고리는 일주일에 나눠서, 처음인 카테고리는 즉시 한 번에 (첫 진단은 바로 보여야 함)
    const { results } = await env.DB.prepare(
      `SELECT c.id, EXISTS (SELECT 1 FROM measurement_runs m WHERE m.category_id = c.id AND m.tier = 'category' AND m.status = 'done' AND m.engine = 'claude' AND m.spec_version = ?) AS measured
       FROM categories c`,
    ).bind(MEASUREMENT_SPEC.version).all<{ id: number; measured: number }>();
    const runs = results.map((r) => env.MEASURE_WORKFLOW.create({ params: { tier: "category", trigger: "weekly", categoryId: r.id, spread: r.measured === 1 } }));
    // ChatGPT API: 키가 있고 이번 주가 그 엔진 주일 때만 (격주). 같은 질문, 같은 날 나눔 규칙. 예산은 따로
    if (env.GEO_OPENAI_KEY && isEngineWeek(EXTRA_ENGINES.openai, event.scheduledTime)) {
      for (const r of results) runs.push(env.MEASURE_WORKFLOW.create({ params: { tier: "category", trigger: "weekly", categoryId: r.id, spread: r.measured === 1, engine: "openai" } }));
    }
    ctx.waitUntil(Promise.all(runs));
  },
} satisfies ExportedHandler<Env>;
