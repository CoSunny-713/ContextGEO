import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { parsePageInput } from "../src/readiness";
import { createFakeD1 } from "./fake-d1";

const filler = "<p>천연 재료로 만든 비누 설명입니다.</p>".repeat(60);
const PRODUCT = `<html><body>${filler}<b>18,000원</b><p>배송비 3,000원, 결제 후 2일 이내 출고</p><p>수령 후 7일 이내 반품 가능</p><p>후기 12</p><a href="https://pf.kakao.com/_abc">상담</a></body></html>`;
const HOME = `<html><body><h1>비누 가게</h1><a href="/product/soap/12/">비누</a></body></html>`;

type Route = (u: URL) => Response | undefined;
function setup(route: Route) {
  const { d1 } = createFakeD1();
  const seen: string[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(String(input));
    if (u.hostname === "challenges.cloudflare.com") return Response.json({ success: ((init!.body as FormData).get("response") as string).startsWith("good") });
    seen.push(u.href);
    return route(u) ?? new Response("없음", { status: 404 });
  }) as typeof fetch;
  const app = createApp({
    mail: { sendMagicLink: async () => {}, sendWeeklyResult: async () => {} }, fetcher,
    startMeasurement: async () => { throw new Error("AI 측정을 부르면 안 된다"); }, budgetStatus: async () => ({}),
  });
  const env = { DB: d1, TURNSTILE_SECRET: "s", ADMIN_TOKEN: "admin-token-0123456789abcdef", HASH_SALT: "salt", SELF_DOMAIN: "contextgeo.app" };
  let n = 0;
  const post = async (url: unknown, extra: Record<string, unknown> = {}) => {
    const r = await app.request("/api/readiness", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.7" }, body: JSON.stringify({ url, kind: "shop", turnstileToken: `good-token-${n++}-xxxxxxxx`, ...extra }) }, env as never);
    return { status: r.status, json: (await r.json()) as any };
  };
  return { post, seen };
}
const shop: Route = (u) => u.pathname === "/" ? new Response(HOME) : u.pathname === "/product/soap/12/" ? new Response(PRODUCT) : undefined;
const statusOf = (j: any) => Object.fromEntries(j.items.map((i: any) => [i.id, i.status]));

describe("parsePageInput", () => {
  it("주소에서 도메인과 경로를 나눈다", () => {
    expect(parsePageInput("https://www.shop.kr/product/1?a=2#x")).toEqual({ ok: true, domain: "shop.kr", www: true, path: "/product/1?a=2" });
    expect(parsePageInput(" shop.kr ")).toEqual({ ok: true, domain: "shop.kr", www: false, path: "/" });
  });
  it.each(["http://127.0.0.1/a", "http://localhost/", "https://u:p@shop.kr/", "shop.kr:8080/a", "javascript:alert(1)", "file:///etc/passwd", "", 3, "http://[::1]/", "contextgeo.app/x"])("거부: %s", (v) => expect(parsePageInput(v, "contextgeo.app").ok).toBe(false));
});

describe("POST /api/readiness", () => {
  let s: ReturnType<typeof setup>;
  beforeEach(() => (s = setup(shop)));

  it("첫 화면 주소를 넣으면 상품 페이지를 찾아 읽고 어느 페이지인지 알려 준다", async () => {
    const { status, json } = await s.post("shop.kr");
    expect(status).toBe(200);
    expect(json.page).toEqual({ url: "https://shop.kr/product/soap/12/", from: "found" });
    expect(statusOf(json)).toEqual({ bots: "pass", body: "pass", price: "pass", shipping: "pass", refund: "pass", reviews: "pass", structured: "fail" });
    expect(json.signals).toEqual({ platform: null, kakaoChannel: true, poppy: "none" });
  });
  it("상품 주소를 직접 넣으면 그 페이지만 읽는다", async () => {
    const { json } = await s.post("https://shop.kr/product/soap/12/");
    expect(json.page.from).toBe("input");
    expect(s.seen).not.toContain("https://shop.kr/");
  });
  it("상품 페이지를 못 찾으면 첫 화면을 읽었다고 밝힌다", async () => {
    s = setup((u) => (u.pathname === "/" ? new Response("<p>안녕</p>") : undefined));
    expect((await s.post("shop.kr")).json.page).toEqual({ url: "https://shop.kr/", from: "home" });
  });
  it("robots.txt가 우리 점검기를 막으면 페이지를 읽지 않고 모름으로 둔다", async () => {
    s = setup((u) => (u.pathname === "/robots.txt" ? new Response("User-agent: *\nDisallow: /") : shop(u)));
    const { json } = await s.post("shop.kr");
    expect(json.fetchError).toBe("robots");
    expect(statusOf(json)).toMatchObject({ bots: "fail", price: "unknown", shipping: "unknown" });
    expect(s.seen).toEqual(["https://shop.kr/robots.txt"]);
  });
  it("찾은 상품 경로만 막혀 있어도 그 페이지는 읽지 않는다", async () => {
    s = setup((u) => (u.pathname === "/robots.txt" ? new Response("User-agent: *\nDisallow: /product/") : shop(u)));
    const { json } = await s.post("shop.kr");
    expect(json.fetchError).toBe("robots");
    expect(s.seen).not.toContain("https://shop.kr/product/soap/12/");
  });
  it("페이지가 오류면 '없음'이 아니라 모름", async () => {
    s = setup((u) => (u.pathname === "/robots.txt" ? undefined : new Response("x", { status: 503 })));
    const { json } = await s.post("shop.kr");
    expect(json.fetchError).toBe("http_503");
    expect(statusOf(json).price).toBe("unknown");
    expect(json.signals).toEqual({ platform: null, kakaoChannel: null, poppy: "unknown" });
  });
  it("www만 열리는 가게도 읽는다", async () => {
    s = setup((u) => { if (u.hostname === "shop.kr") throw new TypeError("dns"); return shop(u); });
    expect((await s.post("https://www.shop.kr/")).json.page.url).toBe("https://www.shop.kr/product/soap/12/");
  });
  it("poppy.json을 준 호스트와 비교한다", async () => {
    s = setup((u) => (u.pathname === "/.well-known/poppy.json" ? Response.json({ protocol_version: "1.0", organization: { name: "비누", domain: "shop.kr" }, web: {} }) : shop(u)));
    expect((await s.post("shop.kr")).json.signals.poppy).toBe("ok");
  });
  it("다른 사이트로 넘기면 따라가지 않는다", async () => {
    s = setup((u) => (u.pathname === "/" ? new Response(null, { status: 302, headers: { location: "https://evil.com/" } }) : undefined));
    expect((await s.post("shop.kr")).json.fetchError).toBe("redirect_offsite");
    expect(s.seen.some((x) => x.includes("evil"))).toBe(false);
  });
  it("입력과 사람 확인을 검사한다", async () => {
    expect((await s.post("http://127.0.0.1/")).status).toBe(400);
    expect((await s.post("shop.kr", { kind: "x" })).status).toBe(400);
    expect((await s.post("shop.kr", { turnstileToken: "bad" })).status).toBe(403);
    expect(s.seen).toEqual([]);
  });
  it("같은 사이트는 한 시간에 10번까지 (남의 사이트를 두드리는 데 쓰이지 않게)", async () => {
    for (let i = 0; i < 10; i++) expect((await s.post("shop.kr")).status).toBe(200);
    expect((await s.post("m.shop.kr")).status).toBe(429);
  });
});
