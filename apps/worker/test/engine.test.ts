import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_TIER_PLAN, type TierPlan } from "@geo/core";
import { runTier } from "../src/engine";
import { ASK_RESERVE_MICRO } from "../src/llm";
import { createFakeD1 } from "./fake-d1";
import { fakeStep, FakeLlm, LedgerBudget } from "./fakes";
import { seedCategory } from "./seed";

let db: D1Database;
beforeEach(async () => {
  db = createFakeD1().d1;
  await seedCategory(db);
});

// 짝수 번째 응답에만 다글로 등장, 4번째마다 다글로 도메인 인용
const llm = () =>
  new FakeLlm((_p, n) => ({
    text: n % 2 === 0 ? "추천 목록:\n1. 클로바노트\n2. 다글로\n" : "추천 목록:\n1. 클로바노트\n2. 티로\n",
    citations: n % 4 === 0 ? [{ url: "https://daglo.ai/pricing", title: "다글로 요금" }] : [{ url: "https://news.example.com/a", title: "회의록 앱 비교" }],
  }));

describe("runTier — 카테고리 측정 (P2-3 수용 테스트, fixture로 끝까지)", () => {
  it("5질문 × 4회 = 20응답, 판정 20회, 점수 저장", async () => {
    await db.prepare("UPDATE companies SET verified_at = datetime('now') WHERE id = 1").run(); // 이름으로 찾는 건 확인된 회사만 (리뷰 H2)
    const fake = llm();
    const step = fakeStep();
    const out = await runTier({ db, llm: fake, budget: new LedgerBudget(), plan: DEFAULT_TIER_PLAN }, step, { tier: "category", trigger: "weekly", categoryId: 1 });
    expect(out.status).toBe("done");
    expect(out.responses).toBe(20);
    expect(fake.asks).toHaveLength(20);
    expect(fake.judges).toBe(20);
    const score = await db.prepare("SELECT * FROM scores WHERE company_id = 1 ORDER BY id DESC LIMIT 1").first<{ metrics_json: string; sample_size: number }>();
    const m = JSON.parse(score!.metrics_json);
    expect(score!.sample_size).toBe(20);
    expect(m.discovery.k).toBe(10);
    expect(m.recommendation.k).toBe(10);
    expect(m.citation).toMatchObject({ k: 5, n: 20 });
    // 신생 회사는 0
    const s2 = await db.prepare("SELECT metrics_json FROM scores WHERE company_id = 2").first<{ metrics_json: string }>();
    expect(JSON.parse(s2!.metrics_json).discovery.k).toBe(0);
  });

  it("중간 실패 시 그 step만 재시도, 중복 저장 없음", async () => {
    const fake = llm();
    fake.failNextAsk = 1;
    const out = await runTier({ db, llm: fake, budget: new LedgerBudget(), plan: DEFAULT_TIER_PLAN }, fakeStep(), { tier: "category", trigger: "weekly", categoryId: 1 });
    expect(out.status).toBe("done");
    const n = await db.prepare("SELECT COUNT(*) AS n FROM responses").first<{ n: number }>();
    expect(n!.n).toBe(20);
  });

  it("Workflow 재시작(같은 step 캐시) 시 API를 다시 부르지 않음", async () => {
    const fake = llm();
    const step = fakeStep();
    const deps = { db, llm: fake, budget: new LedgerBudget(), plan: DEFAULT_TIER_PLAN };
    await runTier(deps, step, { tier: "category", trigger: "weekly", categoryId: 1 });
    await runTier(deps, step, { tier: "category", trigger: "weekly", categoryId: 1 });
    expect(fake.asks).toHaveLength(20);
  });

  it("예산 상한에 닿으면 즉시 멈추고 budget_blocked", async () => {
    const fake = llm();
    const budget = new LedgerBudget(0.05); // 일 $0.05 → 예약 $0.016씩 3회까지
    const out = await runTier({ db, llm: fake, budget, plan: DEFAULT_TIER_PLAN }, fakeStep(), { tier: "category", trigger: "weekly", categoryId: 1 });
    expect(out.status).toBe("budget_blocked");
    expect(fake.asks.length).toBeLessThan(20);
    expect(budget.ledger.state.daySpent).toBeLessThanOrEqual(50_000);
    const run = await db.prepare("SELECT status FROM measurement_runs").first<{ status: string }>();
    expect(run!.status).toBe("budget_blocked");
  });

  it("판정이 원문에 없는 브랜드를 넣어도 버려짐 (P1-5)", async () => {
    const fake = new FakeLlm(() => ({ text: "1. 클로바노트", citations: [] }), () => ({ recommended: ["다글로", "클로바노트"] }));
    await runTier({ db, llm: fake, budget: new LedgerBudget(), plan: DEFAULT_TIER_PLAN }, fakeStep(), { tier: "category", trigger: "weekly", categoryId: 1 });
    const s = await db.prepare("SELECT metrics_json FROM scores WHERE company_id = 1").first<{ metrics_json: string }>();
    expect(JSON.parse(s!.metrics_json).recommendation.k).toBe(0);
  });

  it("꺼진 tier(usecase)는 호출 0", async () => {
    const fake = llm();
    const out = await runTier({ db, llm: fake, budget: new LedgerBudget(), plan: DEFAULT_TIER_PLAN }, fakeStep(), { tier: "usecase", trigger: "weekly", categoryId: 1, companyId: 1 });
    expect(out.status).toBe("skipped");
    expect(fake.asks).toHaveLength(0);
  });

  it("브랜드 질문은 주간 cron에서 실행되지 않음 (비용 버그 수정)", async () => {
    const fake = llm();
    const out = await runTier({ db, llm: fake, budget: new LedgerBudget(), plan: DEFAULT_TIER_PLAN }, fakeStep(), { tier: "brand", trigger: "weekly", categoryId: 1, companyId: 1 });
    expect(out.status).toBe("skipped");
    expect(fake.asks).toHaveLength(0);
  });

  it("사다리를 설정으로 켜면 usecase tier가 돈다 (하드코딩 없음)", async () => {
    const plan: TierPlan = structuredClone(DEFAULT_TIER_PLAN);
    plan.ladderEnabled = true;
    plan.tiers.usecase = { ...plan.tiers.usecase, enabled: true, prompts: 1, runs: 1, triggers: ["on_register"] };
    await db.prepare("INSERT INTO prompts (category_id, tier, ordinal, template, spec_version) VALUES (1, 'usecase', 1, '강의 받아쓰기 서비스 있어?', 'v4.1')").run();
    const fake = llm();
    const out = await runTier({ db, llm: fake, budget: new LedgerBudget(), plan }, fakeStep(), { tier: "usecase", trigger: "on_register", categoryId: 1, companyId: 1 });
    expect(out.status).toBe("done");
    expect(fake.asks).toEqual(["강의 받아쓰기 서비스 있어?"]);
  });
});

