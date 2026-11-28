import { describe, expect, it } from "vitest";
import { normalizeDomainInput, safeFetch } from "../src/fetcher";

describe("normalizeDomainInput (SSRF 입력 차단, P3-1)", () => {
  it.each([
    ["Example.COM", "example.com"],
    ["https://www.example.com/pricing?x=1", "example.com"],
    ["example.com/", "example.com"],
    ["한글도메인.kr", "xn--bj0bj3i97fq8o5lq.kr"],
  ])("허용 %s → %s", (input, out) => {
    expect(normalizeDomainInput(input)).toEqual({ ok: true, domain: out });
  });
  it.each([
    ["127.0.0.1", "ip_literal"],
    ["http://169.254.169.254/latest/meta-data", "ip_literal"],
    ["[::1]", "port_or_userinfo_not_allowed"],
    ["0x7f000001", "ip_literal"],
    ["2130706433", "ip_literal"],
    ["localhost", "single_label"],
    ["foo.localhost", "internal_host"],
    ["db.internal", "internal_host"],
    ["printer.local", "internal_host"],
    ["example.com:8080", "port_or_userinfo_not_allowed"],
    ["http://user:pw@example.com", "port_or_userinfo_not_allowed"],
    ["file:///etc/passwd", "scheme_not_allowed"],
    ["javascript:alert(1)", "scheme_not_allowed"],
    ["intranet", "single_label"],
    ["", "invalid_input"],
  ])("차단 %s (%s)", (input, reason) => {
    const r = normalizeDomainInput(input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe(reason);
  });
  it("우리 도메인 차단", () => {
    expect(normalizeDomainInput("api.contextgeo.app", "contextgeo.app")).toEqual({ ok: false, reason: "self_domain" });
  });
  it("숫자 아닌 입력", () => expect(normalizeDomainInput(42).ok).toBe(false));
});

function fakeFetch(routes: Record<string, () => Response | Promise<Response>>) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    const h = routes[url];
    if (!h) return new Response("nf", { status: 404 });
    return h();
  }) as typeof fetch;
  return { f, calls };
}

describe("safeFetch", () => {
  it("쿠키·인증 헤더 없이, redirect manual", async () => {
    const { f, calls } = fakeFetch({ "https://example.com/": () => new Response("<html>ok</html>") });
    const r = await safeFetch("example.com", "/", f);
    expect(r.ok).toBe(true);
    expect(calls[0]!.init!.redirect).toBe("manual");
    const h = calls[0]!.init!.headers as Record<string, string>;
    expect(Object.keys(h).map((k) => k.toLowerCase())).not.toContain("cookie");
    expect(Object.keys(h).map((k) => k.toLowerCase())).not.toContain("authorization");
  });
  it("같은 사이트 리다이렉트는 따라감 (www)", async () => {
    const { f } = fakeFetch({
      "https://example.com/": () => new Response(null, { status: 301, headers: { location: "https://www.example.com/" } }),
      "https://www.example.com/": () => new Response("hi"),
    });
    const r = await safeFetch("example.com", "/", f);
    expect(r.ok && r.page.body).toBe("hi");
  });
  it("다른 도메인으로 리다이렉트 → 차단", async () => {
    const { f } = fakeFetch({ "https://example.com/": () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } }) });
    expect(await safeFetch("example.com", "/", f)).toEqual({ ok: false, reason: "redirect_offsite" });
  });
  it("포트 붙은 리다이렉트 → 차단", async () => {
    const { f } = fakeFetch({ "https://example.com/": () => new Response(null, { status: 302, headers: { location: "https://example.com:8443/" } }) });
    expect(await safeFetch("example.com", "/", f)).toEqual({ ok: false, reason: "redirect_blocked" });
  });
  it("리다이렉트 3회 초과 → 중단", async () => {
    const { f } = fakeFetch(Object.fromEntries([0, 1, 2, 3, 4].map((i) => [`https://example.com/${i === 0 ? "" : i}`, () => new Response(null, { status: 302, headers: { location: `/${i + 1}` } })])));
    expect(await safeFetch("example.com", "/", f)).toEqual({ ok: false, reason: "too_many_redirects" });
  });
  it("거대 응답은 2MB에서 자름", async () => {
    const big = "a".repeat(3 * 1024 * 1024);
    const { f } = fakeFetch({ "https://example.com/": () => new Response(big) });
    const r = await safeFetch("example.com", "/", f);
    expect(r.ok && r.page.truncated).toBe(true);
    expect(r.ok && r.page.body.length).toBe(2 * 1024 * 1024);
  });
  it("느린 응답 → 5초 타임아웃", async () => {
    const f = ((_: unknown, init?: RequestInit) =>
      new Promise<Response>((_, reject) => init!.signal!.addEventListener("abort", () => reject(Object.assign(new Error("abort"), { name: "AbortError" }))))) as typeof fetch;
    const t0 = Date.now();
    expect(await safeFetch("example.com", "/", f)).toEqual({ ok: false, reason: "timeout" });
    expect(Date.now() - t0).toBeGreaterThanOrEqual(4900);
  }, 8000);
});
