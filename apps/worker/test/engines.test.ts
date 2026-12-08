import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_TIER_PLAN, EXTRA_ENGINES, extraEngineReserveMicro } from "@geo/core";
import { capsFromEnv } from "../src/budget";
import { runTier } from "../src/engine";
import { extractOpenAi, OpenAiAsker, openAiCostMicro, type OpenAiBody } from "../src/llm";
import { engineComparison, identityOf, type CompanyRow } from "../src/scoring";
import { createFakeD1 } from "./fake-d1";
import { fakeStep, FakeLlm, LedgerBudget } from "./fakes";
import { seedCategory } from "./seed";

/** Responses API 응답 모양 (developers.openai.com web search 가이드의 web_search_call / message·url_citation) */
const BODY: OpenAiBody = {
  model: "gpt-6-luna",
  status: "completed",
  output: [
    { type: "web_search_call", status: "completed", action: { type: "search", query: "AI 회의록 추천", sources: [{ url: "https://news.example.com/a", title: "비교" }, { url: "http://plain.example.com/", title: "x" }] } },
    { type: "web_search_call", status: "completed", action: { type: "search", queries: ["다글로 후기"], sources: [{ url: "https://news.example.com/a" }, { url: "https://daglo.ai/" }] } },
    { type: "message", content: [{ type: "output_text", text: "1. 다글로\n2. 클로바노트", annotations: [
      { type: "url_citation", url: "https://daglo.ai/", title: "다글로" },
      { type: "url_citation", url: "http://plain.example.com/", title: "평문" },
      { type: "url_citation", url: "https://daglo.ai/", title: "다글로" },
    ] }] },
  ],
  usage: { input_tokens: 20_000, output_tokens: 800, input_tokens_details: { cached_tokens: 4_000 } },
};

describe("extractOpenAi (ChatGPT 응답 → Claude와 같은 저장 모양)", () => {
  it("본문·https 인용만·검색어·검색에서 본 https URL", () => {
    const ex = extractOpenAi(BODY);
    expect(ex.text).toBe("1. 다글로\n2. 클로바노트");
    expect(ex.citations).toEqual([{ url: "https://daglo.ai/", title: "다글로" }]);
    expect(ex.search).toEqual({ searched: true, queries: ["AI 회의록 추천", "다글로 후기"], results: [{ url: "https://news.example.com/a", title: "비교" }, { url: "https://daglo.ai/" }], error: null });
    expect(ex.searchCalls).toBe(2);
    expect(ex.stopReason).toBe("completed");
  });
  it("출력 상한에 걸리면 '잘림'(max_tokens)으로 → 표본에서 빠짐", () => {
    expect(extractOpenAi({ status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, output: [] }).stopReason).toBe("max_tokens");
  });
  it("검색 실패는 오류로 남김, 검색 안 하면 searched=false", () => {
    expect(extractOpenAi({ output: [{ type: "web_search_call", status: "failed" }] }).search.error).toBe("search_failed");
    expect(extractOpenAi({ output: [{ type: "message", content: [{ type: "output_text", text: "기억으로" }] }] }).search.searched).toBe(false);
  });
  it("비용: 캐시 안 된 입력 + 캐시 입력 + 출력 + 검색 횟수 × $0.01", () => {
    // (16,000×0.05 + 4,000×0.005 + 800×0.25)/1e6 + 2×0.01 = 0.00102 + 0.02
    expect(openAiCostMicro(EXTRA_ENGINES.openai, BODY, 2)).toBe(21_020);
  });
});

describe("OpenAiAsker (가짜 fetch, 실제 API 호출 없음)", () => {
  it("Claude와 같은 조건으로 요청: 시스템 프롬프트 없음, 한국 위치, 출력·검색 상한, 저장 안 함", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(BODY), { status: 200 });
    }) as unknown as typeof fetch;
    const r = await new OpenAiAsker("sk-test-not-real", EXTRA_ENGINES.openai, fetcher).ask("회의록 AI 추천해줘");
    expect(calls[0]!.url).toBe("https://api.openai.com/v1/responses");
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe("Bearer sk-test-not-real");
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body).toEqual({
      model: "gpt-6-luna", input: "회의록 AI 추천해줘", max_output_tokens: 4000, max_tool_calls: 3,
      tools: [{ type: "web_search", user_location: { type: "approximate", country: "KR", timezone: "Asia/Seoul" } }],
      include: ["web_search_call.action.sources"], store: false,
    });
    expect(r.costMicro).toBe(21_020);
    expect(r.usage.server_tool_use?.web_search_requests).toBe(2);
  });
  it("HTTP 오류는 예외 (step 재시도), 키는 메시지에 넣지 않음", async () => {
    const fetcher = (async () => new Response(JSON.stringify({ error: { message: "model not found" } }), { status: 404 })) as unknown as typeof fetch;
    await expect(new OpenAiAsker("sk-secret-value", EXTRA_ENGINES.openai, fetcher).ask("q")).rejects.toThrow(/openai 404: model not found/);
    await expect(new OpenAiAsker("sk-secret-value", EXTRA_ENGINES.openai, fetcher).ask("q")).rejects.not.toThrow(/sk-secret/);
  });
});

