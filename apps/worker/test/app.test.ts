import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, emailMatchesDomain } from "../src/app";
import { MEASUREMENT_SPEC } from "@geo/core";
import type { RunRequest } from "../src/engine";
import { createFakeD1 } from "./fake-d1";
import { seedCategory } from "./seed";

const SITE_HTML = `<html><body><h1>스타트업 팀을 위한 AI 회의록</h1><p>자동 요약 기능. 가격 월 9,900원. 고객 1,200명, 30% 절감.</p>${"<p>본문</p>".repeat(30)}</body></html>`;

function setup() {
  const { d1 } = createFakeD1();
  const sent: { to: string; link: string }[] = [];
  const started: RunRequest[] = [];
  let siteHtml = SITE_HTML;
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("https://challenges.cloudflare.com/")) {
      const token = (init!.body as FormData).get("response") as string;
      return Response.json({ success: token.startsWith("good") });
    }
    if (url.endsWith("/robots.txt")) return new Response("User-agent: *\nAllow: /");
    return new Response(siteHtml);
  }) as typeof fetch;
  const app = createApp({
    mail: { sendMagicLink: async (to, link) => void sent.push({ to, link }), sendWeeklyResult: async () => {} },
    fetcher,
    startMeasurement: async (_env, req) => {
      started.push(req);
      return `wf-${started.length}`;
    },
    budgetStatus: async () => ({ ok: true }),
  });
  const env = { DB: d1, TURNSTILE_SECRET: "ts-secret", ADMIN_TOKEN: "admin-token-0123456789abcdef", HASH_SALT: "salt", SELF_DOMAIN: "contextgeo.app" };
  let n = 0;
  const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    app.request(path, { method, headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.7", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }, env as never);
  const token = () => `good-token-${n++}-xxxxxxxx`;
  return { d1, sent, started, call, token, setSite: (h: string) => (siteHtml = h) };
}

let t: ReturnType<typeof setup>;
beforeEach(async () => {
  t = setup();
  await seedCategory(t.d1);
});

async function registerAndVerify(email = "ceo@newco.kr") {
  const r = await t.call("POST", "/api/companies", { domain: "newco.kr", name: "뉴코", categorySlug: "ai-meeting-notes", email, consentRequired: true, consentMarketing: false, turnstileToken: t.token() });
  expect(r.status).toBe(202);
  const magic = t.sent.at(-1)!.link.split("#")[1]!;
  const v = await t.call("POST", "/api/verify", { token: magic });
  expect(v.status).toBe(200);
  return ((await v.json()) as { manageToken: string }).manageToken;
}

describe("보안 헤더·오류", () => {
  it("API 응답에 CSP·nosniff", async () => {
    const r = await t.call("GET", "/api/health");
    expect(r.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
  });
});

describe("POST /api/screen", () => {
  it("Turnstile 없음·실패 → 403", async () => {
    expect((await t.call("POST", "/api/screen", { domain: "newco.kr" })).status).toBe(403);
    expect((await t.call("POST", "/api/screen", { domain: "newco.kr", turnstileToken: "bad-token-xxxxxxxx" })).status).toBe(403);
  });
  it("Turnstile 토큰 재사용 → 403", async () => {
    const tok = t.token();
    expect((await t.call("POST", "/api/screen", { domain: "newco.kr", turnstileToken: tok })).status).toBe(200);
    expect((await t.call("POST", "/api/screen", { domain: "other.kr", turnstileToken: tok })).status).toBe(403);
  });
  it("SSRF 입력은 Turnstile 전에 400", async () => {
    expect((await t.call("POST", "/api/screen", { domain: "127.0.0.1", turnstileToken: t.token() })).status).toBe(400);
    expect((await t.call("POST", "/api/screen", { domain: "contextgeo.app", turnstileToken: t.token() })).status).toBe(400);
  });
  it("같은 도메인은 1일 캐시", async () => {
    const a = await (await t.call("POST", "/api/screen", { domain: "newco.kr", turnstileToken: t.token() })).json() as { cached: boolean; passed: number };
    const b = await (await t.call("POST", "/api/screen", { domain: "newco.kr", turnstileToken: t.token() })).json() as { cached: boolean };
    expect(a.cached).toBe(false);
    expect(a.passed).toBeGreaterThan(0);
    expect(b.cached).toBe(true);
  });
  it("IP당 시간 20회 제한", async () => {
    for (let i = 0; i < 20; i++) await t.call("POST", "/api/screen", { domain: `d${i}.kr`, turnstileToken: t.token() });
    expect((await t.call("POST", "/api/screen", { domain: "x.kr", turnstileToken: t.token() })).status).toBe(429);
  });
});

describe("회사 등록·소유 확인 (레드팀 필수 4·6)", () => {
  it("다른 도메인 이메일 거부", async () => {
    const r = await t.call("POST", "/api/companies", { domain: "newco.kr", name: "뉴코", categorySlug: "ai-meeting-notes", email: "me@gmail.com", consentRequired: true, turnstileToken: t.token() });
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: "email_domain_mismatch" });
  });
  it("필수 동의 없으면 거부", async () => {
    const r = await t.call("POST", "/api/companies", { domain: "newco.kr", name: "뉴코", categorySlug: "ai-meeting-notes", email: "a@newco.kr", consentRequired: false, turnstileToken: t.token() });
    expect(r.status).toBe(400);
  });
  it("응답 본문에 토큰이 없고, 링크는 fragment(#)로", async () => {
    const r = await t.call("POST", "/api/companies", { domain: "newco.kr", name: "뉴코", categorySlug: "ai-meeting-notes", email: "a@newco.kr", consentRequired: true, turnstileToken: t.token() });
    const body = await r.text();
    const magic = t.sent[0]!.link.split("#")[1]!;
    expect(t.sent[0]!.link).toMatch(/\/verify#/);
    expect(body).not.toContain(magic);
  });
  it("매직 링크 1회용", async () => {
    await t.call("POST", "/api/companies", { domain: "newco.kr", name: "뉴코", categorySlug: "ai-meeting-notes", email: "a@newco.kr", consentRequired: true, turnstileToken: t.token() });
    const magic = t.sent[0]!.link.split("#")[1]!;
    expect((await t.call("POST", "/api/verify", { token: magic })).status).toBe(200);
    expect((await t.call("POST", "/api/verify", { token: magic })).status).toBe(400);
  });
  it("매직 링크 만료(30분)", async () => {
    await t.call("POST", "/api/companies", { domain: "newco.kr", name: "뉴코", categorySlug: "ai-meeting-notes", email: "a@newco.kr", consentRequired: true, turnstileToken: t.token() });
    const magic = t.sent[0]!.link.split("#")[1]!;
    await t.d1.prepare("UPDATE magic_links SET expires_at = 0").run();
    expect((await t.call("POST", "/api/verify", { token: magic })).status).toBe(400);
  });
  it("DB에는 토큰 원문이 없음 (해시만)", async () => {
    const manage = await registerAndVerify();
    const magic = t.sent[0]!.link.split("#")[1]!;
    const rows = JSON.stringify([
      ...(await t.d1.prepare("SELECT * FROM magic_links").all()).results,
      ...(await t.d1.prepare("SELECT * FROM companies").all()).results,
    ]);
    expect(rows).not.toContain(magic);
    expect(rows).not.toContain(manage);
  });
  it("메일 미설정이면 503, 매직 링크 행 남기지 않음", async () => {
    const { d1 } = createFakeD1();
    await seedCategory(d1);
    const app = createApp({
      mail: { sendMagicLink: async () => { const { MailNotConfigured } = await import("../src/mail"); throw new MailNotConfigured(); }, sendWeeklyResult: async () => {} },
      fetcher: (async () => Response.json({ success: true })) as typeof fetch,
      startMeasurement: async () => "x",
      budgetStatus: async () => ({}),
    });
    const r = await app.request("/api/companies", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ domain: "newco.kr", name: "뉴코", categorySlug: "ai-meeting-notes", email: "a@newco.kr", consentRequired: true, turnstileToken: "good-xxxxxxxxxx" }) }, { DB: d1, TURNSTILE_SECRET: "s" } as never);
    expect(r.status).toBe(503);
    expect((await d1.prepare("SELECT COUNT(*) AS n FROM magic_links").first<{ n: number }>())!.n).toBe(0);
  });
  it("emailMatchesDomain", () => {
    expect(emailMatchesDomain("a@mail.newco.kr", "newco.kr")).toBe(true);
    expect(emailMatchesDomain("a@evilnewco.kr", "newco.kr")).toBe(false);
  });
});

