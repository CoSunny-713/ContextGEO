import { checkReadability, findDetailPath, parsePoppy, robotsDisallows, siteSignals, type PoppyState, type ReadItem, type ShopKind, type SiteSignals } from "@geo/core";
import { normalizeDomainInput, safeFetch, type DomainCheck, type FetchOutcome } from "./fetcher";
import { AI_SEARCH_BOTS } from "./screening";
import { CHECKER_UA } from "./sources";

/**
 * AI 비서 점검 (읽히기 + 사이트 신호). AI 호출 0, 저장 0: 읽은 글자는 응답에 짧은 근거로만 싣고 버린다.
 * 총점·직급에는 넣지 않는다 (배점 변경은 별도 결정).
 */
/** 상품 페이지 하나에서 읽는 양. 배송·반품 안내는 보통 페이지 끝에 있어 출처 점검(300KB)보다 크게 잡았다 */
const MAX_BYTES = 600_000;

export type PageInput = { ok: true; domain: string; www: boolean; path: string } | Extract<DomainCheck, { ok: false }>;

/** 상품 페이지 주소까지 받는다. 호스트 검사는 기존 규칙(normalizeDomainInput)을 그대로 쓴다. */
export function parsePageInput(raw: unknown, selfDomain?: string): PageInput {
  if (typeof raw !== "string") return { ok: false, reason: "invalid_input" };
  const s = raw.trim();
  if (s.length === 0 || s.length > 2000) return { ok: false, reason: "invalid_input" };
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[a-z0-9.-]+:\d+(\/|$)/i.test(s);
  let u: URL;
  try {
    u = new URL(hasScheme ? s : `https://${s}`);
  } catch {
    return { ok: false, reason: "invalid_input" };
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return { ok: false, reason: "scheme_not_allowed" };
  if (u.username || u.password || u.port !== "") return { ok: false, reason: "port_or_userinfo_not_allowed" };
  const d = normalizeDomainInput(u.hostname, selfDomain);
  return d.ok ? { ok: true, domain: d.domain, www: u.hostname.startsWith("www."), path: u.pathname + u.search } : d;
}

export interface ReadinessItem extends Omit<ReadItem, "id"> { id: ReadItem["id"] | "bots" }
export interface ReadinessResult {
  domain: string;
  kind: ShopKind;
  /** from: input=넣은 주소, found=첫 화면에서 찾은 상품·요금 페이지, home=못 찾아서 첫 화면 */
  page: { url: string; from: "input" | "found" | "home" };
  items: ReadinessItem[];
  signals: { platform: SiteSignals["platform"]; kakaoChannel: boolean | null; poppy: PoppyState };
  fetchError?: string;
}

function botItem(robots: FetchOutcome, path: string): ReadinessItem {
  if (robots.ok && robots.page.status === 200) {
    const blocked = AI_SEARCH_BOTS.filter((b) => robotsDisallows(robots.page.body, b, path));
    return blocked.length
      ? { id: "bots", status: "fail", detail: `robots.txt가 이 페이지에서 막는 봇: ${blocked.join(", ")}` }
      : { id: "bots", status: "pass", detail: "robots.txt가 AI 검색 봇을 막지 않아요" };
  }
  if (robots.ok && robots.page.status >= 400 && robots.page.status < 500) return { id: "bots", status: "pass", detail: "robots.txt가 없어서 막는 곳도 없어요" };
  return { id: "bots", status: "unknown", detail: "robots.txt를 읽지 못했어요" };
}

export async function runReadiness(input: Extract<PageInput, { ok: true }>, kind: ShopKind, fetcher: typeof fetch = fetch): Promise<ReadinessResult> {
  const { domain } = input;
  const host = input.www ? `www.${domain}` : domain;
  const get = (path: string, max: number) => safeFetch(domain, path, fetcher, max, host);
  const robots = await get("/robots.txt", 64_000);
  const barred = (path: string) => robots.ok && robots.page.status === 200 && robotsDisallows(robots.page.body, CHECKER_UA, path);

  let path = input.path;
  let from: ReadinessResult["page"]["from"] = path === "/" ? "home" : "input";
  const fail = (reason: string): ReadinessResult => ({
    domain, kind, page: { url: `https://${host}${path}`, from },
    items: [botItem(robots, path), ...checkReadability("", { kind, truncated: false }).map((i) => ({ ...i, status: "unknown" as const, detail: "페이지를 읽지 못했어요" }))],
    signals: { platform: null, kakaoChannel: null, poppy: "unknown" }, fetchError: reason,
  });
  const read = async (p: string): Promise<{ ok: true; page: Extract<FetchOutcome, { ok: true }>["page"] } | { ok: false; reason: string }> => {
    if (barred(p)) return { ok: false, reason: "robots" };
    const got = await get(p, MAX_BYTES);
    if (!got.ok) return got;
    return got.page.status === 200 ? got : { ok: false, reason: `http_${got.page.status}` };
  };

  let got = await read(path);
  if (!got.ok) return fail(got.reason);
  if (from === "home") {
    const detail = findDetailPath(got.page.body, domain, kind);
    if (detail) {
      path = detail;
      from = "found";
      got = await read(path);
      if (!got.ok) return fail(got.reason);
    }
  }
  const poppyRes = await get("/.well-known/poppy.json", 64_000);
  const poppy: PoppyState = !poppyRes.ok ? "unknown"
    : poppyRes.page.status === 200 ? parsePoppy(poppyRes.page.body, new URL(poppyRes.page.url).host)
      : poppyRes.page.status === 404 || poppyRes.page.status === 410 ? "none" : "unknown";
  const { page } = got;
  return {
    domain, kind, page: { url: page.url, from },
    items: [botItem(robots, path), ...checkReadability(page.body, { kind, truncated: page.truncated })],
    signals: { ...siteSignals(page.body), poppy },
  };
}
