import { htmlToText } from "./html";

/**
 * AI 비서 점검 · 읽히기. 페이지 하나에 사는 데 필요한 정보가 글자로 있는지 규칙으로만 본다 (AI 호출 0, 점수에 넣지 않음).
 * 낱말이 아니라 조건을 본다: "환불정책" 링크만 있으면 조건이 없는 것으로 센다.
 * 각 항목이 AI의 선택을 바꾸는지는 아직 시험 전이다. 화면에서 "고치면 뽑힌다"고 말하지 않는다.
 */
export type ShopKind = "shop" | "service";
export type ReadItemId = "body" | "price" | "shipping" | "refund" | "reviews" | "structured";
export interface ReadItem {
  id: ReadItemId;
  status: "pass" | "fail" | "unknown";
  detail: string;
  /** 한 줄로 보여 줄 값: "18,000원", "7일 이내 반품" */
  value?: string;
  /** 페이지에서 실제로 찾은 글자 (사람이 맞는지 눈으로 확인하게) */
  evidence?: string;
  /** 참고 항목: 못 찾아도 할 일로 권하지 않는다 */
  reference?: boolean;
}

export const MIN_BODY_CHARS = 500;

/**
 * 화면에 안 나오는 덩어리(주석, script, style, noscript)를 앞에서부터 한 번만 훑어 뺀다.
 * htmlToText는 주석 속 글자를 남긴다. 닫히지 않은 덩어리는 끝까지 버린다 (정규식 되돌아보기로 느려지지 않게).
 */
export function visibleHtml(html: string, keep: (open: string) => boolean = () => false): string {
  const open = /<!--|<(script|style|noscript)\b/gi;
  let out = "";
  let from = 0;
  for (let m = open.exec(html); m; m = open.exec(html)) {
    let end: number;
    if (m[1]) {
      const close = new RegExp(`</${m[1]}\\s*>`, "gi");
      close.lastIndex = m.index;
      end = close.exec(html) ? close.lastIndex : html.length;
      if (keep(html.slice(m.index, m.index + 200))) {
        open.lastIndex = end;
        continue;
      }
    } else {
      const c = html.indexOf("-->", m.index + 4);
      end = c < 0 ? html.length : c + 3;
    }
    out += `${html.slice(from, m.index)} `;
    from = end;
    open.lastIndex = end;
  }
  return out + html.slice(from);
}
export const isJsonLd = (open: string) => /^<script\b[^>]*application\/ld\+json/i.test(open);

export interface Hit { index: number; text: string }

export function find(text: string, re: RegExp, ok: (m: RegExpExecArray) => boolean = () => true): Hit | null {
  const g = new RegExp(re.source, "gi");
  for (let m = g.exec(text); m; m = g.exec(text)) if (ok(m)) return { index: m.index, text: m[0] };
  return null;
}

export function snippet(text: string, h: Hit): string {
  const lead = text.slice(Math.max(0, h.index - 15), h.index);
  // 앞이 낱말 중간에서 잘렸으면 다음 빈칸부터
  const head = h.index > 15 && lead.includes(" ") ? lead.slice(lead.indexOf(" ") + 1) : lead;
  return `${head}${text.slice(h.index, h.index + h.text.length + 15)}`.trim().slice(0, 80);
}

