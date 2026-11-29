/**
 * 결과 화면용 "실측 근거" 집계 (코드로만, LLM 없음).
 * - 우리 대신 추천된 이름 (재검증된 추천 목록 기준)
 * - AI가 인용한 사이트 (응답당 한 번만 셈)
 * - 우리 이름이 나온 실제 문장 1개
 * 새 수치를 만들지 않는다. 전부 "N개 답변 중 M개" 형태의 셈.
 */
import { hostOf, isOwnDomain, mentions, normalizeText, type CompanyIdentity } from "./match";

export interface InsightInput {
  prompt: string;
  text: string;
  citationUrls: string[];
  recommended: string[] | null;
}

export interface NameCount { name: string; count: number }
export interface SiteCount { host: string; count: number; ours: boolean }
export interface Quote { prompt: string; sentence: string }

export interface CategoryInsights {
  total: number;
  /** 판정이 성공한 답변 수 (추천 목록 집계의 분모) */
  judged: number;
  alsoRecommended: NameCount[];
  citedSites: SiteCount[];
  /** 인용이 하나라도 있는 답변 수 (사이트 집계의 분모) */
  withCitations: number;
  quote: Quote | null;
}

const MAX_QUOTE = 140;

/** 답변에서 우리 이름이 들어간 첫 문장. 마크다운 기호는 걷어내고 길면 이름 주변만 자른다. */
export function quoteFor(text: string, who: CompanyIdentity): string | null {
  const plain = text.replace(/[*_`#>|]+/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
  const parts = plain.split(/(?<=[.!?。])\s+|\n+/).map((s) => s.replace(/^\s*(\d+\.|[-•])\s*/, "").replace(/\s+/g, " ").trim()).filter(Boolean);
  // 목록의 이름 한 줄("2. 샘플노트")은 문장이 아니므로 건너뛴다: 이름을 빼고도 10자 이상 남는 문장만
  const names = [who.name, ...who.aliases].filter((n) => n.length >= 2);
  const hit = parts.find((s) => mentions(s, who) && names.reduce((t, n) => t.split(n).join(""), s).replace(/[\s\p{P}]/gu, "").length >= 10);
  if (!hit) return null;
  if (hit.length <= MAX_QUOTE) return hit;
  const needles = [who.name, ...who.aliases].map(normalizeText).filter((n) => n.length >= 2);
  const low = normalizeText(hit);
  const at = Math.max(0, Math.min(...needles.map((n) => low.indexOf(n)).filter((i) => i >= 0)));
  const start = Math.max(0, Math.min(at - 40, hit.length - MAX_QUOTE));
  return `${start > 0 ? "…" : ""}${hit.slice(start, start + MAX_QUOTE).trim()}…`;
}

export function categoryInsights(rows: InsightInput[], who: CompanyIdentity, limits = { names: 5, sites: 6 }): CategoryInsights {
  const names = new Map<string, NameCount>();
  const sites = new Map<string, SiteCount>();
  let judged = 0;
  let withCitations = 0;
  let quote: Quote | null = null;

  for (const r of rows) {
    if (r.recommended !== null) {
      judged++;
      const seen = new Set<string>();
      for (const raw of r.recommended) {
        const name = raw.trim();
        const key = normalizeText(name);
        if (!key || seen.has(key) || mentions(name, who)) continue;
        seen.add(key);
        const e = names.get(key) ?? { name, count: 0 };
        e.count++;
        names.set(key, e);
      }
    }
    const hosts = new Set(r.citationUrls.map(hostOf).filter((h): h is string => h !== null));
    if (hosts.size > 0) withCitations++;
    for (const h of hosts) {
      const e = sites.get(h) ?? { host: h, count: 0, ours: isOwnDomain(`https://${h}/`, who.domain) };
      e.count++;
      sites.set(h, e);
    }
    if (!quote) {
      const s = quoteFor(r.text, who);
      if (s) quote = { prompt: r.prompt, sentence: s };
    }
  }

  const byCount = <T extends { count: number }>(a: T, b: T) => b.count - a.count;
  return {
    total: rows.length,
    judged,
    alsoRecommended: [...names.values()].sort(byCount).slice(0, limits.names),
    citedSites: [...sites.values()].sort(byCount).slice(0, limits.sites),
    withCitations,
    quote,
  };
}
