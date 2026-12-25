/**
 * 서류 전형 수집기 (레드팀 필수 5번, 실행계획 P3-1).
 * - 입력은 도메인만. IP 리터럴·localhost·내부 호스트명·우리 도메인 차단.
 * - http/https, 기본 포트(80/443)만. 리다이렉트는 수동으로 최대 3회, 매번 재검증, 다른 사이트로 가면 중단.
 * - 5초 타임아웃, 2MB 상한, 쿠키·인증 헤더 없음.
 */
export const FETCH_LIMITS = { timeoutMs: 5000, maxBytes: 2 * 1024 * 1024, maxRedirects: 3 } as const;

const BLOCKED_SUFFIXES = [".local", ".localhost", ".internal", ".intranet", ".lan", ".home", ".corp", ".arpa", ".test", ".invalid", ".example"];

export type DomainCheck = { ok: true; domain: string } | { ok: false; reason: string };

export function normalizeDomainInput(raw: unknown, selfDomain?: string): DomainCheck {
  if (typeof raw !== "string") return { ok: false, reason: "invalid_input" };
  let s = raw.trim().toLowerCase();
  if (s.length === 0 || s.length > 253) return { ok: false, reason: "invalid_input" };
  // 사용자가 URL을 붙여넣으면 호스트만 꺼낸다. 다른 스킴은 거부.
  if (/^[a-z0-9.-]+:\d+(\/|$)/.test(s)) return { ok: false, reason: "port_or_userinfo_not_allowed" };
  if (/^[a-z][a-z0-9+.-]*:/.test(s)) {
    if (!/^https?:\/\//.test(s)) return { ok: false, reason: "scheme_not_allowed" };
    try {
      const u = new URL(s);
      if (u.port !== "" || u.username || u.password) return { ok: false, reason: "port_or_userinfo_not_allowed" };
      s = u.hostname;
    } catch {
      return { ok: false, reason: "invalid_input" };
    }
  } else {
    s = s.split("/")[0]!;
    if (s.includes(":") || s.includes("@")) return { ok: false, reason: "port_or_userinfo_not_allowed" };
  }
  s = s.replace(/\.$/, "");
  let host: string;
  try {
    host = new URL(`https://${s}/`).hostname; // IDN → punycode
  } catch {
    return { ok: false, reason: "invalid_input" };
  }
  if (host.startsWith("[") || /^[0-9.]+$/.test(host) || /^0x/i.test(host)) return { ok: false, reason: "ip_literal" };
  if (!host.includes(".")) return { ok: false, reason: "single_label" };
  if (host === "localhost" || BLOCKED_SUFFIXES.some((x) => host.endsWith(x))) return { ok: false, reason: "internal_host" };
  if (!/^[a-z0-9.-]+$/.test(host) || host.split(".").some((l) => l.length === 0 || l.length > 63 || l.startsWith("-") || l.endsWith("-"))) {
    return { ok: false, reason: "invalid_input" };
  }
  const bare = host.replace(/^www\./, "");
  if (selfDomain && (bare === selfDomain || bare.endsWith(`.${selfDomain}`))) return { ok: false, reason: "self_domain" };
  return { ok: true, domain: bare };
}

/** 리다이렉트 허용: 같은 등록 도메인(또는 www 변형)으로만 */
function sameSite(host: string, domain: string): boolean {
  const h = host.toLowerCase().replace(/^www\./, "");
  return h === domain || h.endsWith(`.${domain}`);
}

export interface FetchedPage {
  url: string;
  status: number;
  headers: Record<string, string>;
  body: string;
  truncated: boolean;
}

export type FetchOutcome = { ok: true; page: FetchedPage } | { ok: false; reason: string };

async function readCapped(res: Response, maxBytes: number): Promise<{ text: string; truncated: boolean }> {
  if (!res.body) return { text: "", truncated: false };
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (total + value.byteLength > maxBytes) {
      chunks.push(value.slice(0, maxBytes - total));
      truncated = true;
      await reader.cancel();
      break;
    }
    chunks.push(value);
    total += value.byteLength;
  }
  const merged = new Uint8Array(chunks.reduce((s, c) => s + c.byteLength, 0));
  let off = 0;
  for (const c of chunks) {
    merged.set(c, off);
    off += c.byteLength;
  }
  return { text: new TextDecoder("utf-8").decode(merged), truncated };
}

export async function safeFetch(domain: string, path: string, fetcher: typeof fetch = fetch, maxBytes: number = FETCH_LIMITS.maxBytes, startHost: string = domain): Promise<FetchOutcome> {
  // startHost: www로만 열리는 사이트용. 아래 sameSite 검사를 똑같이 거친다
  let url = new URL(`https://${startHost}${path}`);
  for (let hop = 0; hop <= FETCH_LIMITS.maxRedirects; hop++) {
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.port !== "" || url.username || url.password) {
      return { ok: false, reason: "redirect_blocked" };
    }
    if (!sameSite(url.hostname, domain)) return { ok: false, reason: "redirect_offsite" };
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), FETCH_LIMITS.timeoutMs);
    try {
      const res = await fetcher(url.toString(), {
        method: "GET",
        redirect: "manual",
        signal: ctrl.signal,
        headers: { "user-agent": "ContextGEO-Checker/0.1 (+site readiness check)", accept: "text/html,text/plain;q=0.9,*/*;q=0.1" },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc) return { ok: false, reason: "redirect_without_location" };
        url = new URL(loc, url);
        continue;
      }
      const { text, truncated } = await readCapped(res, Math.min(maxBytes, FETCH_LIMITS.maxBytes));
      const headers: Record<string, string> = {};
      res.headers.forEach((v, k) => (headers[k.toLowerCase()] = v));
      return { ok: true, page: { url: url.toString(), status: res.status, headers, body: text, truncated } };
    } catch (e) {
      return { ok: false, reason: (e as Error).name === "AbortError" ? "timeout" : "network_error" };
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, reason: "too_many_redirects" };
}
