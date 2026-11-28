/** 회사 이름·도메인 매칭 (코드로만 판정, LLM 없음). */

export interface CompanyIdentity {
  name: string;
  aliases: string[];
  domain: string; // 예: "example.com" (소문자, www 없음)
}

export function normalizeText(s: string): string {
  return s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * 이름/별칭이 원문에 등장하는가.
 * 영문·숫자 별칭은 단어 경계로(“Notion”이 “notional”에 걸리지 않게), 한글 별칭은 부분 문자열로 찾는다
 * (한국어는 조사가 붙어 단어 경계가 없음: “다글로는”).
 */
export function mentions(text: string, who: CompanyIdentity): boolean {
  const hay = normalizeText(text);
  const needles = [who.name, ...who.aliases, who.domain].map(normalizeText).filter((n) => n.length >= 2);
  return needles.some((n) => {
    if (/^[a-z0-9.\- ]+$/.test(n)) return new RegExp(`(^|[^a-z0-9])${escapeRe(n)}([^a-z0-9]|$)`).test(hay);
    return hay.includes(n);
  });
}

export function hostOf(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** URL이 회사 도메인(또는 그 하위 도메인)인가 */
export function isOwnDomain(url: string, domain: string): boolean {
  const h = hostOf(url);
  const d = domain.toLowerCase().replace(/^www\./, "");
  return h !== null && (h === d || h.endsWith(`.${d}`));
}
