import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_TIER_PLAN } from "@geo/core";
import { runTier } from "../src/engine";
import { identityOf } from "../src/scoring";
import { checkSourceUrl, robotsDisallows, sourceGapForCompany } from "../src/sources";
import { createFakeD1 } from "./fake-d1";
import { fakeStep, FakeLlm, LedgerBudget } from "./fakes";
import { seedCategory } from "./seed";

describe("robotsDisallows", () => {
  it("가장 긴 규칙이 이기고, 같으면 Allow", () => {
    const r = "User-agent: *\nDisallow: /blog/\nAllow: /blog/best\n";
    expect(robotsDisallows(r, "ContextGEO-Checker", "/blog/x")).toBe(true);
    expect(robotsDisallows(r, "ContextGEO-Checker", "/blog/best-tools")).toBe(false);
    expect(robotsDisallows(r, "ContextGEO-Checker", "/about")).toBe(false);
  });
  it("우리 이름 묶음이 있으면 * 묶음은 보지 않는다 (RFC 9309)", () => {
    const r = "User-agent: *\nDisallow: /\n\nUser-agent: ContextGEO-Checker\nAllow: /\n";
    expect(robotsDisallows(r, "ContextGEO-Checker", "/a")).toBe(false);
  });
  it("와일드카드와 끝 표시($)", () => {
    expect(robotsDisallows("User-agent: *\nDisallow: /*.pdf$\n", "x", "/a/b.pdf")).toBe(true);
    expect(robotsDisallows("User-agent: *\nDisallow: /*.pdf$\n", "x", "/a/b.pdf.html")).toBe(false);
  });
  it("빈 Disallow는 모두 허용", () => {
    expect(robotsDisallows("User-agent: *\nDisallow:\n", "x", "/")).toBe(false);
  });
});

const PAGES: Record<string, string> = {
  "https://list.example.com/best-meeting-apps": "<html><body><h1>회의록 앱 비교</h1><p>클로바노트, 티로를 추천합니다.</p><script>다글로</script></body></html>",
  "https://review.example.com/daglo": "<html><body><p>다글로와 클로바노트 사용기</p></body></html>",
};

function fetcherFor(pages: Record<string, string>, opts: { robots?: string; status?: number } = {}) {
  const calls: string[] = [];
  const f = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.endsWith("/robots.txt")) return new Response(opts.robots ?? "User-agent: *\nAllow: /");
    const body = pages[url];
    return body === undefined ? new Response("nope", { status: 404 }) : new Response(body, { status: opts.status ?? 200 });
  }) as typeof fetch;
  return { f, calls };
}

let db: D1Database;
beforeEach(async () => {
  db = createFakeD1().d1;
  await seedCategory(db);
});

/** 답변: 다글로는 홀수 번째 답변에만, 클로바노트·티로는 매번 추천. 검색 결과는 비교 글 + 다글로 사용기 (두 페이지 모두 2번 이상 잡힘) */
const llm = () =>
  new FakeLlm((_p, n) => ({
    text: n % 2 === 1 ? "추천 목록:\n1. 클로바노트\n2. 티로\n3. 다글로\n" : "추천 목록:\n1. 클로바노트\n2. 티로\n",
    citations: [
      { url: "https://list.example.com/best-meeting-apps?utm_source=x", title: "회의록 앱 비교" },
      { url: "https://review.example.com/daglo", title: "다글로 사용기" },
    ],
  }));