describe("runTier — 브랜드(정확도)", () => {
  it("소유 확인 + 정답 있음 → 주장 판정 → 정확도 계산", async () => {
    await db.prepare("UPDATE companies SET verified_at = datetime('now') WHERE id = 1").run();
    await db.prepare("INSERT INTO company_facts (company_id, field, value) VALUES (1, 'price', '월 9,900원')").run();
    const fake = new FakeLlm(
      (p) => ({ text: `${p} → 다글로는 월 9,900원이며 강의 받아쓰기를 지원합니다. 무료 플랜은 없습니다.`, citations: [] }),
      () => ({ claims: [
        { field: "price", quote: "월 9,900원", verdict: "correct" },
        { field: "price", quote: "무료 플랜은 없습니다", verdict: "wrong" },
        { field: "feature", quote: "지어낸 문장", verdict: "correct" },
      ] }),
    );
    const out = await runTier({ db, llm: fake, budget: new LedgerBudget(), plan: DEFAULT_TIER_PLAN }, fakeStep(), { tier: "brand", trigger: "on_register", categoryId: 1, companyId: 1 });
    expect(out.status).toBe("done");
    expect(fake.asks[0]).toBe("다글로은 어떤 서비스야?");
    const s = await db.prepare("SELECT metrics_json FROM scores WHERE company_id = 1 ORDER BY id DESC").first<{ metrics_json: string }>();
    const acc = JSON.parse(s!.metrics_json).accuracy;
    // 3응답 × (correct 1 + wrong 1), '지어낸 문장'은 원문에 없어 버려짐
    expect(acc).toMatchObject({ k: 3, n: 6, pending: false });
  });

  it("정답이 없으면 판정 호출 없이 보류", async () => {
    await db.prepare("UPDATE companies SET verified_at = datetime('now') WHERE id = 1").run();
    const fake = llm();
    await runTier({ db, llm: fake, budget: new LedgerBudget(), plan: DEFAULT_TIER_PLAN }, fakeStep(), { tier: "brand", trigger: "on_owner_request", categoryId: 1, companyId: 1 });
    expect(fake.judges).toBe(0);
    const s = await db.prepare("SELECT metrics_json FROM scores WHERE company_id = 1").first<{ metrics_json: string }>();
    expect(JSON.parse(s!.metrics_json).accuracy.pending).toBe(true);
  });
});

