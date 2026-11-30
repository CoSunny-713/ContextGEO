import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { metaHasToken } from "../src/siteverify";
import { createFakeD1 } from "./fake-d1";
import { seedCategory } from "./seed";

let site: { home: string; file: string | null };
let d1: D1Database;
let app: ReturnType<typeof createApp>;
let n = 0;
const env = () => ({ DB: d1, TURNSTILE_SECRET: "s", HASH_SALT: "x" }) as never;
const call = (path: string, body: unknown) =>
  app.request(path, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.1" }, body: JSON.stringify(body) }, env());

beforeEach(async () => {
  d1 = createFakeD1().d1;
  await seedCategory(d1);
  site = { home: "<html><head></head><body>hi</body></html>", file: null };
  app = createApp({
    mail: { sendMagicLink: async () => {}, sendWeeklyResult: async () => {} },
    fetcher: (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("https://challenges.cloudflare.com/")) return Response.json({ success: true });
      if (url.endsWith("/.well-known/contextgeo-verification.txt")) return site.file === null ? new Response("nf", { status: 404 }) : new Response(site.file);
      return new Response(site.home);
    }) as typeof fetch,
    startMeasurement: async () => "x",
    budgetStatus: async () => ({}),
  });
});

async function start(domain = "solo.dev") {
  const r = await call("/api/companies/site-verification", { domain, name: "솔로", categorySlug: "ai-meeting-notes", consentRequired: true, turnstileToken: `tok-${n++}-xxxxxxxx` });
  expect(r.status).toBe(201);
  return (await r.json()) as { token: string; meta: string };
}

describe("사이트 토큰 소유 확인", () => {
  it("이메일 없이: meta 태그를 올리면 관리 토큰 발급", async () => {
    const { token, meta } = await start();
    expect((await call("/api/companies/site-verification/check", { domain: "solo.dev", token })).status).toBe(409);
    site.home = `<html><head>${meta}</head><body>hi</body></html>`;
    const r = await call("/api/companies/site-verification/check", { domain: "solo.dev", token });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ method: "meta" });
    const co = await d1.prepare("SELECT verified_at, owner_email FROM companies WHERE domain = 'solo.dev'").first<{ verified_at: string | null; owner_email: string | null }>();
    expect(co!.verified_at).not.toBeNull();
    expect(co!.owner_email).toBeNull();
  });
  it("/.well-known 파일로도 확인", async () => {
    const { token } = await start();
    site.file = `${token}\n`;
    const r = await call("/api/companies/site-verification/check", { domain: "solo.dev", token });
    expect(await r.json()).toMatchObject({ method: "file" });
  });
  it("토큰은 1회용, 다른 도메인에 쓸 수 없음", async () => {
    const { token, meta } = await start();
    site.home = meta;
    expect((await call("/api/companies/site-verification/check", { domain: "other.dev", token })).status).toBe(400);
    expect((await call("/api/companies/site-verification/check", { domain: "solo.dev", token })).status).toBe(200);
    expect((await call("/api/companies/site-verification/check", { domain: "solo.dev", token })).status).toBe(400);
  });
  it("만료된 토큰 거부, DB엔 해시만", async () => {
    const { token, meta } = await start();
    site.home = meta;
    const rows = JSON.stringify((await d1.prepare("SELECT * FROM site_challenges").all()).results);
    expect(rows).not.toContain(token);
    await d1.prepare("UPDATE site_challenges SET expires_at = 0").run();
    expect((await call("/api/companies/site-verification/check", { domain: "solo.dev", token })).status).toBe(400);
  });
  it("도메인당 시간 10회 제한", async () => {
    const { token } = await start();
    for (let i = 0; i < 10; i++) await call("/api/companies/site-verification/check", { domain: "solo.dev", token });
    expect((await call("/api/companies/site-verification/check", { domain: "solo.dev", token })).status).toBe(429);
  });
  it("meta 파싱: 다른 이름·부분 일치는 불인정", () => {
    expect(metaHasToken('<meta name="contextgeo-verification" content="cgv-abc">', "cgv-abc")).toBe(true);
    expect(metaHasToken('<meta name="other" content="cgv-abc">', "cgv-abc")).toBe(false);
    expect(metaHasToken('<meta name="contextgeo-verification" content="cgv-abcd">', "cgv-abc")).toBe(false);
  });
});
