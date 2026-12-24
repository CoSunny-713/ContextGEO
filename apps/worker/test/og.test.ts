import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { injectMeta } from "../src/og";
import { createFakeD1 } from "./fake-d1";
import { seedCategory } from "./seed";

const INDEX = "<!doctype html><html><head><title>Context GEO</title></head><body><div id=root></div></body></html>";
let d1: D1Database;
const app = createApp({ mail: { sendMagicLink: async () => {}, sendWeeklyResult: async () => {} }, fetcher: fetch, startMeasurement: async () => "x", budgetStatus: async () => ({}) });
const env = () => ({ DB: d1, HASH_SALT: "x", ASSETS: { fetch: async () => new Response(INDEX) } }) as never;
const get = (path: string) => app.request(`https://contextgeo.app${path}`, {}, env());

beforeEach(async () => {
  d1 = createFakeD1().d1;
  await seedCategory(d1);
});

describe("링크 미리보기 (OG)", () => {
  it("meta 값은 이스케이프", () => {
    const out = injectMeta(INDEX, { title: `a"<b>`, description: "d", url: "u", image: "i" });
    expect(out).toContain("<title>a&quot;&lt;b&gt;</title>");
    expect(out).toContain(`property="og:title" content="a&quot;&lt;b&gt;"`);
    expect(out).not.toContain("<b>");
  });
  it("측정 전 회사: 소유 확인 전이면 이름 대신 도메인, 일반 문구", async () => {
    const html = await (await get("/c/newco.kr")).text();
    expect(html).toContain("<title>newco.kr · AI 회사 직급</title>");
    expect(html).not.toContain("뉴코");
    expect(html).toContain('content="https://contextgeo.app/og.png"');
  });
  it("측정된 회사: 직급과 '20번 중 k번'", async () => {
    await d1.prepare("UPDATE companies SET verified_at = datetime('now') WHERE id = 2").run();
    await d1.prepare("INSERT INTO scores (company_id, total, ci_low, ci_high, rank, badge, sample_size, metrics_json, spec_version) VALUES (2, 54, 40, 65, 'manager', NULL, 20, ?, 'v3.0')")
      .bind(JSON.stringify({ discovery: { k: 7, n: 20 } })).run();
    const r = await get("/c/newco.kr");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    const html = await r.text();
    expect(html).toContain("<title>뉴코 · AI 회사 직급 과장</title>");
    expect(html).toContain("AI에게 ‘AI 회의록’ 서비스를 20번 물었더니 7번 나왔습니다");
  });
  it("상세 화면 주소를 바로 열거나 새로고침해도 같은 페이지가 나온다", async () => {
    const r = await get("/c/newco.kr/detail");
    expect(r.status).toBe(200);
    expect(await r.text()).toContain("<title>newco.kr · AI 회사 직급</title>");
  });
  it("잘못된 도메인이면 meta 없이 원래 페이지", async () => {
    expect(await (await get("/c/localhost")).text()).toBe(INDEX);
  });
});