describe("v4: 일주일 분산 실행·검색 기록·카테고리 없는 브랜드 진단", () => {
  it("spread면 7일에 나눠 실행하고, 같은 질문의 두 번째 실행은 다른 날 (레드팀 2-1)", async () => {
    const fake = llm();
    const sleeps: string[] = [];
    const base = fakeStep();
    const day = new Map<string, number>();
    let today = 0;
    const step = {
      ...base,
      do: <T,>(name: string, fn: () => Promise<T>) => { if (name.startsWith("ask:")) day.set(name, today); return base.do(name, fn); },
      sleep: async (name: string) => { sleeps.push(name); today++; },
    };
    const out = await runTier({ db, llm: fake, budget: new LedgerBudget(), plan: DEFAULT_TIER_PLAN }, step, { tier: "category", trigger: "weekly", categoryId: 1, spread: true });
    expect(out.responses).toBe(20);
    expect(sleeps).toHaveLength(6);
    const perDay = [0, 1, 2, 3, 4, 5, 6].map((d) => [...day.values()].filter((x) => x === d).length);
    expect(perDay).toEqual([3, 3, 3, 3, 3, 3, 2]);
    const prompts = await db.prepare("SELECT id FROM prompts WHERE tier = 'category' ORDER BY ordinal").all<{ id: number }>();
    for (const p of prompts.results) expect(day.get(`ask:${p.id}:1`)).not.toBe(day.get(`ask:${p.id}:2`));
  });

  it("응답마다 검색어·검색 결과를 저장하고, 잘린 답변은 점수 표본에서 뺀다 (2-5)", async () => {
    const fake = new FakeLlm((p, n) => ({
      text: "1. 다글로\n2. 클로바노트\n",
      citations: [],
      search: { searched: true, queries: [`${p} 검색`], results: [{ url: "https://daglo.ai/" }], error: null },
      stopReason: n <= 2 ? "max_tokens" : "end_turn",
    }));
    await runTier({ db, llm: fake, budget: new LedgerBudget(), plan: DEFAULT_TIER_PLAN }, fakeStep(), { tier: "category", trigger: "weekly", categoryId: 1 });
    const r = await db.prepare("SELECT search_json FROM responses ORDER BY id LIMIT 1").first<{ search_json: string }>();
    expect(JSON.parse(r!.search_json).queries[0]).toContain("검색");
    const s = await db.prepare("SELECT sample_size, metrics_json FROM scores WHERE company_id = 1 ORDER BY id DESC").first<{ sample_size: number; metrics_json: string }>();
    expect(s!.sample_size).toBe(18);
    expect(JSON.parse(s!.metrics_json).discovery.n).toBe(18);
  });

  it("카테고리가 없는 회사도 공통 브랜드 질문으로 진단", async () => {
    await db.prepare("UPDATE companies SET category_id = NULL WHERE id = 2").run();
    const fake = llm();
    const out = await runTier({ db, llm: fake, budget: new LedgerBudget(), plan: DEFAULT_TIER_PLAN }, fakeStep(), { tier: "brand", trigger: "on_register", categoryId: null, companyId: 2 });
    expect(out.status).toBe("done");
    expect(fake.asks).toEqual(["뉴코은 어떤 서비스야?", "뉴코 가격 알려줘", "뉴코는 누구를 위한 서비스야?"]);
    const run = await db.prepare("SELECT category_id FROM measurement_runs WHERE id = ?").bind(out.runId).first<{ category_id: number | null }>();
    expect(run!.category_id).toBeNull();
  });
});