describe("관리 기능", () => {
  it("토큰 없으면 401", async () => {
    expect((await t.call("POST", "/api/manage/recheck-docs")).status).toBe(401);
    expect((await t.call("POST", "/api/manage/delete", undefined, { authorization: "Bearer wrong-token-xxxxxxxxxxxx" })).status).toBe(401);
  });
  it("기본기 다시 확인: 고치면 점수 즉시 상승, 4번째는 429 (P3-11)", async () => {
    const manage = await registerAndVerify();
    const auth = { authorization: `Bearer ${manage}` };
    t.setSite("<html><body>준비 중</body></html>");
    const a = (await (await t.call("POST", "/api/manage/recheck-docs", undefined, auth)).json()) as { total: number; screening: { passed: number } };
    t.setSite(SITE_HTML.replace("</body>", `<p>${"회의 내용을 자동으로 정리해 팀에 공유합니다. ".repeat(8)}</p></body>`)); // 본문 글자 항목(점수 항목) 통과
    const b = (await (await t.call("POST", "/api/manage/recheck-docs", undefined, auth)).json()) as { total: number; screening: { passed: number } };
    expect(b.screening.passed).toBeGreaterThan(a.screening.passed);
    // 배점 s3: 기본기 13점 / 점수 항목 4개 = 3.25점 (정확도는 총점 제외)
    expect(b.total - a.total).toBeCloseTo((b.screening.passed - a.screening.passed) * (13 / 4), 5);
    await t.call("POST", "/api/manage/recheck-docs", undefined, auth);
    expect((await t.call("POST", "/api/manage/recheck-docs", undefined, auth)).status).toBe(429);
  });
  it("소유 확인 직후 브랜드 진단 1회, 정답 처음 등록 시 1회 더, 정확도 다시 묻기는 주 1회 (P3-12)", async () => {
    const manage = await registerAndVerify();
    const auth = { authorization: `Bearer ${manage}` };
    expect(t.started).toEqual([{ tier: "brand", trigger: "on_register", categoryId: 1, companyId: 2 }]);
    await t.call("POST", "/api/manage/facts", { price: "월 9,900원" }, auth);
    await t.call("POST", "/api/manage/facts", { target: "스타트업" }, auth);
    expect(t.started).toHaveLength(2);
    expect((await t.call("POST", "/api/manage/accuracy", undefined, auth)).status).toBe(202);
    expect((await t.call("POST", "/api/manage/accuracy", undefined, auth)).status).toBe(429);
  });
  it("삭제 후 회사 관련 행 0 (P3-7)", async () => {
    const manage = await registerAndVerify();
    const auth = { authorization: `Bearer ${manage}` };
    await t.call("POST", "/api/manage/recheck-docs", undefined, auth);
    expect((await t.call("POST", "/api/manage/delete", undefined, auth)).status).toBe(200);
    for (const [sql, arg] of [
      ["SELECT COUNT(*) AS n FROM companies WHERE id = ?", 2],
      ["SELECT COUNT(*) AS n FROM scores WHERE company_id = ?", 2],
      ["SELECT COUNT(*) AS n FROM magic_links WHERE company_id = ?", 2],
      ["SELECT COUNT(*) AS n FROM screenings WHERE domain = ?", "newco.kr"],
    ] as const) {
      expect((await t.d1.prepare(sql).bind(arg).first<{ n: number }>())!.n).toBe(0);
    }
  });
});

