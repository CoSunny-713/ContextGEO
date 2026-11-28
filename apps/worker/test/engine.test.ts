import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_TIER_PLAN, type TierPlan } from "@geo/core";
import { runTier } from "../src/engine";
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
    await db.prepare("INSERT INTO prompts (category_id, tier, ordinal, template, spec_version) VALUES (1, 'usecase', 1, '강의 받아쓰기 서비스 있어?', 'v3.0')").run();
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