describe("예산: 회사별 몫과 하루 쉬고 이어가기 (리뷰 H3, 11-30)", () => {
  it("이름 진단은 하루 상한의 일부만 쓴다: 막혀도 업종 측정 몫은 남는다", async () => {
    await db.prepare("UPDATE companies SET verified_at = datetime('now') WHERE id = 1").run();
    // 회사별 몫(하루 상한의 절반) = 예약 1번 + 여유 $0.008 → 첫 답변 정산(≈$0.011) 뒤 두 번째 예약은 안 들어간다
    const budget = new LedgerBudget((2 * (ASK_RESERVE_MICRO + 8_000)) / 1e6);
    const brand = await runTier({ db, llm: llm(), budget, plan: DEFAULT_TIER_PLAN }, fakeStep(), { tier: "brand", trigger: "on_register", categoryId: 1, companyId: 1 });
    expect(brand).toMatchObject({ status: "budget_blocked", reason: "company_daily_cap", responses: 1 });
    expect(budget.pools.every((p) => p === "company")).toBe(true);
    // 같은 날 업종 질문은 남은 몫으로 돈다
    const r = await budget.reserve(16_000, "shared");
    expect(r.ok).toBe(true);
  });

  it("하루 상한에 막힌 업종 측정은 하루 쉬고 같은 질문부터 이어서 끝낸다", async () => {
    await db.prepare("UPDATE companies SET verified_at = datetime('now') WHERE id = 1").run();
    const budget = new LedgerBudget(0.15);
    const fake = llm();
    const sleeps: string[] = [];
    const step = {
      ...fakeStep(),
      sleep: async (name: string) => {
        sleeps.push(name);
        budget.ledger.state.daySpent = 0; // 다음 날
      },
    };
    const out = await runTier({ db, llm: fake, budget, plan: DEFAULT_TIER_PLAN }, step, { tier: "category", trigger: "weekly", categoryId: 1 });
    expect(out.status).toBe("done");
    expect(out.responses).toBe(20);
    expect(fake.asks).toHaveLength(20);
    expect(sleeps.some((s) => s.startsWith("budget-wait:"))).toBe(true);
    const run = await db.prepare("SELECT status FROM measurement_runs").first<{ status: string }>();
    expect(run!.status).toBe("done");
    expect(await db.prepare("SELECT COUNT(*) AS n FROM scores WHERE company_id = 1").first<{ n: number }>()).toMatchObject({ n: 1 });
  });

  it("월 상한은 하루 쉬어도 안 풀리므로 기다리지 않고 멈춘다. 기다림도 최대 횟수까지만", async () => {
    const monthly = new LedgerBudget(1, 0.05);
    const s1: string[] = [];
    const a = await runTier({ db, llm: llm(), budget: monthly, plan: DEFAULT_TIER_PLAN }, { ...fakeStep(), sleep: async (n: string) => void s1.push(n) }, { tier: "category", trigger: "weekly", categoryId: 1 });
    expect(a).toMatchObject({ status: "budget_blocked", reason: "monthly_cap" });
    expect(s1).toHaveLength(0);

    const daily = new LedgerBudget(0.05);
    const s2: string[] = [];
    const b = await runTier({ db, llm: llm(), budget: daily, plan: DEFAULT_TIER_PLAN }, { ...fakeStep(), sleep: async (n: string) => void s2.push(n) }, { tier: "category", trigger: "weekly", categoryId: 1 });
    expect(b).toMatchObject({ status: "budget_blocked", reason: "daily_cap" });
    expect(s2).toEqual(["budget-wait:1", "budget-wait:2", "budget-wait:3"]);
  });
});
