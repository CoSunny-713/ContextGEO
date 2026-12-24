/**
 * 출처 갭과 경쟁사 등장률 (설계 문서 2026-12-01, 2-1).
 * Peec Gap Analysis와 같은 정의: "경쟁사는 실렸는데 우리는 없는 출처".
 * 전부 이미 저장한 측정 데이터(검색 결과·인용·추천 판정)와 그 페이지를 한 번 읽은 글자로만 계산한다. LLM 호출 없음.
 */
import { clusteredRate, type ClusteredRate } from "./interval";
import { hostOf, isOwnDomain, mentions, normalizeText, type CompanyIdentity } from "./match";
import { isUsable, type StoredResponse } from "./observe";

// ── 경쟁사 ──

/** 이번 측정의 추천 목록(재검증 통과분)에 min번 이상 나온 이름. 우리 이름은 뺀다. Peec처럼 답변에서 찾는다. */
export function detectCompetitors(rows: StoredResponse[], who: CompanyIdentity, min = 2, limit = 8): string[] {
  const counts = new Map<string, { name: string; n: number }>();
  for (const r of rows) {
    if (!isUsable(r) || r.recommended === null) continue;
    const seen = new Set<string>();
    for (const raw of r.recommended) {
      const name = raw.trim();
      const key = normalizeText(name).replace(/\s+/g, "");
      if (key.length < 2 || seen.has(key) || mentions(name, who)) continue;
      seen.add(key);
      const e = counts.get(key) ?? { name, n: 0 };
      e.n++;
      counts.set(key, e);
    }
  }
  return [...counts.values()].filter((e) => e.n >= min).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).slice(0, limit).map((e) => e.name);
}

/** 경쟁사 이름만 알 때 쓰는 식별. 도메인을 모르면 빈 문자열 (도메인 대조를 하지 않는다). */
export function nameIdentity(name: string, aliases: string[] = [], domain = ""): CompanyIdentity {
  return { name, aliases, domain };
}

export interface BrandRate {
  name: string;
  ours: boolean;
  /** 이름이 나온 답변 (사용 가능한 답변 중) */
  mentioned: ClusteredRate;
  /** 추천 목록에 든 답변 수. 판정된 답변이 없으면 null */
  recommended: { k: number; n: number } | null;
  /** 언급 점유율: 이 브랜드 언급 답변 수 ÷ 추적한 브랜드 전체의 언급 답변 수 합 (Peec Share of Voice) */
  share: number;
}

/**
 * 우리와 경쟁사의 등장률을 같은 답변·같은 규칙으로 센다. 순위는 매기지 않고, 표시 순서만 많이 나온 순.
 * 경쟁사 등장률은 "엔진 쪽 변화" 대조군으로도 쓴다 (설계 문서 3장): 모두 같이 오르면 우리가 고친 효과로 말하지 않는다.
 */
export function brandRates(rows: StoredResponse[], who: CompanyIdentity, competitors: CompanyIdentity[]): BrandRate[] {
  const usable = rows.filter(isUsable);
  const judged = usable.filter((r) => r.recommended !== null);
  const all = [{ id: who, ours: true }, ...competitors.map((c) => ({ id: c, ours: false }))];
  const recIn = (r: StoredResponse, id: CompanyIdentity) => (r.recommended ?? []).some((n) => mentions(n, id) || normalizeText(n).replace(/\s+/g, "") === normalizeText(id.name).replace(/\s+/g, ""));
  const out = all.map(({ id, ours }) => {
    const mentioned = clusteredRate(usable.map((r) => ({ cluster: r.promptId, hit: mentions(r.text, id) || (id.domain !== "" && r.citationUrls.some((u) => isOwnDomain(u, id.domain))) })));
    const recommended = judged.length === 0 ? null : { k: judged.filter((r) => recIn(r, id)).length, n: judged.length };
    return { name: id.name, ours, mentioned, recommended, share: 0 };
  });
  const total = out.reduce((s, b) => s + b.mentioned.k, 0);
  for (const b of out) b.share = total === 0 ? 0 : b.mentioned.k / total;
  return out.sort((a, b) => b.mentioned.k - a.mentioned.k || Number(b.ours) - Number(a.ours));
}