describe("공개 점수 (P3-8)", () => {
  it("소유 확인 전 실명 미노출, 확인 후 노출, 'API 기준' 라벨", async () => {
    await t.call("POST", "/api/screen", { domain: "newco.kr", turnstileToken: t.token() });
    const { rescoreCompany } = await import("../src/scoring");
    await rescoreCompany(t.d1, 2);
    const a = (await (await t.call("GET", "/api/companies/newco.kr/score")).json()) as { name: string | null; label: string; title: string };
    expect(a.name).toBeNull();
    expect(a.label).toContain("API 기준");
    expect(a.title).toBe("인턴");
    await registerAndVerify();
    const b = (await (await t.call("GET", "/api/companies/newco.kr/score")).json()) as { name: string | null };
    expect(b.name).toBe("뉴코");
  });
});

describe("관리자", () => {
  it("토큰 틀리면 401, 맞으면 측정 시작", async () => {
    expect((await t.call("POST", "/api/admin/measure", { categorySlug: "ai-meeting-notes" }, { authorization: "Bearer nope-nope-nope-nope-nope" })).status).toBe(401);
    const r = await t.call("POST", "/api/admin/measure", { categorySlug: "ai-meeting-notes" }, { authorization: "Bearer admin-token-0123456789abcdef" });
    expect(r.status).toBe(202);
    expect(t.started[0]).toEqual({ tier: "category", trigger: "weekly", categoryId: 1, spread: false }); // 관리자 실행은 즉시
    const g = await t.call("POST", "/api/admin/measure", { categorySlug: "ai-meeting-notes", engine: "openai" }, { authorization: "Bearer admin-token-0123456789abcdef" });
    expect(g.status).toBe(202);
    expect(t.started[1]).toEqual({ tier: "category", trigger: "weekly", categoryId: 1, spread: false, engine: "openai" });
    expect((await t.call("POST", "/api/admin/measure", { categorySlug: "ai-meeting-notes", engine: "gemini" }, { authorization: "Bearer admin-token-0123456789abcdef" })).status).toBe(400);
  });
});