describe("측정 뒤 출처 검사 → 회사별 출처 갭", () => {
  it("업종 측정이 끝나면 2번 이상 잡힌 페이지를 한 장씩 읽고, 리포트에서 갭을 계산한다", async () => {
    await db.prepare("UPDATE companies SET verified_at = datetime('now') WHERE id = 1").run();
    const { f, calls } = fetcherFor(PAGES);
    const step = fakeStep();
    const out = await runTier({ db, llm: llm(), budget: new LedgerBudget(), plan: DEFAULT_TIER_PLAN, fetcher: f }, step, { tier: "category", trigger: "weekly", categoryId: 1 });
    expect(out.status).toBe("done");
    expect(step.names).toContain("sources:list");
    expect(step.names.filter((n) => n.startsWith("source:"))).toHaveLength(2);
    // 추적 파라미터를 걷어낸 주소로 읽는다
    expect(calls).toContain("https://list.example.com/best-meeting-apps");

    const co = await db.prepare("SELECT id, domain, name, aliases_json, category_id, verified_at FROM companies WHERE id = 1").first<Parameters<typeof identityOf>[0]>();
    const gap = await sourceGapForCompany(db, out.runId!, identityOf(co!));
    expect(gap.competitors).toEqual(["클로바노트", "티로"]);
    const by = Object.fromEntries(gap.entries.map((e) => [e.host, e]));
    // 비교 글: 경쟁사는 있고 다글로는 본문에 없다 (스크립트 안 글자는 세지 않음)
    expect(by["list.example.com"]).toMatchObject({ status: "gap", kind: "comparison", brands: ["클로바노트", "티로"] });
    // 사용기: 다글로가 있으므로 in (완료 확인 상태)
    expect(by["review.example.com"]!.status).toBe("in");
  });

  it("측정 대상이 아닌 회사(뉴코)는 두 페이지 모두 갭이고, 본문을 저장하지 않는다", async () => {
    const { f } = fetcherFor(PAGES);
    const out = await runTier({ db, llm: llm(), budget: new LedgerBudget(), plan: DEFAULT_TIER_PLAN, fetcher: f }, fakeStep(), { tier: "category", trigger: "weekly", categoryId: 1 });
    const gap = await sourceGapForCompany(db, out.runId!, { name: "newco", aliases: [], domain: "newco.kr" });
    expect(gap.entries.map((e) => e.status)).toEqual(["gap", "gap"]);
    const cols = await db.prepare("SELECT * FROM source_checks LIMIT 1").first<Record<string, unknown>>();
    expect(Object.keys(cols!).sort()).toEqual(["checked_at", "id", "ok", "reason", "run_id", "terms_json", "url"]);
  });

  it("robots.txt가 막은 페이지는 읽지 않고 '못 읽음(robots)'", async () => {
    const { f, calls } = fetcherFor(PAGES, { robots: "User-agent: *\nDisallow: /" });
    await db.prepare("INSERT INTO measurement_runs (id, category_id, tier, trigger, spec_version, model, status) VALUES (9, 1, 'category', 'weekly', 'v4.0', 'm', 'done')").run();
    const r = await checkSourceUrl(db, 9, 1, "https://list.example.com/best-meeting-apps", f);
    expect(r).toMatchObject({ ok: false, reason: "robots" });
    expect(calls).toEqual(["https://list.example.com/robots.txt"]);
  });

  it("차단 응답·내부 주소는 '못 읽음'으로 남기고 예외를 던지지 않는다 (남의 사이트를 재시도로 두드리지 않게)", async () => {
    await db.prepare("INSERT INTO measurement_runs (id, category_id, tier, trigger, spec_version, model, status) VALUES (9, 1, 'category', 'weekly', 'v4.0', 'm', 'done')").run();
    const { f } = fetcherFor(PAGES, { status: 403 });
    expect(await checkSourceUrl(db, 9, 1, "https://list.example.com/best-meeting-apps", f)).toMatchObject({ ok: false, reason: "http_403" });
    expect(await checkSourceUrl(db, 9, 1, "https://intranet.local/a", f)).toMatchObject({ ok: false, reason: "internal_host" });
    expect(await checkSourceUrl(db, 9, 1, "https://127.0.0.1/a", f)).toMatchObject({ ok: false });
    // 같은 run·URL은 다시 읽지 않는다
    const again = fetcherFor(PAGES);
    await checkSourceUrl(db, 9, 1, "https://list.example.com/best-meeting-apps", again.f);
    expect(again.calls).toEqual([]);
  });

  it("fetcher가 없으면 출처 검사 step을 만들지 않는다", async () => {
    const step = fakeStep();
    await runTier({ db, llm: llm(), budget: new LedgerBudget(), plan: DEFAULT_TIER_PLAN }, step, { tier: "category", trigger: "weekly", categoryId: 1 });
    expect(step.names.some((n) => n.startsWith("source"))).toBe(false);
  });
});
