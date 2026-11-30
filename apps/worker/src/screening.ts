import { DOCS_SCORED_IDS, isOwnDomain, mentions, type CompanyIdentity } from "@geo/core";
import { safeFetch } from "./fetcher";

/**
 * 기본기 점검 6항목 (판정기준 v2 2-1). AI 호출 0회, HTML을 LLM에 넣지 않는다.
 * v4: 점수에는 4항목만 (DOCS_SCORED_IDS). "수치"·"외부 출처"는 근거가 약해 참고로만 보여준다 (레드팀 3-6).
 * 3~5번은 휴리스틱이다: "글자로 존재하는가"만 보며, 내용의 질은 판단하지 않는다.
 */
export type CheckId = "robots_ai_bots" | "indexable" | "text_basics" | "numbers" | "sources" | "listed_on_cited_sites";
export type CheckStatus = "pass" | "fail" | "unknown";
export interface CheckResult { id: CheckId; status: CheckStatus; detail: string }

export const AI_SEARCH_BOTS = ["OAI-SearchBot", "ChatGPT-User", "Claude-SearchBot", "Claude-User", "PerplexityBot", "Googlebot"] as const;

/** robots.txt 파서 (그룹 단위, 가장 구체적인 user-agent 그룹 적용, 루트 경로 허용 여부만). */
export function robotsBlocksRoot(robots: string, bot: string): boolean {
  const groups: { agents: string[]; rules: { allow: boolean; path: string }[] }[] = [];
  let cur: (typeof groups)[number] | null = null;
  let lastWasAgent = false;
  for (const rawLine of robots.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, "").trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const key = m[1]!.toLowerCase();
    const val = m[2]!.trim();
    if (key === "user-agent") {
      if (!cur || !lastWasAgent) {
        cur = { agents: [], rules: [] };
        groups.push(cur);
      }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
    } else if ((key === "allow" || key === "disallow") && cur) {
      cur.rules.push({ allow: key === "allow", path: val });
      lastWasAgent = false;
    } else {
      lastWasAgent = false;
    }
  }
  const b = bot.toLowerCase();
  const specific = groups.filter((g) => g.agents.some((a) => a !== "*" && b.includes(a)));
  const applicable = specific.length > 0 ? specific : groups.filter((g) => g.agents.includes("*"));
  // 사이트 전체(루트)를 막는 규칙만 본다. 같은 길이면 allow 우선 (RFC 9309).
  const relevant = applicable.flatMap((g) => g.rules).filter((r) => r.path === "/" || r.path === "/*" || r.path === "/$");
  if (relevant.length === 0) return false;
  if (relevant.some((r) => r.allow)) return false;
  return true;
}

export function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function metaRobots(html: string): string {
  const out: string[] = [];
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const name = /name\s*=\s*["']?([^"'\s>]+)/i.exec(tag)?.[1]?.toLowerCase();
    if (name === "robots" || name === "googlebot") out.push(/content\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1]?.toLowerCase() ?? "");
  }
  return out.join(",");
}

export function checkIndexable(html: string, xRobots: string | undefined): CheckResult {
  const directives = `${metaRobots(html)},${(xRobots ?? "").toLowerCase()}`;
  const blocked = ["noindex", "nosnippet", "none"].filter((d) => new RegExp(`(^|[,\\s])${d}([,\\s]|$)`).test(directives));
  return blocked.length
    ? { id: "indexable", status: "fail", detail: `검색 색인·스니펫 차단: ${blocked.join(", ")}` }
    : { id: "indexable", status: "pass", detail: "noindex/nosnippet 없음" };
}

export function checkTextBasics(text: string): CheckResult {
  const price = /(가격|요금|플랜|무료|원\s*\/|₩|\$\s?\d|\d+\s?원|pricing|price|free|per month|\/mo)/i.test(text);
  const target = /(위한|대상|팀|기업|스타트업|개인|사업자|for (teams|startups|developers|businesses))/i.test(text);
  const feature = /(기능|feature|자동|지원|연동|integrat)/i.test(text);
  const missing = [!price && "가격", !target && "대상", !feature && "기능"].filter(Boolean);
  if (text.length < 200) return { id: "text_basics", status: "fail", detail: "본문 텍스트가 거의 없음 (이미지·JS 뒤에 숨어 있을 가능성)" };
  return missing.length
    ? { id: "text_basics", status: "fail", detail: `글자로 찾지 못함: ${missing.join(", ")}` }
    : { id: "text_basics", status: "pass", detail: "가격·대상·기능이 글자로 있음" };
}

export function checkNumbers(text: string): CheckResult {
  const hits = text.match(/\d[\d,.]*\s?(%|명|개|배|만|억|건|시간|분|초|x\b|times|users|customers)/gi) ?? [];
  return hits.length >= 2
    ? { id: "numbers", status: "pass", detail: `수치 ${hits.length}개 발견` }
    : { id: "numbers", status: "fail", detail: "구체적 수치·통계가 거의 없음" };
}