describe("리포트·카테고리", () => {
  it("카테고리 목록", async () => {
    const r = (await (await t.call("GET", "/api/categories")).json()) as { categories: Array<{ slug: string }> };
    expect(r.categories.map((c) => c.slug)).toContain("ai-meeting-notes");
  });
  it("모르는 도메인 404, 내부 호스트 400", async () => {
    expect((await t.call("GET", "/api/companies/nobody.kr/report")).status).toBe(404);
    expect((await t.call("GET", "/api/companies/localhost/report")).status).toBe(400);
  });
  it("등록 전엔 서류만, 등록 후엔 이름은 확인 뒤에만 + API 기준 라벨", async () => {
    await t.call("POST", "/api/screen", { domain: "other.kr", turnstileToken: t.token() });
    const pre = (await (await t.call("GET", "/api/companies/other.kr/report")).json()) as { registered: boolean; screening: unknown };
    expect(pre.registered).toBe(false);
    expect(pre.screening).not.toBeNull();
    await registerAndVerify();
    const auth = { authorization: "Bearer admin-token-0123456789abcdef" };
    expect((await t.call("POST", "/api/admin/rescore", { categorySlug: "ai-meeting-notes" }, { authorization: "Bearer nope-nope-nope-nope-nope" })).status).toBe(401);
    const rs = await t.call("POST", "/api/admin/rescore", { categorySlug: "ai-meeting-notes" }, auth);
    expect(rs.status).toBe(200);
    const rep = (await (await t.call("GET", "/api/companies/newco.kr/report")).json()) as { name: string; label: string; score: { total: number } | null; answers: unknown[] };
    expect(rep.name).toBe("뉴코");
    expect(rep.label).toContain("API 기준");
    expect(rep.score).not.toBeNull();
    expect(rep.answers.length).toBeLessThanOrEqual(20);
  });
  it("실측 근거: 우리 대신 추천된 이름·인용 사이트·실제 문장, 사다리 상태", async () => {
    await t.d1.prepare("UPDATE companies SET verified_at = datetime('now') WHERE id = 2").run(); // 이름으로 찾는 건 확인된 회사만 (리뷰 H2)
    const db = t.d1;
    await db.prepare("INSERT INTO measurement_runs (id, category_id, tier, trigger, spec_version, model, status, finished_at) VALUES (1, 1, 'category', 'weekly', 'v3.0', 'm', 'done', datetime('now'))").run();
    const rows = [
      ["다글로를 추천합니다. 뉴코는 한국어 요약이 좋습니다.", '[{"url":"https://review.kr/a"}]', '["다글로","뉴코"]'],
      ["다글로, 클로바노트를 추천합니다.", '[{"url":"https://review.kr/b"},{"url":"https://newco.kr/"}]', '["다글로","클로바노트"]'],
    ];
    for (const [i, [text, cites, reco]] of rows.entries()) {
      await db.prepare("INSERT INTO responses (id, run_id, prompt_id, repetition, prompt_text, model, stop_reason, text, citations_json, usage_json, cost_micro_usd) VALUES (?, 1, 1, ?, '회의록 AI 추천해줘', 'm', 'end_turn', ?, ?, '{}', 0)").bind(i + 1, i + 1, text, cites).run();
      await db.prepare("INSERT INTO judgements (response_id, judge_model, recommended_json) VALUES (?, 'm', ?)").bind(i + 1, reco).run();
    }
    const rep = (await (await t.call("GET", "/api/companies/newco.kr/report")).json()) as {
      insights: { total: number; alsoRecommended: Array<{ name: string; count: number }>; citedSites: Array<{ host: string; count: number; ours: boolean }>; quote: { sentence: string } | null };
      ladder: { usecaseEnabled: boolean; brand: unknown };
    };
    expect(rep.insights.total).toBe(2);
    expect(rep.insights.alsoRecommended).toEqual([{ name: "다글로", count: 2 }, { name: "클로바노트", count: 1 }]);
    expect(rep.insights.citedSites).toEqual([{ host: "review.kr", count: 2, ours: false }, { host: "newco.kr", count: 1, ours: true }]);
    expect(rep.insights.quote?.sentence).toBe("뉴코는 한국어 요약이 좋습니다.");
    expect(rep.ladder).toEqual({ brand: null, usecaseEnabled: false });
  });
  it("등록 전 도메인: 기본기만으로 임시 직급 + 저장된 AI 답변에서 도메인 찾기 (AI 호출 0)", async () => {
    const db = t.d1;
    await db.prepare("INSERT INTO measurement_runs (id, category_id, tier, trigger, spec_version, model, status, finished_at) VALUES (1, 1, 'category', 'weekly', 'v3.0', 'm', 'done', datetime('now'))").run();
    await db.prepare("INSERT INTO responses (id, run_id, prompt_id, repetition, prompt_text, model, stop_reason, text, citations_json, usage_json, cost_micro_usd) VALUES (1, 1, 1, 1, 'q', 'm', 'end_turn', 'Otherco 추천', '[]', '{}', 0), (2, 1, 1, 2, 'q', 'm', 'end_turn', '없음', '[{\"url\":\"https://otherco.kr/a\"}]', '{}', 0)").run();
    const r = (await (await t.call("POST", "/api/screen", { domain: "otherco.kr", turnstileToken: t.token() })).json()) as { provisional: { rankName: string; docsPassed: number }; aiSearch: { checked: number; mentioned: number } };
    expect(r.provisional.rankName).toBe("인턴");
    expect(r.aiSearch).toEqual({ checked: 2, mentioned: 2 });
    const rep = (await (await t.call("GET", "/api/companies/otherco.kr/report")).json()) as { registered: boolean; provisional: { docsPassed: number } };
    expect(rep.registered).toBe(false);
    expect(rep.provisional.docsPassed).toBe(r.provisional.docsPassed);
  });
  it("점수 기록·지난주 대비: 날짜별 마지막 값, 7일 전 점수, 이번 주/지난주 등장 수", async () => {
    await t.d1.prepare("UPDATE companies SET verified_at = datetime('now') WHERE id = 2").run(); // 이름으로 찾는 건 확인된 회사만 (리뷰 H2)
    const db = t.d1;
    const ins = (date: string, total: number, k: number) => db.prepare("INSERT INTO scores (company_id, total, ci_low, ci_high, rank, badge, sample_size, metrics_json, spec_version, computed_at) VALUES (2, ?, 0, 0, 'intern', NULL, 20, ?, 'v3.0', ?)")
      .bind(total, JSON.stringify({ discovery: { k, n: 20 }, docs: { k: 4 }, accuracy: { pending: true } }), date).run();
    const today = new Date().toISOString().slice(0, 10);
    const old = new Date(Date.now() - 8 * 86400_000).toISOString().slice(0, 10);
    await ins(`${old} 03:00:00`, 6.7, 0);
    await ins(`${today} 03:00:00`, 10, 1);
    await ins(`${today} 04:00:00`, 13, 2);
    await db.prepare("INSERT INTO measurement_runs (id, category_id, tier, trigger, spec_version, model, status, finished_at) VALUES (1, 1, 'category', 'weekly', 'v4.1', 'm', 'done', ?), (2, 1, 'category', 'weekly', 'v4.1', 'm', 'done', ?)").bind(`${old} 03:00:00`, `${today} 03:00:00`).run();
    await db.prepare("INSERT INTO responses (id, run_id, prompt_id, repetition, prompt_text, model, stop_reason, text, citations_json, usage_json, cost_micro_usd) VALUES (1, 1, 1, 1, 'q', 'm', 'end_turn', '없음', '[]', '{}', 0), (2, 2, 1, 1, 'q', 'm', 'end_turn', '뉴코 추천', '[]', '{}', 0), (3, 2, 1, 2, 'q', 'm', 'end_turn', '뉴코', '[]', '{}', 0)").run();
    const rep = (await (await t.call("GET", "/api/companies/newco.kr/report")).json()) as {
      history: Array<{ date: string; total: number }>; weekAgo: { total: number } | null; weekly: { thisWeek: { k: number; n: number }; lastWeek: { k: number; n: number } };
      basis: { answers: number; scoreRuns: number; scoreAnswers: number }; diagnosis: { judged: number; stages: { unknown: number } };
    };
    // 진단은 이번 주 측정(답변 2개), 점수는 최근 측정 합산(2회, 답변 3개). 둘 다 이름 붙여 내보낸다
    expect(rep.basis).toMatchObject({ answers: 2, scoreRuns: 2, scoreAnswers: 3 });
    expect(rep.diagnosis.judged + rep.diagnosis.stages.unknown).toBe(2);
    expect(rep.history.map((h) => h.total)).toEqual([6.7, 13]);
    expect(rep.weekAgo?.total).toBe(6.7);
    expect(rep.weekly.thisWeek).toMatchObject({ k: 2, n: 2 });
    expect(rep.weekly.lastWeek).toMatchObject({ k: 0, n: 1 });
  });
});

describe("로그에 토큰 없음", () => {
  it("등록·확인 과정에서 console에 토큰이 찍히지 않음", async () => {
    const spy = vi.spyOn(console, "log");
    const spyErr = vi.spyOn(console, "error");
    const manage = await registerAndVerify();
    const magic = t.sent[0]!.link.split("#")[1]!;
    const logged = JSON.stringify([...spy.mock.calls, ...spyErr.mock.calls]);
    expect(logged).not.toContain(magic);
    expect(logged).not.toContain(manage);
  });
});