// ── 출처 ──

/** URL 비교용 정리: https만, 조각·추적 파라미터·끝 슬래시 제거, 호스트 소문자·www 제거 */
export function normalizeUrl(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password) return null;
  u.hash = "";
  for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$|ref$|ref_src$|srsltid$)/i.test(k)) u.searchParams.delete(k);
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  const path = u.pathname.length > 1 ? u.pathname.replace(/\/+$/, "") : "";
  const q = u.searchParams.toString();
  return `https://${host}${path}${q ? `?${q}` : ""}`;
}

export interface SourceSighting {
  url: string;
  title: string | null;
  host: string;
  /** 검색 결과에 잡힌 답변 수 (답변당 1번) */
  retrieved: number;
  /** 답변이 인용한 답변 수 */
  cited: number;
  /** 잡힌 서로 다른 질문 수 */
  prompts: number;
}

/**
 * 이번 측정 답변들이 검색으로 읽은 페이지(검색 결과 + 인용)를 모은다. 잘린 답변·검색 오류는 뺀다.
 * 우리 도메인은 따로 센다(갭 후보가 아님). 한 번만 잡힌 페이지는 우연일 수 있어 min번 이상만.
 */
export function collectSources(rows: StoredResponse[], who: CompanyIdentity, opts: { min?: number; limit?: number } = {}): { sources: SourceSighting[]; own: SourceSighting[]; answers: number } {
  const min = opts.min ?? 2;
  const limit = opts.limit ?? 15;
  const map = new Map<string, SourceSighting & { promptSet: Set<string> }>();
  let answers = 0;
  for (const r of rows) {
    if (!isUsable(r)) continue;
    answers++;
    const retrieved = new Map<string, string | null>();
    for (const x of r.search?.results ?? []) {
      const n = normalizeUrl(x.url);
      if (n && !retrieved.has(n)) retrieved.set(n, x.title?.trim() || null);
    }
    const cited = new Set(r.citationUrls.map(normalizeUrl).filter((u): u is string => u !== null));
    for (const url of new Set([...retrieved.keys(), ...cited])) {
      const e = map.get(url) ?? { url, title: null, host: hostOf(url) ?? "", retrieved: 0, cited: 0, prompts: 0, promptSet: new Set<string>() };
      if (retrieved.has(url)) e.retrieved++;
      if (cited.has(url)) e.cited++;
      e.title ??= retrieved.get(url) ?? null;
      e.promptSet.add(r.promptId);
      map.set(url, e);
    }
  }
  const all = [...map.values()].map(({ promptSet, ...s }) => ({ ...s, prompts: promptSet.size }));
  const seen = (s: SourceSighting) => Math.max(s.retrieved, s.cited);
  const order = (a: SourceSighting, b: SourceSighting) => seen(b) - seen(a) || b.cited - a.cited || a.url.localeCompare(b.url);
  return {
    sources: all.filter((s) => !isOwnDomain(s.url, who.domain) && seen(s) >= min).sort(order).slice(0, limit),
    own: all.filter((s) => isOwnDomain(s.url, who.domain)).sort(order),
    answers,
  };
}

export type SourceKind = "competitor" | "directory" | "community" | "blog" | "comparison" | "article";

const DIRECTORY_HOSTS = ["producthunt.com", "g2.com", "capterra.com", "getapp.com", "softwareadvice.com", "alternativeto.net", "saasworthy.com", "theresanaiforthat.com", "futurepedia.io", "topai.tools", "toolify.ai", "aitoolsdirectory.com", "saashub.com", "trustradius.com", "appsumo.com", "aitoolnet.com"];
const COMMUNITY_HOSTS = ["reddit.com", "quora.com", "youtube.com", "x.com", "twitter.com", "facebook.com", "instagram.com", "threads.net", "threads.com", "linkedin.com", "clien.net", "cafe.naver.com", "kin.naver.com", "disquiet.io", "okky.kr", "news.ycombinator.com", "indiehackers.com", "stackoverflow.com"];
const BLOG_HOSTS = ["blog.naver.com", "m.blog.naver.com", "tistory.com", "brunch.co.kr", "velog.io", "medium.com", "substack.com", "wordpress.com", "blogspot.com"];
const COMPARISON_RE = /(best|top[-_ ]?\d+|alternative|\bvs\b|versus|compar|review|추천|비교|순위|대안|베스트|top\s?\d+)/i;