export function checkSources(html: string, domain: string): CheckResult {
  const quotes = /<blockquote\b|<q\b/i.test(html) || /[“"][^”"]{10,200}[”"]/.test(htmlToText(html));
  const outbound = [...html.matchAll(/href\s*=\s*["'](https?:\/\/[^"']+)["']/gi)].map((m) => m[1]!).filter((u) => !isOwnDomain(u, domain));
  return quotes || outbound.length > 0
    ? { id: "sources", status: "pass", detail: `인용문 ${quotes ? "있음" : "없음"}, 외부 링크 ${outbound.length}개` }
    : { id: "sources", status: "fail", detail: "인용문·외부 출처가 없음" };
}

/** 6번: 카테고리 측정에서 인용된 제3자 페이지(제목·인용문)에 회사가 등장하는가. 카테고리 데이터가 없으면 unknown. */
export interface CitedSnippet { url: string; title?: string; citedText?: string }
export function checkListedOnCitedSites(who: CompanyIdentity, snippets: CitedSnippet[] | null): CheckResult {
  if (snippets === null || snippets.length === 0) return { id: "listed_on_cited_sites", status: "unknown", detail: "아직 이 카테고리 측정 데이터가 없음" };
  const hits = snippets.filter((s) => !isOwnDomain(s.url, who.domain) && mentions(`${s.title ?? ""} ${s.citedText ?? ""}`, who));
  return hits.length > 0
    ? { id: "listed_on_cited_sites", status: "pass", detail: `AI가 인용한 외부 페이지 ${hits.length}곳에 등장` }
    : { id: "listed_on_cited_sites", status: "fail", detail: "AI가 이 카테고리에서 인용하는 외부 사이트에 아직 없음" };
}

/**
 * 처방용 사실 (점수 아님). 홈페이지에서 실제로 읽은 값만 담는다.
 * - title / h1: 페이지 제목과 첫 큰 제목 (200자까지)
 * - nameInHeading: 서비스 이름이 title이나 h1에 글자로 있는가
 * - queryTerms: AI가 이 업종에서 실제로 쓴 검색어의 낱말이 홈페이지 글자에 있는가
 */
export interface PageFacts {
  title: string | null;
  h1: string | null;
  nameInHeading: boolean;
  queryTerms: { query: string; found: string[]; missing: string[] }[];
}

/** passed = 점수에 들어가는 항목 중 통과 수 (0~4). scored = 그 항목 id */
export interface ScreeningResult { domain: string; passed: number; scored: string[]; checks: CheckResult[]; fetchError?: string; page?: PageFacts }

/** 검색어 낱말 중 처방에 쓸모없는 말 (질문 투·연도·숫자). 이 목록에 든 말은 "없다"고 하지 않는다. */
const QUERY_STOPWORDS = new Set(["추천", "추천해줘", "알려줘", "뭐가", "있어", "비교", "좋은", "어떤", "서비스", "앱", "툴", "도구", "방법", "best", "top", "vs", "and", "the", "for"]);

export function queryTermsOn(text: string, queries: string[]): PageFacts["queryTerms"] {
  const hay = text.toLowerCase().replace(/\s+/g, "");
  return queries.map((query) => {
    const terms = [...new Set(query.toLowerCase().split(/[\s,·/]+/).filter((w) => w.length >= 2 && !QUERY_STOPWORDS.has(w) && !/^\d+$/.test(w)))];
    return { query, found: terms.filter((w) => hay.includes(w)), missing: terms.filter((w) => !hay.includes(w)) };
  });
}

export function pageFacts(html: string, text: string, who: CompanyIdentity, queries: string[]): PageFacts {
  const clean = (s: string | undefined) => (s ? htmlToText(s).slice(0, 200) || null : null);
  const title = clean(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]);
  const h1 = clean(/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1]);
  return { title, h1, nameInHeading: mentions(`${title ?? ""} ${h1 ?? ""}`, who), queryTerms: queryTermsOn(text, queries) };
}

const SCORED: readonly string[] = DOCS_SCORED_IDS;
function result(domain: string, checks: CheckResult[], fetchError?: string, page?: PageFacts): ScreeningResult {
  return { domain, passed: checks.filter((c) => c.status === "pass" && SCORED.includes(c.id)).length, scored: [...SCORED], checks, ...(fetchError ? { fetchError } : {}), ...(page ? { page } : {}) };
}

export async function runScreening(
  who: CompanyIdentity,
  citedSnippets: CitedSnippet[] | null,
  fetcher: typeof fetch = fetch,
  queries: string[] = [],
): Promise<ScreeningResult> {
  const [home, robots] = await Promise.all([safeFetch(who.domain, "/", fetcher), safeFetch(who.domain, "/robots.txt", fetcher)]);
  const checks: CheckResult[] = [];

  if (robots.ok && robots.page.status === 200) {
    const blocked = AI_SEARCH_BOTS.filter((b) => robotsBlocksRoot(robots.page.body, b));
    checks.push(blocked.length
      ? { id: "robots_ai_bots", status: "fail", detail: `robots.txt가 막는 봇: ${blocked.join(", ")}` }
      : { id: "robots_ai_bots", status: "pass", detail: "AI 검색 봇을 막지 않음" });
  } else if (robots.ok && robots.page.status >= 400 && robots.page.status < 500) {
    checks.push({ id: "robots_ai_bots", status: "pass", detail: "robots.txt 없음 (전체 허용으로 해석)" });
  } else {
    checks.push({ id: "robots_ai_bots", status: "unknown", detail: "robots.txt를 읽지 못함" });
  }

  if (!home.ok || home.page.status >= 400) {
    const reason = home.ok ? `http_${home.page.status}` : home.reason;
    for (const id of ["indexable", "text_basics", "numbers", "sources"] as const) checks.push({ id, status: "unknown", detail: `홈페이지를 읽지 못함 (${reason})` });
    checks.push(checkListedOnCitedSites(who, citedSnippets));
    return result(who.domain, checks, reason);
  }
  const html = home.page.body;
  const text = htmlToText(html);
  checks.push(checkIndexable(html, home.page.headers["x-robots-tag"]));
  checks.push(checkTextBasics(text));
  checks.push(checkNumbers(text));
  checks.push(checkSources(html, who.domain));
  checks.push(checkListedOnCitedSites(who, citedSnippets));
  return result(who.domain, checks, undefined, pageFacts(html, text, who, queries));
}