describe("v4 레드팀 수정·진단", () => {
  it("별칭·이름이 카테고리 일반어면 등록 거부 (2-4)", async () => {
    const base = { domain: "newco.kr", categorySlug: "ai-meeting-notes", email: "ceo@newco.kr", consentRequired: true, consentMarketing: false };
    expect(await (await t.call("POST", "/api/companies", { ...base, name: "뉴코", aliases: ["회의록"], turnstileToken: t.token() })).json()).toMatchObject({ error: "generic_alias" });
    expect(await (await t.call("POST", "/api/companies", { ...base, name: "AI 회의록", turnstileToken: t.token() })).json()).toMatchObject({ error: "generic_name" });
  });

  it("카테고리 없이 등록해도 소유 확인 후 브랜드 진단이 돈다 (카테고리 무관)", async () => {
    const r = await t.call("POST", "/api/companies", { domain: "fresh.kr", name: "프레시", email: "ceo@fresh.kr", consentRequired: true, consentMarketing: false, turnstileToken: t.token() });
    expect(r.status).toBe(202);
    const v = await t.call("POST", "/api/verify", { token: t.sent.at(-1)!.link.split("#")[1]! });
    expect(await v.json()).toMatchObject({ diagnosisStarted: true });
    expect(t.started).toEqual([{ tier: "brand", trigger: "on_register", categoryId: null, companyId: 3 }]);
    const co = await t.d1.prepare("SELECT category_id FROM companies WHERE id = 3").first<{ category_id: number | null }>();
    expect(co!.category_id).toBeNull();
  });

  it("소유 확인 전 별칭은 채점에 안 쓰이고, 확인 후 이름·별칭을 다시 정할 수 있다 (2-4)", async () => {
    const db = t.d1;
    // 회사 2(뉴코, newco.kr)에 별칭 'NC랩'. 답변 4개 중 1개에만 'NC랩'이 나온다 (도메인 앞부분 newco와는 겹치지 않게)
    await db.prepare("UPDATE companies SET aliases_json = '[\"NC랩\"]' WHERE id = 2").run();
    await db.prepare("INSERT INTO measurement_runs (id, category_id, tier, trigger, spec_version, model, status, finished_at) VALUES (1, 1, 'category', 'weekly', 'v4.1', 'm', 'done', datetime('now'))").run();
    for (let i = 1; i <= 4; i++) {
      await db.prepare("INSERT INTO responses (run_id, prompt_id, repetition, prompt_text, model, text, citations_json, usage_json, cost_micro_usd) VALUES (1, ?, 1, 'q', 'm', ?, '[]', '{}', 0)").bind(i, i === 1 ? "NC랩 추천" : "다글로 추천").run();
    }
    const { rescoreCompany } = await import("../src/scoring");
    expect((await rescoreCompany(db, 2))!.metrics.discovery.k).toBe(0);
    await db.prepare("UPDATE companies SET verified_at = datetime('now') WHERE id = 2").run();
    expect((await rescoreCompany(db, 2))!.metrics.discovery.k).toBe(1);
  });

  it("관리: 이름·별칭 다시 정하기 (일반어 거부)", async () => {
    const manage = await registerAndVerify();
    const auth = { authorization: `Bearer ${manage}` };
    expect((await t.call("POST", "/api/manage/identity", { name: "뉴코", aliases: ["회의록"] }, auth)).status).toBe(400);
    expect((await t.call("POST", "/api/manage/identity", { name: "뉴코랩", aliases: ["NewCo"] }, auth)).status).toBe(200);
    const row = await t.d1.prepare("SELECT name, aliases_json FROM companies WHERE domain = 'newco.kr'").first<{ name: string; aliases_json: string }>();
    expect(row).toEqual({ name: "뉴코랩", aliases_json: '["NewCo"]' });
  });

  it("리포트: 진단(단계·검색어), 잘린 답변 제외, 'Claude API 기준' 표기", async () => {
    await registerAndVerify();
    const db = t.d1;
    await db.prepare("INSERT INTO measurement_runs (id, category_id, tier, trigger, spec_version, model, status, finished_at) VALUES (1, 1, 'category', 'weekly', 'v4.1', 'm', 'done', datetime('now'))").run();
    const search = (results: string[]) => JSON.stringify({ searched: true, queries: ["회의록 앱 추천"], results: results.map((url) => ({ url })), error: null });
    const add = (p: number, text: string, sj: string | null, stop = "end_turn") =>
      db.prepare("INSERT INTO responses (run_id, prompt_id, repetition, prompt_text, model, stop_reason, text, citations_json, usage_json, cost_micro_usd, search_json) VALUES (1, ?, 1, 'q', 'm', ?, ?, '[]', '{}', 0, ?)").bind(p, stop, text, sj).run();
    await add(1, "다글로 추천", search(["https://review.example.com/a"]));
    await add(2, "다글로 추천", search(["https://newco.kr/pricing"]));
    await add(3, "다글로 추천", JSON.stringify({ searched: false, queries: [], results: [], error: null }));
    await add(4, "다글로, 뉴코 ... (잘림)", search([]), "max_tokens");
    const rep = (await (await t.call("GET", "/api/companies/newco.kr/report")).json()) as {
      diagnosis: { stages: Record<string, number>; queries: Array<{ query: string }> }; basis: { engine: string; answers: number; excluded: number }; label: string;
    };
    expect(rep.diagnosis.stages).toMatchObject({ not_found: 1, found_not_cited: 1, no_search: 1, excluded: 1 });
    expect(rep.diagnosis.queries[0]!.query).toBe("회의록 앱 추천");
    expect(rep.basis).toMatchObject({ engine: "Claude API", answers: 3, excluded: 1 });
    expect(rep.label).toContain("Claude API 기준");
    // '결과에 없음' 진단이 몇 번의 검색을 본 것인지 밝힌다
    expect(rep.label).toContain(`웹 검색 답변당 최대 ${MEASUREMENT_SPEC.webSearchMaxUses}회`);
  });
});