const onHost = (host: string, list: string[]) => list.some((h) => host === h || host.endsWith(`.${h}`));

/** 경쟁사 자기 사이트인가: 도메인을 알면 도메인으로, 모르면 영문 이름(4자 이상)이 호스트 첫 칸에 들어 있는가 */
function competitorHost(host: string, competitors: CompanyIdentity[]): string | null {
  const first = host.split(".")[0] ?? "";
  for (const c of competitors) {
    if (c.domain && (host === c.domain || host.endsWith(`.${c.domain}`))) return c.name;
    const token = normalizeText(c.name).replace(/[^a-z0-9]/g, "");
    if (token.length >= 4 && first.replace(/-/g, "") === token) return c.name;
  }
  return null;
}

/** 출처 유형 (규칙). 유형마다 "들어가는 법"이 다르다. 판단이 애매하면 article. */
export function classifySource(url: string, title: string | null, competitors: CompanyIdentity[]): { kind: SourceKind; owner: string | null } {
  const host = hostOf(url) ?? "";
  const owner = competitorHost(host, competitors);
  if (owner) return { kind: "competitor", owner };
  if (onHost(host, DIRECTORY_HOSTS)) return { kind: "directory", owner: null };
  if (onHost(host, COMMUNITY_HOSTS)) return { kind: "community", owner: null };
  if (onHost(host, BLOG_HOSTS)) return { kind: "blog", owner: null };
  let path = "";
  try {
    path = decodeURIComponent(new URL(url).pathname);
  } catch { /* 그대로 */ }
  if (COMPARISON_RE.test(path) || COMPARISON_RE.test(title ?? "")) return { kind: "comparison", owner: null };
  return { kind: "article", owner: null };
}

/**
 * 유형별 "들어가는 법". 효과는 추론이다(엔진이 출처를 어떻게 고르는지는 공개되지 않음). 화면에 [추론] 표시와 함께 쓴다.
 * 완료 확인은 공통: 그 페이지를 다시 읽어 우리 이름이 글자로 있는가.
 */
export const HOW_TO_GET_IN: Record<SourceKind, string> = {
  competitor: "경쟁사가 직접 쓴 글이라 여기에 들어갈 수는 없어요. 같은 형식의 비교·추천 글을 우리 사이트에 쓰는 게 할 일이에요. Claude가 경쟁사 자사 글도 인용한다는 건 실측으로 확인했어요.",
  comparison: "글쓴이나 매체에 우리 서비스를 넣어 달라고 제안하세요. 가격, 누구에게 맞는지, 다른 곳과 다른 점을 한 줄씩 같이 보내면 넣기 쉬워요.",
  directory: "서비스 등록 신청을 하세요. 대부분 등록 양식이 있어요.",
  community: "홍보 글은 지워지기 쉬워요. 같은 고민을 묻는 글에 실제 사용 사례로 답하는 식으로 남기세요.",
  blog: "글쓴이에게 체험 계정이나 사용 사례를 제안하세요.",
  article: "글쓴이나 매체에 내용 업데이트를 제안하세요. 우리를 넣을 이유가 되는 사실(가격, 대상, 차이점)을 같이 보내세요.",
};

/** 페이지 한 장에 우리와 경쟁사가 글자로 나오는가. text는 HTML을 걷어낸 본문 (LLM에 넣지 않는다, 규칙 5). */
export interface PageCheck {
  ok: boolean;
  /** 못 읽은 이유 (ok=false). 우리 도구가 못 읽은 것이지 AI가 못 읽은 것은 아니다 */
  reason?: string;
  us: boolean;
  brands: string[];
}

