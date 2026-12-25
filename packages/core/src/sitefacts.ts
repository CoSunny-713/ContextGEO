import { htmlToText } from "./html";
import { find, findPrice, isJsonLd, PRICING_LINKS, REFUND_SERVICE, REFUND_SHOP, SHOP_LINKS, siteSignals, snippet, structuredInfo, visibleHtml, type Hit, type ShopKind } from "./readiness";

/**
 * 사이트에서 읽어 가기. 상품이든 서비스든 같은 다섯 가지를 여러 쪽에서 글자로 찾는다 (AI 호출 0, 점수에 넣지 않음).
 * 방문자가 종류를 고르지 않는다 (사용자 결정 2026-12-25). 종류는 읽을 쪽을 고를 때만 쓰고 코드가 짐작한다.
 * 각 항목이 AI의 답이나 선택을 바꾸는지는 아직 시험 전이다. 화면에서 "고치면 뽑힌다"고 말하지 않는다.
 */
export type FactId = "what" | "price" | "trial" | "where" | "cancel";
export const FACT_IDS: readonly FactId[] = ["what", "price", "trial", "where", "cancel"];
export interface Fact {
  id: FactId;
  status: "pass" | "fail" | "unknown";
  /** 한 줄로 보여 줄 값: "월 9,900원", "14일 무료" */
  value?: string;
  /** 페이지에서 실제로 찾은 글자 (사람이 맞는지 눈으로 확인하게) */
  evidence?: string;
  /** 찾은 쪽 주소 */
  page?: string;
}
export interface PageSource {
  url: string;
  html: string;
  truncated: boolean;
  /** 이 쪽을 왜 읽었나. 있으면 항목마다 맞는 쪽을 먼저 본다 (가격은 요금·상품 쪽 먼저) */
  purpose?: string;
}

const MIN_WHAT_CHARS = 20;

/** 무료로 먼저 써 보거나 받아 볼 수 있다는 조건. "무료 배송", "무료 상담"은 아니다 */
const TRIAL = /\d+\s*(?:일|주|개월|달)\s*(?:간|동안)?\s*무료(?!\s*배송)|무료\s*(?:체험|플랜|요금제|버전|샘플|로\s*(?:시작|사용|이용|써))|(?:체험판|샘플|견본|테스터)\s*(?:신청|제공|증정|받기|키트)|free\s*(?:trial|plan|tier|forever)|(?:start|try|get\s*started)\s*(?:it\s*)?(?:for\s*)?free|\d+[-\s]day\s*(?:free\s*)?trial/;

/** 같이 쓰는 도구 이름. 낱말 "연동"만으로는 세지 않고, 어느 도구인지까지 있어야 한다 */
const TOOL = "Slack|슬랙|Notion|노션|Zapier|재피어|Zoom|Google\\s*(?:Calendar|Drive|Meet|Sheets|Workspace)|구글\\s*(?:캘린더|드라이브|미트|시트|워크스페이스)|(?:Microsoft\\s*)?Teams|팀즈|Jira|지라|GitHub|깃허브|Figma|피그마|Salesforce|세일즈포스|HubSpot|허브스팟|카카오톡|카카오워크|네이버\\s*웍스|잔디|JANDI|두레이|Shopify|카페24|아임웹|n8n";
const LINK_WORD = "연동|통합|integrat\\w*|플러그인|plug-?in|add-?on|확장\\s*프로그램";
const CONNECT = new RegExp(`(?:${LINK_WORD})[^.]{0,40}?(?:${TOOL})|(?:${TOOL})[^.]{0,40}?(?:${LINK_WORD})|(?:open|오픈|rest|공개)\\s*API|API\\s*(?:문서|제공|연동|키)|웹훅|webhooks?`);
/** 우리 사이트 말고 살 수 있는 곳 (글자) */
const SOLD_AT = /(?:입점|판매)처|(?:오프라인\s*)?매장\s*(?:안내|찾기|위치)|store\s*locator|stockists?/;
/** 우리 사이트 말고 살 수 있는 곳 (링크). 장터 이름은 링크 주소로만 본다 */
const MARKET_HOSTS: Array<[RegExp, string]> = [
  [/(?:smartstore|brand)\.naver\.com/i, "네이버 스토어"],
  [/(?:^|\.)coupang\.com/i, "쿠팡"],
  [/(?:store|gift)\.kakao\.com/i, "카카오 선물하기·톡스토어"],
  [/(?:^|\.)29cm\.co\.kr/i, "29CM"],
  [/(?:^|\.)musinsa\.com/i, "무신사"],
  [/(?:^|\.)kurly\.com/i, "컬리"],
  [/(?:^|\.)oliveyoung\.co\.kr/i, "올리브영"],
  [/(?:^|\.)11st\.co\.kr/i, "11번가"],
  [/(?:^|\.)gmarket\.co\.kr/i, "G마켓"],
  [/(?:^|\.)ohou\.se/i, "오늘의집"],
  [/(?:^|\.)amazon\.[a-z.]+/i, "아마존"],
];