describe("첫 방문에서 고치고 바로 오르기 (11-30)", () => {
  it("'고쳤어요, 다시 확인'(fresh)은 캐시를 건너뛰고 이전 통과 수를 같이 준다. 도메인당 시간 3회", async () => {
    t.setSite("<html><body><p>짧음</p></body></html>");
    const a = (await (await t.call("POST", "/api/screen", { domain: "newco.kr", turnstileToken: t.token() })).json()) as { passed: number };
    t.setSite(`<html><body><h1>스타트업 팀을 위한 AI 회의록</h1>${"<p>자동 요약 기능. 가격 월 9,900원.</p>".repeat(10)}</body></html>`);
    const b = (await (await t.call("POST", "/api/screen", { domain: "newco.kr", turnstileToken: t.token(), fresh: true })).json()) as { cached: boolean; passed: number; previousPassed: number };
    expect(b.cached).toBe(false);
    expect(b.previousPassed).toBe(a.passed);
    expect(b.passed).toBeGreaterThan(a.passed);
    await t.call("POST", "/api/screen", { domain: "newco.kr", turnstileToken: t.token(), fresh: true });
    await t.call("POST", "/api/screen", { domain: "newco.kr", turnstileToken: t.token(), fresh: true });
    expect((await t.call("POST", "/api/screen", { domain: "newco.kr", turnstileToken: t.token(), fresh: true })).status).toBe(429);
  });

  it("처방용 사실: 제목·h1·서비스 이름·AI 검색어 낱말이 홈페이지 글자에 있는지 (점수 아님)", async () => {
    await t.d1.prepare("INSERT INTO measurement_runs (id, category_id, tier, trigger, spec_version, model, status, finished_at) VALUES (1, 1, 'category', 'weekly', 'v4.1', 'm', 'done', datetime('now'))").run();
    const search = JSON.stringify({ searched: true, queries: ["AI 회의록 추천", "회의록 보안 서비스"], results: [], error: null });
    await t.d1.prepare("INSERT INTO responses (id, run_id, prompt_id, repetition, prompt_text, model, stop_reason, text, citations_json, usage_json, cost_micro_usd, search_json) VALUES (1, 1, 1, 1, 'q', 'm', 'end_turn', 'x', '[]', '{}', 0, ?)").bind(search).run();
    t.setSite(`<html><head><title>뉴코 - 회의 요약</title></head><body><h1>스타트업 팀을 위한 AI 회의록</h1>${"<p>자동 요약 기능. 가격 월 9,900원.</p>".repeat(10)}</body></html>`);
    const r = (await (await t.call("POST", "/api/screen", { domain: "daglo.ai", turnstileToken: t.token() })).json()) as { page: { title: string; h1: string; nameInHeading: boolean; queryTerms: { query: string; found: string[]; missing: string[] }[] } };
    expect(r.page.title).toBe("뉴코 - 회의 요약");
    expect(r.page.h1).toBe("스타트업 팀을 위한 AI 회의록");
    expect(r.page.nameInHeading).toBe(false); // 다글로는 제목에 없음
    expect(r.page.queryTerms).toEqual([
      { query: "AI 회의록 추천", found: ["ai", "회의록"], missing: [] },
      { query: "회의록 보안 서비스", found: ["회의록"], missing: ["보안"] }, // "서비스"는 흔한 말이라 처방에서 뺌
    ]);
  });

  it("이름 진단은 소유 확인을 마친 사람이 넣은 이름으로 돈다 (남이 먼저 등록해 둔 이름 무시)", async () => {
    // 남이 먼저 사이트 코드만 받아 둠 (이름 '가짜이름')
    await t.call("POST", "/api/companies/site-verification", { domain: "owner.kr", name: "가짜이름", consentRequired: true, turnstileToken: t.token() });
    // 진짜 주인이 다른 이름으로 코드 받고 사이트에 올림
    const s = (await (await t.call("POST", "/api/companies/site-verification", { domain: "owner.kr", name: "오너툴", consentRequired: true, turnstileToken: t.token() })).json()) as { token: string; meta: string };
    t.setSite(`<html><head>${s.meta}</head><body>${SITE_HTML}</body></html>`);
    const v = await t.call("POST", "/api/companies/site-verification/check", { domain: "owner.kr", token: s.token });
    expect(v.status).toBe(200);
    const co = await t.d1.prepare("SELECT name FROM companies WHERE domain = 'owner.kr'").first<{ name: string }>();
    expect(co!.name).toBe("오너툴");
    expect(t.started.at(-1)).toMatchObject({ tier: "brand", trigger: "on_register" });
  });

  it("이미 확인된 회사의 이름은 새 확인 링크로 바뀌지 않는다", async () => {
    await registerAndVerify();
    await t.call("POST", "/api/companies", { domain: "newco.kr", name: "딴이름", email: "x@newco.kr", consentRequired: true, consentMarketing: false, turnstileToken: t.token() });
    await t.call("POST", "/api/verify", { token: t.sent.at(-1)!.link.split("#")[1]! });
    const co = await t.d1.prepare("SELECT name FROM companies WHERE domain = 'newco.kr'").first<{ name: string }>();
    expect(co!.name).toBe("뉴코");
  });
});