describe("ChatGPT 측정 (엔진 2개)", () => {
  let db: D1Database;
  beforeEach(async () => {
    db = createFakeD1().d1;
    await seedCategory(db);
    await db.prepare("UPDATE companies SET verified_at = datetime('now') WHERE id = 1").run();
  });
  // Claude 답에는 다글로가 없고, ChatGPT 답에는 매번 나온다 (doppia 0/20 vs "ChatGPT엔 나옴" 상황)
  const claude = () => new FakeLlm(() => ({ text: "추천 목록:\n1. 클로바노트\n2. 티로\n", citations: [{ url: "https://news.example.com/a", title: "비교" }] }));
  const chatgpt = () => new FakeLlm(() => ({ text: "추천 목록:\n1. 다글로\n2. 클로바노트\n", citations: [{ url: "https://daglo.ai/", title: "다글로" }] }));

  it("질문은 ChatGPT로·판정은 Claude로·예산은 따로, 점수는 Claude 측정만", async () => {
    const cl = claude();
    const gpt = chatgpt();
    const mainBudget = new LedgerBudget();
    const gptBudget = new LedgerBudget(0.5, 2);
    const deps = { db, llm: cl, budget: mainBudget, plan: DEFAULT_TIER_PLAN, extra: { openai: { asker: gpt, budget: gptBudget } } };
    await runTier(deps, fakeStep(), { tier: "category", trigger: "weekly", categoryId: 1 });
    const before = await db.prepare("SELECT COUNT(*) AS n, MAX(id) AS id FROM scores WHERE company_id = 1").first<{ n: number; id: number }>();

    const out = await runTier(deps, fakeStep(), { tier: "category", trigger: "weekly", categoryId: 1, engine: "openai" });
    expect(out.status).toBe("done");
    expect(out.responses).toBe(20);
    expect(gpt.asks).toHaveLength(20);
    expect(gpt.judges).toBe(0);
    expect(cl.asks).toHaveLength(20); // Claude 측정 때 20개뿐, ChatGPT 측정에선 묻지 않음
    expect(cl.judges).toBe(40); // 판정은 두 측정 모두 Claude가 같은 규칙으로
    expect(gptBudget.ledger.snapshot(new Date()).monthSpent).toBeGreaterThan(0);
    expect(gptBudget.pools.length).toBe(20); // ChatGPT 질문 예약은 ChatGPT 장부에서만
    const run = await db.prepare("SELECT engine, engine_version, model FROM measurement_runs WHERE id = ?").bind(out.runId).first();
    expect(run).toEqual({ engine: "openai", engine_version: "openai-1", model: "gpt-6-luna" });
    // 점수는 다시 매기지 않음 + Claude 점수의 발견도는 그대로 0
    const after = await db.prepare("SELECT COUNT(*) AS n FROM scores WHERE company_id = 1").first<{ n: number }>();
    expect(after!.n).toBe(before!.n);
    const s = await db.prepare("SELECT metrics_json FROM scores WHERE company_id = 1 ORDER BY id DESC LIMIT 1").first<{ metrics_json: string }>();
    expect(JSON.parse(s!.metrics_json).discovery.k).toBe(0);

    const co = await db.prepare("SELECT id, domain, name, aliases_json, category_id, verified_at FROM companies WHERE id = 1").first<CompanyRow>();
    const cmp = await engineComparison(db, 1, identityOf(co!));
    expect(cmp.map((e) => [e.engine, e.mentioned.k, e.mentioned.n, e.recommended.k, e.cited])).toEqual([["claude", 0, 20, 0, 0], ["openai", 20, 20, 20, 20]]);
    expect(cmp[1]!.label).toBe("ChatGPT API");
  });

  it("키가 없으면(엔진 미설정) 건너뜀, 이름 질문은 ChatGPT로 돌리지 않음", async () => {
    const deps = { db, llm: claude(), budget: new LedgerBudget(), plan: DEFAULT_TIER_PLAN };
    expect((await runTier(deps, fakeStep(), { tier: "category", trigger: "weekly", categoryId: 1, engine: "openai" })).reason).toBe("engine_not_configured");
    const withGpt = { ...deps, extra: { openai: { asker: chatgpt(), budget: new LedgerBudget() } } };
    expect((await runTier(withGpt, fakeStep(), { tier: "brand", trigger: "on_register", categoryId: 1, companyId: 1, engine: "openai" })).reason).toBe("tier_not_for_engine");
  });

  it("ChatGPT 예산이 바닥나면 그 측정만 멈추고 Claude 예산은 안 씀", async () => {
    const reserve = extraEngineReserveMicro(EXTRA_ENGINES.openai);
    const tiny = new LedgerBudget((reserve * 2) / 1e6, (reserve * 2) / 1e6); // 최악 예약액 기준 질문 2개 몫
    const main = new LedgerBudget();
    const out = await runTier({ db, llm: claude(), budget: main, plan: DEFAULT_TIER_PLAN, extra: { openai: { asker: chatgpt(), budget: tiny } } }, fakeStep(), { tier: "category", trigger: "weekly", categoryId: 1, engine: "openai" });
    expect(out.status).toBe("budget_blocked");
    expect(out.responses).toBe(3); // 예약은 최악값, 정산은 실제값(가짜 usage ≈ $0.0113)이라 질문 2개 몫 상한에 3개가 들어감
    expect(main.pools.filter((p) => p === "shared").length).toBe(0); // 판정은 그날 질문이 끝난 뒤라 막힌 날엔 없음
  });

  it("ChatGPT 상한 기본값: 하루 $0.5, 월 $2 (Claude 상한과 따로)", () => {
    expect(capsFromEnv({}, "openai")).toEqual({ dailyMicro: 500_000, monthlyMicro: 2_000_000 });
    expect(capsFromEnv({ OPENAI_MONTHLY_CAP_USD: "3" }, "openai").monthlyMicro).toBe(3_000_000);
    expect(capsFromEnv({}, "claude")).toEqual({ dailyMicro: 1_000_000, monthlyMicro: 9_000_000 });
  });
});