interface Anchor { href: string; text: string }
function anchors(html: string): Anchor[] {
  const out: Anchor[] = [];
  for (const m of html.matchAll(/<a\b[^>]*?\shref\s*=\s*["']([^"']{1,1000})["'][^>]*>([^]{0,300}?)<\/a>/gi)) {
    out.push({ href: m[1]!.replace(/&amp;/g, "&"), text: m[2]!.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) });
    if (out.length >= 600) break; // 쪽 하나에서 보는 링크 수 상한 (CPU)
  }
  return out;
}

function metaContent(html: string, key: string): string | null {
  const tag = new RegExp(`<meta\\b[^>]*(?:name|property)\\s*=\\s*["']${key}["'][^>]*>`, "i").exec(html);
  const c = tag && /\scontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag[0]);
  const v = c ? (c[1] ?? c[2] ?? "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim() : "";
  return v || null;
}

/** 한 줄 소개: 검색 결과와 미리보기에 실리는 설명 글. 없으면 첫 제목(h1) */
function whatLine(html: string): string | null {
  const d = metaContent(html, "description") ?? metaContent(html, "og:description");
  if (d && d.length >= MIN_WHAT_CHARS) return d;
  const h1 = /<h1\b[^>]*>([^]{0,400}?)<\/h1>/i.exec(html);
  const t = h1 ? h1[1]!.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : "";
  return t.length >= MIN_WHAT_CHARS ? t : null;
}