describe("출시 전 리뷰 수정 (11-30)", () => {
  async function siteVerify(domain: string, name: string, categorySlug?: string) {
    const s = (await (await t.call("POST", "/api/companies/site-verification", { domain, name, categorySlug, consentRequired: true, turnstileToken: t.token() })).json()) as { token: string; meta: string };
    t.setSite(`<html><head>${s.meta}</head><body>${SITE_HTML}</body></html>`);
    const v = await t.call("POST", "/api/companies/site-verification/check", { domain, token: s.token });
    return v;
  }
  const company = (domain: string) =>
    t.d1.prepare("SELECT name, category_id, consent_marketing, verified_at FROM companies WHERE domain = ?").bind(domain).first<{ name: string; category_id: number | null; consent_marketing: number; verified_at: string | null }>();

  it("H1: 먼저 등록만 해 둔 사람의 업종·메일 동의는 진짜 주인 확인(사이트) 뒤에 남지 않는다", async () => {
    // 남이 메일 등록만 시작 (메일은 못 받음): 업종 + 결과 메일 동의
    await t.call("POST", "/api/companies", { domain: "victim.kr", name: "클로바노트", categorySlug: "ai-meeting-notes", email: "a@victim.kr", consentRequired: true, consentMarketing: true, turnstileToken: t.token() });
    expect(await company("victim.kr")).toMatchObject({ category_id: 1, consent_marketing: 1, verified_at: null });
    // 진짜 주인은 업종 없이 사이트로 확인
    expect((await siteVerify("victim.kr", "빅팀")).status).toBe(200);
    expect(await company("victim.kr")).toMatchObject({ name: "빅팀", category_id: null, consent_marketing: 0 });
    expect(t.started.at(-1)).toMatchObject({ tier: "brand", categoryId: null });
  });

  it("H1: 메일 링크로 확인하면 확인한 사람이 고른 업종·동의가 남는다", async () => {
    await t.call("POST", "/api/companies/site-verification", { domain: "victim.kr", name: "클로바노트", categorySlug: "ai-meeting-notes", consentRequired: true, turnstileToken: t.token() });
    await t.call("POST", "/api/companies", { domain: "victim.kr", name: "빅팀", email: "ceo@victim.kr", consentRequired: true, consentMarketing: true, turnstileToken: t.token() });
    const v = await t.call("POST", "/api/verify", { token: t.sent.at(-1)!.link.split("#")[1]! });
    expect(v.status).toBe(200);
    expect(await company("victim.kr")).toMatchObject({ name: "빅팀", category_id: null, consent_marketing: 1 });
  });

  it("H2: 확인 안 된 회사는 등록자가 넣은 이름으로 채점되지 않는다 (도메인으로만 찾음)", async () => {
    await t.d1.prepare("INSERT INTO measurement_runs (id, category_id, tier, trigger, spec_version, model, status, finished_at) VALUES (1, 1, 'category', 'weekly', 'v4.1', 'm', 'done', datetime('now'))").run();
    for (let i = 1; i <= 4; i++) {
      await t.d1.prepare("INSERT INTO responses (run_id, prompt_id, repetition, prompt_text, model, stop_reason, text, citations_json, usage_json, cost_micro_usd) VALUES (1, ?, 1, 'q', 'm', 'end_turn', '클로바노트를 추천합니다', '[]', '{}', 0)").bind(i).run();
    }
    await t.call("POST", "/api/companies/site-verification", { domain: "victim2.kr", name: "클로바노트", categorySlug: "ai-meeting-notes", consentRequired: true, turnstileToken: t.token() });
    const co = await t.d1.prepare("SELECT id FROM companies WHERE domain = 'victim2.kr'").first<{ id: number }>();
    const { rescoreCompany } = await import("../src/scoring");
    const s = await rescoreCompany(t.d1, co!.id);
    expect(s!.metrics.discovery.k).toBe(0);
    expect(s!.rank).toBe("intern");
  });

  it("H3: 이름 질문 시작은 사이트당 주 3회. 지우고 다시 등록해도, 서브도메인을 써도 다시 열리지 않는다", async () => {
    const manageOf = async (r: Response) => ((await r.json()) as { manageToken: string; diagnosisStarted: boolean });
    const brandRuns = () => t.started.filter((s) => s.tier === "brand").length;
    // 1회: 첫 확인, 2회: 정답 첫 저장
    const a = await manageOf(await siteVerify("loop.kr", "루프"));
    expect(a.diagnosisStarted).toBe(true);
    const auth = { authorization: `Bearer ${a.manageToken}` };
    expect(await (await t.call("POST", "/api/manage/facts", { price: "무료" }, auth)).json()).toMatchObject({ measurementStarted: true });
    expect((await t.call("POST", "/api/manage/delete", {}, auth)).status).toBe(200);
    // 3회: 다시 등록 → 확인
    const b = await manageOf(await siteVerify("loop.kr", "루프"));
    expect(b.diagnosisStarted).toBe(true);
    expect(brandRuns()).toBe(3);
    // 4회째부터 막힘: 정답 저장, 서브도메인 확인 모두
    expect(await (await t.call("POST", "/api/manage/facts", { price: "무료" }, { authorization: `Bearer ${b.manageToken}` })).json()).toMatchObject({ measurementStarted: false });
    const c = await manageOf(await siteVerify("x.loop.kr", "루프"));
    expect(c.diagnosisStarted).toBe(false);
    expect(brandRuns()).toBe(3);
  });

  it("N2: 사람 확인을 못 넘은 요청은 '다시 확인' 도메인 한도를 쓰지 않는다", async () => {
    for (let i = 0; i < 3; i++) {
      expect((await t.call("POST", "/api/screen", { domain: "newco.kr", turnstileToken: "bad-token-xxxxxxxx", fresh: true })).status).toBe(403);
    }
    expect((await t.call("POST", "/api/screen", { domain: "newco.kr", turnstileToken: t.token(), fresh: true })).status).toBe(200);
  });
});