const PRICE = /(?:₩\s*|\$\s?)\d[\d,.]*|\d+\s*만\s*(?:\d+\s*천)?\s*원|\d{1,3}(?:,\d{3})+\s*원|\d{3,}\s*원/;
/** 배송비·적립금·쿠폰·무료배송 기준액은 상품 가격이 아니다 */
const NOT_PRICE_BEFORE = /(배송비|배송료|적립금?|포인트|쿠폰|최소)\s*:?\s*$/;
const NOT_PRICE_AFTER = /^(?:[kmb]\b|\s*(?:이상|이하|미만|초과|적립|할인|쿠폰|구매\s*시|의?\s*배송[비료]|(?:총\s*)?누적|million|billion))/i;
/** 이보다 큰 원 금액은 상품·요금 가격이 아니라 누적 거래액·매출 같은 숫자로 본다 [추론] */
const MAX_PRICE_WON = 100_000_000;
const SHIPPING = /무료\s*배송|배송[비료]\s*(?:는|은|:)?\s*(?:무료|₩?\s*\d[\d,]*\s*원?)|(?:당일|익일)\s*(?:발송|출고|배송)|(?:오늘|내일|모레)\s*(?:도착|출발|발송)|새벽\s*배송|\d\s*(?:영업)?일\s*(?:이내|안에|내)?\s*(?:에\s*)?(?:발송|출고|배송|도착)|(?:배송|출고)(?:은|는|까지|기간|소요|평균|보통|약|결제|후|영업일|평일|기준|[\s:~\-\d]){0,12}\d\s*(?:영업)?일/;
/** 왕복·반품 배송비는 배송 조건이 아니라 반품 조건이다 */
const NOT_SHIPPING_BEFORE = /(왕복|편도|반품|교환)\s*$/;
export const REFUND_SHOP = /(?:반품|환불|교환)[^.]{0,40}?(?:\d+\s*일|불가|가능|왕복|배송비)|\d+\s*일\s*(?:이내|안에|내)[^.]{0,20}?(?:반품|환불|교환)/;
export const REFUND_SERVICE = /(?:환불|해지|취소)[^.]{0,40}?(?:\d+\s*일|불가|가능|언제든|위약금)|(?:언제든|\d+\s*일\s*(?:이내|안에|내))[^.]{0,20}?(?:환불|해지|취소)/;
const REVIEWS = /(?:후기|리뷰|상품평|구매평)\s*[([]?\s*(\d[\d,]*)(?![\d,]*\s*[.\-/년])|(\d[\d,]*)\s*개?의?\s*(?:후기|리뷰|상품평|구매평)/;

/** 본문 글자에서 상품·요금 가격 하나. 배송비·적립금·쿠폰 금액은 건너뛴다 */
export function findPrice(text: string): Hit | null {
  return find(text, PRICE, (m) => {
    if (NOT_PRICE_BEFORE.test(text.slice(Math.max(0, m.index - 12), m.index)) || NOT_PRICE_AFTER.test(text.slice(m.index + m[0].length, m.index + m[0].length + 10))) return false;
    return !(/^[\d,\s]+원$/.test(m[0]) && Number(m[0].replace(/[^\d]/g, "")) >= MAX_PRICE_WON);
  });
}

/** JSON-LD에서 Product·Offer와 가격을 찾는다. 깨진 JSON은 건너뛴다. */
export function structuredInfo(html: string): { product: boolean; price: string | null; currency: string | null } {
  const out = { product: false, price: null as string | null, currency: null as string | null };
  const walk = (v: unknown, depth: number): void => {
    if (depth > 8 || v === null || typeof v !== "object") return;
    if (Array.isArray(v)) return v.slice(0, 200).forEach((x) => walk(x, depth + 1));
    const o = v as Record<string, unknown>;
    const types = ([] as unknown[]).concat(o["@type"] ?? []);
    if (types.some((t) => t === "Product" || t === "ProductGroup" || t === "SoftwareApplication")) out.product = true;
    if (types.some((t) => t === "Offer" || t === "AggregateOffer")) {
      const p = o.price ?? o.lowPrice;
      if (out.price === null && (typeof p === "string" || typeof p === "number") && /\d/.test(String(p))) {
        out.price = String(p).slice(0, 30);
        out.currency = typeof o.priceCurrency === "string" && /^[A-Za-z]{3}$/.test(o.priceCurrency) ? o.priceCurrency.toUpperCase() : null;
      }
    }
    Object.values(o).forEach((x) => walk(x, depth + 1));
  };
  for (const m of html.matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      walk(JSON.parse(m[1]!), 0);
    } catch {
      /* 깨진 구조화 정보 */
    }
  }
  return out;
}

export function checkReadability(html: string, opts: { kind: ShopKind; truncated: boolean }): ReadItem[] {
  const text = htmlToText(visibleHtml(html));
  const info = structuredInfo(html.includes("ld+json") ? visibleHtml(html, isJsonLd) : "");
  const shop = opts.kind === "shop";
  // 끝까지 읽지 못한 페이지에서 못 찾은 것은 없다고 말하지 않는다
  const missing = (id: ReadItemId, detail: string): ReadItem =>
    opts.truncated ? { id, status: "unknown", detail: "페이지가 길어서 앞부분만 확인했고, 그 안에서는 못 찾았어요" } : { id, status: "fail", detail };
  const found = (id: ReadItemId, detail: string, h: Hit, value?: string): ReadItem => ({ id, status: "pass", detail, value: value ?? h.text.trim(), evidence: snippet(text, h) });
  const condition = (id: ReadItemId, re: RegExp, word: RegExp, name: string, notAfter?: RegExp): ReadItem => {
    const h = find(text, re, (m) => !notAfter?.test(text.slice(Math.max(0, m.index - 8), m.index)));
    if (h) return found(id, `${name} 조건이 글자로 있어요`, h);
    return missing(id, word.test(text) ? `‘${name}’ 글자는 있지만 며칠, 얼마인지는 못 찾았어요` : `${name} 조건을 글자로 못 찾았어요`);
  };

  const items: ReadItem[] = [];
  items.push(text.length >= MIN_BODY_CHARS
    ? { id: "body", status: "pass", detail: `글자 ${text.length.toLocaleString("en-US")}자를 읽었어요` }
    : missing("body", `읽힌 글자가 ${text.length}자뿐이에요. 설명이 이미지로 되어 있거나, 페이지가 열린 뒤에 불러오는 방식일 수 있어요`));

  const price = findPrice(text);
  if (price) items.push(found("price", "가격이 글자로 있어요", price));
  else if (info.price !== null) items.push({ id: "price", status: "pass", detail: "본문에는 없고 구조화 데이터에만 있어요", value: info.price, evidence: info.price });
  else items.push(missing("price", "가격을 글자로 못 찾았어요"));

  if (shop) items.push(condition("shipping", SHIPPING, /배송/, "배송", NOT_SHIPPING_BEFORE));
  items.push(shop ? condition("refund", REFUND_SHOP, /반품|환불|교환/, "반품·교환") : condition("refund", REFUND_SERVICE, /환불|해지|취소/, "환불·해지"));
  if (shop) {
    const h = find(text, REVIEWS, (m) => Number((m[1] ?? m[2] ?? "0").replace(/,/g, "")) > 0);
    items.push(h ? found("reviews", "후기 수가 글자로 있어요", h, `${/\d[\d,]*/.exec(h.text)![0]}개`) : missing("reviews", "후기 수를 못 찾았어요. 아직 후기가 없거나, 후기를 나중에 불러오는 방식일 수 있어요"));
  }
  items.push(info.product
    ? { id: "structured", status: "pass", detail: "상품 구조화 데이터(JSON-LD)가 있어요", reference: true }
    : { ...missing("structured", "상품 구조화 데이터(JSON-LD)는 없어요"), reference: true });
  return items;
}

export const SHOP_LINKS = [
  /\/product\/detail\.html\?(?:.*&)?product_no=\d+/i, // 카페24
  /\/product\/detail\/?\?\w+=\w+/i,
  /\/product\/[^/?#]+\/\d+(?:\/|$)/i, // 카페24 검색엔진용 주소
  /\/shop_view\/?\?(?:.*&)?idx=\d+/i, // 아임웹
  /^\/\d+\/?\?idx=\d+$/i, // 아임웹
  /\/goods\/goods_view\.php\?(?:.*&)?goodsno=\d+/i, // 고도몰
  /\/shop\/shopdetail\.html\?(?:.*&)?branduid=/i, // 메이크샵
  /\/(?:products|goods|items?)\/(?!list|search|category|all(?:\/|$))[^/?#]+/i,
];
export const PRICING_LINKS = [/^\/(?:[a-z-]{2,5}\/)?(?:pricing|prices?|plans?|요금제?|가격)\/?(?:[?#]|$)/i];

/** 첫 화면에서 상품(또는 요금) 페이지 하나를 고른다. 같은 사이트 링크만. */
export function findDetailPath(html: string, domain: string, kind: ShopKind): string | null {
  const bare = (h: string) => h.toLowerCase().replace(/^www\./, "");
  for (const m of html.matchAll(/<a\b[^>]*?\shref\s*=\s*["']([^"']{1,1000})["']/gi)) {
    if (!/product|goods|item|idx=|shopdetail|pric|plan|%|요금|가격/i.test(m[1]!)) continue; // 주소 해석은 후보만 (CPU)
    let u: URL;
    try {
      u = new URL(m[1]!.replace(/&amp;/g, "&"), `https://${domain}/`);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(u.protocol) || bare(u.hostname) !== bare(domain)) continue;
    const path = u.pathname + u.search;
    let readable = path;
    try {
      readable = decodeURIComponent(path);
    } catch {
      /* 그대로 비교 */
    }
    if ((kind === "shop" ? SHOP_LINKS : PRICING_LINKS).some((re) => re.test(readable))) return path;
  }
  return null;
}

/** 입구와 관련된 사이트 신호. 표식은 글자 언급이 아니라 그 플랫폼이 넣는 스크립트로만 본다 (출처: docs/DECISIONS.md 2026-12-25). */
export type Platform = "imweb" | "cafe24" | "shopify";
export interface SiteSignals { platform: Platform | null; kakaoChannel: boolean }
export function siteSignals(html: string): SiteSignals {
  const platform: Platform | null = /vendor-cdn\.imweb\.me\//i.test(html) ? "imweb"
    : /\bEC_(?:ROOT_DOMAIN|GLOBAL_INFO|GLOBAL_DATETIME)\b/.test(html) ? "cafe24"
      : /(?:src|href)\s*=\s*["'](?:https?:)?\/\/cdn\.shopify\.com\//i.test(html) ? "shopify" : null;
  return { platform, kakaoChannel: /https?:\/\/pf\.kakao\.com\/_/i.test(html) };
}

/**
 * /.well-known/poppy.json (Personal Agent Protocol 1.0). 필수: protocol_version, organization.name·domain, agent·apis·web 중 하나.
 * domain은 파일을 실제로 준 호스트와 같아야 한다. https://personalagentprotocol.org/docs/1.0/spec
 */
export type PoppyState = "ok" | "closed" | "invalid" | "none" | "unknown";
export function parsePoppy(body: string, host: string): Exclude<PoppyState, "unknown"> {
  if (/^\s*</.test(body)) return "none"; // 없는 주소에 첫 화면 HTML을 돌려주는 사이트
  let v: unknown;
  try {
    v = JSON.parse(body);
  } catch {
    return "invalid";
  }
  const isObj = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === "object" && !Array.isArray(x);
  if (!isObj(v) || typeof v.protocol_version !== "string" || !/^\d+\.\d+$/.test(v.protocol_version)) return "invalid";
  const org = v.organization;
  if (!isObj(org) || typeof org.name !== "string" || !org.name || typeof org.domain !== "string" || org.domain.toLowerCase() !== host.toLowerCase()) return "invalid";
  if (v.agent === undefined && v.apis === undefined && v.web === undefined) return "invalid";
  return isObj(v.web) && v.web.disabled === true ? "closed" : "ok";
}