export function checkPage(text: string, who: CompanyIdentity, competitors: CompanyIdentity[]): PageCheck {
  return { ok: true, us: mentions(text, who), brands: competitors.filter((c) => mentions(text, c)).map((c) => c.name) };
}

export type GapStatus = "gap" | "in" | "none" | "unread";

export interface GapEntry extends SourceSighting {
  kind: SourceKind;
  /** competitor 유형일 때 그 회사 이름 */
  owner: string | null;
  status: GapStatus;
  /** 이 페이지에 글자로 나온 경쟁사 */
  brands: string[];
  reason: string | null;
  howTo: string;
}

/**
 * 갭 판정: 경쟁사가 1곳 이상 나오고 우리는 없으면 gap. 우리가 있으면 in(완료 확인), 아무도 없으면 none, 못 읽으면 unread.
 * 경쟁사 자사 글은 경쟁사 하나만 나와도 gap으로 본다(우리 비교 글이 필요하다는 근거).
 * 정렬: gap 먼저, 그 안에서는 많이 잡힌 순.
 */
export function sourceGap(sources: SourceSighting[], checks: Map<string, PageCheck>, competitors: CompanyIdentity[]): GapEntry[] {
  const rank: Record<GapStatus, number> = { gap: 0, in: 1, unread: 2, none: 3 };
  return sources
    .map((s) => {
      const { kind, owner } = classifySource(s.url, s.title, competitors);
      const c = checks.get(s.url);
      const brands = c?.ok ? c.brands : [];
      const status: GapStatus = !c || !c.ok ? "unread" : c.us ? "in" : brands.length > 0 || owner ? "gap" : "none";
      return { ...s, kind, owner, status, brands, reason: c && !c.ok ? c.reason ?? "unknown" : null, howTo: HOW_TO_GET_IN[kind] };
    })
    .sort((a, b) => rank[a.status] - rank[b.status] || Math.max(b.retrieved, b.cited) - Math.max(a.retrieved, a.cited));
}

/** HTML에서 본문 글자만 (스크립트·스타일 제거). 사이트 점검·출처 페이지 대조에서 같이 쓴다. */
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

/** robots.txt가 이 경로를 막는가 (가장 긴 규칙 우선, 같으면 Allow). 우리 이름의 묶음이 있으면 그것, 없으면 * 묶음 */
export function robotsDisallows(robots: string, ua: string, path: string): boolean {
  const groups: Array<{ agents: string[]; rules: Array<{ allow: boolean; path: string }> }> = [];
  let cur: (typeof groups)[number] | null = null;
  let lastAgent = false;
  for (const raw of robots.split(/\r?\n/)) {
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(raw.replace(/#.*/, "").trim());
    if (!m) continue;
    const key = m[1]!.toLowerCase();
    const val = m[2]!.trim();
    if (key === "user-agent") {
      if (!cur || !lastAgent) groups.push((cur = { agents: [], rules: [] }));
      cur.agents.push(val.toLowerCase());
      lastAgent = true;
    } else {
      if ((key === "allow" || key === "disallow") && cur && val !== "") cur.rules.push({ allow: key === "allow", path: val });
      lastAgent = false;
    }
  }
  const me = ua.toLowerCase();
  const mine = groups.filter((g) => g.agents.some((a) => a !== "*" && me.includes(a)));
  const rules = (mine.length > 0 ? mine : groups.filter((g) => g.agents.includes("*"))).flatMap((g) => g.rules);
  const matches = (rule: string) => {
    const re = new RegExp(`^${rule.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$")}`);
    return re.test(path);
  };
  let best: { allow: boolean; len: number } | null = null;
  for (const r of rules) {
    if (!matches(r.path)) continue;
    if (!best || r.path.length > best.len || (r.path.length === best.len && r.allow)) best = { allow: r.allow, len: r.path.length };
  }
  return best !== null && !best.allow;
}