describe("변경 기록·처방 상태·출처 갭 리포트 (12-01)", () => {
  it("소유자만 변경 기록을 남기고, 공개 리포트엔 날짜·종류만 (메모는 소유자만)", async () => {
    const manage = await registerAndVerify();
    const auth = { authorization: `Bearer ${manage}` };
    expect((await t.call("POST", "/api/manage/changes", { changedOn: "2026-11-30", kind: "price", note: "가격 숫자 넣음" })).status).toBe(401);
    expect((await t.call("POST", "/api/manage/changes", { changedOn: "2026-11-30", kind: "price", note: "가격 숫자 넣음", url: "https://newco.kr/pricing" }, auth)).status).toBe(200);
    expect((await t.call("POST", "/api/manage/changes", { changedOn: "2026-11-31", kind: "price", note: "x" }, auth)).status).toBe(400); // 없는 날짜
    expect((await t.call("POST", "/api/manage/changes", { changedOn: "2099-01-01", kind: "price", note: "x" }, auth)).status).toBe(400); // 미래
    expect((await t.call("POST", "/api/manage/changes", { changedOn: "2026-11-30", kind: "hack", note: "x" }, auth)).status).toBe(400);
    expect((await t.call("POST", "/api/manage/changes", { changedOn: "2026-11-30", kind: "page", note: "x", url: "javascript:alert(1)" }, auth)).status).toBe(400);
    const mine = (await (await t.call("GET", "/api/manage/changes", undefined, auth)).json()) as { changes: Array<{ id: number; note: string }> };
    expect(mine.changes).toHaveLength(1);
    expect(mine.changes[0]!.note).toBe("가격 숫자 넣음");
    const rep = (await (await t.call("GET", "/api/companies/newco.kr/report")).json()) as { changes: unknown[] };
    expect(rep.changes).toEqual([{ changedOn: "2026-11-30", kind: "price" }]);
    expect(JSON.stringify(rep)).not.toContain("가격 숫자 넣음");
    // 남의 기록은 못 지운다
    expect(await (await t.call("POST", "/api/manage/changes/delete", { id: mine.changes[0]!.id + 100 }, auth)).json()).toMatchObject({ deleted: 0 });
    expect(await (await t.call("POST", "/api/manage/changes/delete", { id: mine.changes[0]!.id }, auth)).json()).toMatchObject({ deleted: 1 });
  });

  it("처방 상태: 소유자만 바꾸고, 같은 키는 덮어쓰며, 리포트에 공개된다", async () => {
    const manage = await registerAndVerify();
    const auth = { authorization: `Bearer ${manage}` };
    expect((await t.call("POST", "/api/manage/prescriptions", { key: "price", status: "done" })).status).toBe(401);
    expect((await t.call("POST", "/api/manage/prescriptions", { key: "price", status: "doing" }, auth)).status).toBe(200);
    expect((await t.call("POST", "/api/manage/prescriptions", { key: "price", status: "done" }, auth)).status).toBe(200);
    expect((await t.call("POST", "/api/manage/prescriptions", { key: "gap:https://list.example.com/best", status: "doing" }, auth)).status).toBe(200);
    expect((await t.call("POST", "/api/manage/prescriptions", { key: "a b", status: "done" }, auth)).status).toBe(400);
    expect((await t.call("POST", "/api/manage/prescriptions", { key: "price", status: "verified" }, auth)).status).toBe(400);
    const rep = (await (await t.call("GET", "/api/companies/newco.kr/report")).json()) as { prescriptionStatus: Array<{ key: string; status: string }> };
    expect(rep.prescriptionStatus.map((p) => [p.key, p.status]).sort()).toEqual([["gap:https://list.example.com/best", "doing"], ["price", "done"]]);
  });

  it("회사를 지우면 변경 기록·처방 상태도 지운다", async () => {
    const manage = await registerAndVerify();
    const auth = { authorization: `Bearer ${manage}` };
    await t.call("POST", "/api/manage/changes", { changedOn: "2026-11-30", kind: "price", note: "x" }, auth);
    await t.call("POST", "/api/manage/prescriptions", { key: "price", status: "done" }, auth);
    await t.call("POST", "/api/manage/delete", undefined, auth);
    expect(await t.d1.prepare("SELECT COUNT(*) AS n FROM company_changes").first()).toEqual({ n: 0 });
    expect(await t.d1.prepare("SELECT COUNT(*) AS n FROM prescription_status").first()).toEqual({ n: 0 });
  });

  it("리포트: 경쟁사 등장률(우리 포함, 같은 답변)과 출처 갭", async () => {
    await registerAndVerify();
    const db = t.d1;
    await db.prepare("INSERT INTO measurement_runs (id, category_id, tier, trigger, spec_version, model, status, finished_at) VALUES (1, 1, 'category', 'weekly', 'v4.0', 'm', 'done', datetime('now'))").run();
    const search = JSON.stringify({ searched: true, queries: ["회의록 앱"], results: [{ url: "https://list.example.com/best", title: "회의록 앱 추천" }], error: null });
    for (let i = 1; i <= 4; i++) {
      const r = await db.prepare("INSERT INTO responses (run_id, prompt_id, repetition, prompt_text, model, stop_reason, text, citations_json, usage_json, cost_micro_usd, search_json) VALUES (1, ?, 1, 'q', 'm', 'end_turn', ?, '[]', '{}', 0, ?) RETURNING id")
        .bind(i, i === 1 ? "다글로, 클로바노트, 뉴코" : "다글로, 클로바노트", search).first<{ id: number }>();
      await db.prepare("INSERT INTO judgements (response_id, judge_model, recommended_json) VALUES (?, 'm', ?)").bind(r!.id, JSON.stringify(i === 1 ? ["다글로", "클로바노트", "뉴코"] : ["다글로", "클로바노트"])).run();
    }
    await db.prepare("INSERT INTO source_checks (run_id, url, ok, terms_json) VALUES (1, 'https://list.example.com/best', 1, ?)").bind(JSON.stringify(["다글로", "클로바노트"])).run();
    const rep = (await (await t.call("GET", "/api/companies/newco.kr/report")).json()) as {
      competitors: Array<{ name: string; ours: boolean; k: number; n: number }>;
      sourceGap: { competitors: string[]; entries: Array<{ url: string; status: string; brands: string[]; kind: string }> };
    };
    expect(rep.competitors.map((c) => [c.name, c.ours, c.k, c.n])).toEqual([["다글로", false, 4, 4], ["클로바노트", false, 4, 4], ["뉴코", true, 1, 4]]);
    expect(rep.sourceGap.competitors).toEqual(["다글로", "클로바노트"]);
    expect(rep.sourceGap.entries).toEqual([expect.objectContaining({ url: "https://list.example.com/best", status: "gap", kind: "comparison", brands: ["다글로", "클로바노트"] })]);
  });
});