/** 찾은 글자에 남은 HTML 문자 표기를 푼다 (화면은 글자로만 그린다) */
const plain = (s: string) => s.replace(/&(?:amp;)?(gt|lt|quot|#39);/g, (_, k: string) => ({ gt: ">", lt: "<", quot: '"', "#39": "'" })[k]!);
/** 약관의 "취소 가능한 … 권리"(이용 허락 문구)는 해지 조건이 아니다 */
const notLicense = (text: string) => (m: RegExpExecArray) => !/비독점|양도|라이선스|license/i.test(text.slice(Math.max(0, m.index - 30), m.index + m[0].length + 30));

/** 여러 쪽에서 다섯 가지를 찾는다. 앞에 놓인 쪽에서 먼저 찾은 것을 쓴다. */
export function readFacts(pages: PageSource[]): Fact[] {
  const read = pages.map((p) => {
    const shown = visibleHtml(p.html);
    return { ...p, shown, text: htmlToText(shown) };
  });
  // 읽은 쪽이 없거나, 끝까지 못 읽은 쪽이 있으면 '없다'고 말하지 않는다
  const unsure = read.length === 0 || read.some((p) => p.truncated);
  type Look = (p: (typeof read)[number]) => { value: string; evidence: string } | null;
  // 첫 화면에는 화면 예시·사례 숫자가 섞여 있다. 그 항목을 적어 두는 쪽을 먼저 보고, 나머지는 읽은 순서대로
  const fact = (id: FactId, first: string[], ...looks: Look[]): Fact => {
    const rank = (p: (typeof read)[number]) => (p.purpose !== undefined && first.includes(p.purpose) ? first.indexOf(p.purpose) : first.length);
    const ordered = read.map((p, i) => ({ p, i })).sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i).map((x) => x.p);
    for (const look of looks) {
      for (const p of ordered) {
        const hit = look(p);
        if (hit) return { id, status: "pass", value: plain(hit.value).slice(0, 80), evidence: plain(hit.evidence).slice(0, 80), page: p.url };
      }
    }
    return { id, status: unsure ? "unknown" : "fail" };
  };
  const byText = (h: Hit | null, text: string) => (h ? { value: h.text.trim(), evidence: snippet(text, h) } : null);

  return [
    fact("what", [], (p) => {
      const line = whatLine(p.html);
      return line ? { value: line, evidence: line } : null;
    }),
    // 본문 글자를 읽은 쪽 전부에서 먼저 찾고, 없을 때만 구조화 데이터를 쓴다
    fact("price", ["price", "product"], (p) => byText(findPrice(p.text), p.text), (p) => {
      const info = p.html.includes("ld+json") ? structuredInfo(visibleHtml(p.html, isJsonLd)) : null;
      const n = Number(info?.price);
      // 0은 가격이 아니고, 단위 없는 작은 숫자는 무엇인지 알 수 없다
      if (!info?.price || !(n > 0) || (!info.currency && n < 100)) return null;
      const value = info.currency ? `${info.price} ${info.currency}` : info.price;
      return { value, evidence: value };
    }),
    fact("trial", ["price", "product"], (p) => byText(find(p.text, TRIAL), p.text)),
    fact("where", ["connect"], (p) => {
      const h = byText(find(p.text, CONNECT) ?? find(p.text, SOLD_AT), p.text);
      if (h) return h;
      for (const a of anchors(p.shown)) {
        if (!/^https?:\/\//i.test(a.href)) continue;
        let host: string;
        try {
          host = new URL(a.href).hostname;
        } catch {
          continue;
        }
        const market = MARKET_HOSTS.find(([re]) => re.test(host));
        if (market) return { value: market[1], evidence: host };
      }
      return null;
    }),
    fact("cancel", ["policy", "price", "product"], (p) => byText(find(p.text, REFUND_SERVICE, notLicense(p.text)) ?? find(p.text, REFUND_SHOP, notLicense(p.text)), p.text)),
  ];
}

/** 더 읽을 쪽의 쓰임새. product=상품 한 쪽, price=요금 안내, policy=환불·해지·자주 묻는 질문, connect=연동·파는 곳 */
export type PagePurpose = "product" | "price" | "policy" | "connect";
export interface FactPage { purpose: PagePurpose; path: string }

const PRICE_TEXT = /^(?:요금제?|가격(?:\s*(?:안내|정책))?|플랜|pricing|plans?|prices?)$/i;
/** 점수가 높을수록 조건이 적혀 있을 가능성이 크다: 환불·반품 안내 3, 자주 묻는 질문·이용 안내 2, 약관 1 */
const POLICY: Array<[RegExp, RegExp, number]> = [
  [/(?:refund|return|cancel)/i, /환불|반품|교환|해지/, 3],
  [/(?:faq|help|guide(?!line)|support)/i, /자주\s*묻는|FAQ|이용\s*안내|고객\s*센터|도움말/i, 2],
  [/(?:terms|(?<!privacy[-_]?)policy|agreement)/i, /이용\s*약관/, 1],
];
const CONNECT_PATH = /^\/(?:[a-z-]{2,5}\/)?(?:integrations?|apps|connect|developers?|api|stores?|stockists?)\/?(?:[?#]|$)/i;
const CONNECT_TEXT = /^(?:연동|integrations?|앱\s*연동|개발자|API|입점처|판매처|매장\s*안내|stores?|stockists?)$/i;

/** 한 쪽의 링크에서 더 읽을 쪽을 쓰임새마다 하나씩 고른다. 같은 사이트 링크만. */
export function findFactPages(html: string, domain: string): FactPage[] {
  const bare = (h: string) => h.toLowerCase().replace(/^www\./, "");
  const picked = new Map<PagePurpose, { path: string; score: number }>();
  const offer = (purpose: PagePurpose, path: string, score: number) => {
    const cur = picked.get(purpose);
    if (!cur || score > cur.score) picked.set(purpose, { path, score });
  };
  for (const a of anchors(visibleHtml(html))) {
    let u: URL;
    try {
      u = new URL(a.href, `https://${domain}/`);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(u.protocol) || bare(u.hostname) !== bare(domain)) continue;
    const path = u.pathname + u.search;
    if (path === "/") continue;
    let readable = path;
    try {
      readable = decodeURIComponent(path);
    } catch {
      /* 그대로 비교 */
    }
    if (SHOP_LINKS.some((re) => re.test(readable))) offer("product", path, 1);
    if (PRICING_LINKS.some((re) => re.test(readable)) || PRICE_TEXT.test(a.text)) offer("price", path, 1);
    // 개인정보 처리방침, 브랜드 안내는 환불·해지 조건을 적는 쪽이 아니다
    if (!/privacy|brand|개인정보/i.test(`${readable} ${a.text}`)) for (const [byPath, byText, score] of POLICY) if (byPath.test(readable) || byText.test(a.text)) offer("policy", path, score);
    if (CONNECT_PATH.test(readable) || CONNECT_TEXT.test(a.text)) offer("connect", path, 1);
  }
  const order: PagePurpose[] = ["product", "price", "policy", "connect"];
  return order.flatMap((purpose) => (picked.has(purpose) ? [{ purpose, path: picked.get(purpose)!.path }] : []));
}

/**
 * 상품을 파는 곳인지 서비스인지 짐작한다. 쇼핑몰 플랫폼 표식이나 상품 쪽 링크가 있으면 shop.
 * 짐작이 틀려도 다섯 가지 결과는 같다. 배송·후기처럼 가게에만 묻는 항목을 보여 줄지에만 쓴다.
 */
export function guessKind(html: string, path: string, pages: FactPage[]): ShopKind {
  const platform = siteSignals(html).platform;
  if (platform === "cafe24" || platform === "shopify") return "shop";
  if (pages.some((p) => p.purpose === "product")) return "shop";
  // 플랫폼 표식이 없는 자체 제작 가게: 장바구니가 있으면 가게
  // 글자 "장바구니"만으로는 세지 않는다 (쇼핑몰용 서비스 소개 글에도 나온다). 장바구니로 가는 링크여야 한다
  if (anchors(visibleHtml(html)).some((a) => /^(?:장바구니|cart|basket)(?:\s*\(?\d+\)?)?$/i.test(a.text) || /\/(?:cart|basket)(?:[/?.]|$)/i.test(a.href))) return "shop";
  let readable = path;
  try {
    readable = decodeURIComponent(path);
  } catch {
    /* 그대로 */
  }
  return SHOP_LINKS.some((re) => re.test(readable)) ? "shop" : "service";
}
