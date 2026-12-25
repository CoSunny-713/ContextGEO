// 생성 파일: packages/core (저장소 5455013 기준)를 scripts/build-pilot.mjs로 묶은 것. 직접 고치지 마세요.

// packages/core/src/html.ts
function htmlToText(html) {
  return html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<noscript[\s\S]*?<\/noscript>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}
function robotsDisallows(robots, ua, path) {
  const groups = [];
  let cur = null;
  let lastAgent = false;
  for (const raw of robots.split(/\r?\n/)) {
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(raw.replace(/#.*/, "").trim());
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === "user-agent") {
      if (!cur || !lastAgent) groups.push(cur = { agents: [], rules: [] });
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
  const matches = (rule) => {
    const re = new RegExp(`^${rule.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$")}`);
    return re.test(path);
  };
  let best = null;
  for (const r of rules) {
    if (!matches(r.path)) continue;
    if (!best || r.path.length > best.len || r.path.length === best.len && r.allow) best = { allow: r.allow, len: r.path.length };
  }
  return best !== null && !best.allow;
}

// packages/core/src/readiness.ts
var MIN_BODY_CHARS = 500;
function visibleHtml(html, keep = () => false) {
  const open = /<!--|<(script|style|noscript)\b/gi;
  let out = "";
  let from = 0;
  for (let m = open.exec(html); m; m = open.exec(html)) {
    let end;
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
var isJsonLd = (open) => /^<script\b[^>]*application\/ld\+json/i.test(open);
function find(text, re, ok = () => true) {
  const g = new RegExp(re.source, "gi");
  for (let m = g.exec(text); m; m = g.exec(text)) if (ok(m)) return { index: m.index, text: m[0] };
  return null;
}
function snippet(text, h) {
  const lead = text.slice(Math.max(0, h.index - 15), h.index);
  const head = h.index > 15 && lead.includes(" ") ? lead.slice(lead.indexOf(" ") + 1) : lead;
  return `${head}${text.slice(h.index, h.index + h.text.length + 15)}`.trim().slice(0, 80);
}
var PRICE = /(?:₩\s*|\$\s?)\d[\d,.]*|\d+\s*만\s*(?:\d+\s*천)?\s*원|\d{1,3}(?:,\d{3})+\s*원|\d{3,}\s*원/;
var NOT_PRICE_BEFORE = /(배송비|배송료|적립금?|포인트|쿠폰|최소)\s*:?\s*$/;
var NOT_PRICE_AFTER = /^(?:[kmb]\b|\s*(?:이상|이하|미만|초과|적립|할인|쿠폰|구매\s*시|의\s*배송[비료]|(?:총\s*)?누적|million|billion))/i;
var MAX_PRICE_WON = 1e8;
var SHIPPING = /무료\s*배송|배송[비료]\s*(?:는|은|:)?\s*(?:무료|₩?\s*\d[\d,]*\s*원?)|(?:당일|익일)\s*(?:발송|출고|배송)|(?:오늘|내일|모레)\s*(?:도착|출발|발송)|새벽\s*배송|\d\s*(?:영업)?일\s*(?:이내|안에|내)?\s*(?:에\s*)?(?:발송|출고|배송|도착)|(?:배송|출고)(?:은|는|까지|기간|소요|평균|보통|약|결제|후|영업일|평일|기준|[\s:~\-\d]){0,12}\d\s*(?:영업)?일/;
var NOT_SHIPPING_BEFORE = /(왕복|편도|반품|교환)\s*$/;
var REFUND_SHOP = /(?:반품|환불|교환)[^.]{0,40}?(?:\d+\s*일|불가|가능|왕복|배송비)|\d+\s*일\s*(?:이내|안에|내)[^.]{0,20}?(?:반품|환불|교환)/;
var REFUND_SERVICE = /(?:환불|해지|취소)[^.]{0,40}?(?:\d+\s*일|불가|가능|언제든|위약금)|(?:언제든|\d+\s*일\s*(?:이내|안에|내))[^.]{0,20}?(?:환불|해지|취소)/;
var REVIEWS = /(?:후기|리뷰|상품평|구매평)\s*[([]?\s*(\d[\d,]*)(?![\d,]*\s*[.\-/년])|(\d[\d,]*)\s*개?의?\s*(?:후기|리뷰|상품평|구매평)/;
function findPrice(text) {
  return find(text, PRICE, (m) => {
    if (NOT_PRICE_BEFORE.test(text.slice(Math.max(0, m.index - 12), m.index)) || NOT_PRICE_AFTER.test(text.slice(m.index + m[0].length, m.index + m[0].length + 10))) return false;
    return !(/^[\d,\s]+원$/.test(m[0]) && Number(m[0].replace(/[^\d]/g, "")) >= MAX_PRICE_WON);
  });
}
function structuredInfo(html) {
  const out = { product: false, price: null, currency: null };
  const walk = (v, depth) => {
    if (depth > 8 || v === null || typeof v !== "object") return;
    if (Array.isArray(v)) return v.slice(0, 200).forEach((x) => walk(x, depth + 1));
    const o = v;
    const types = [].concat(o["@type"] ?? []);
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
      walk(JSON.parse(m[1]), 0);
    } catch {
    }
  }
  return out;
}
function checkReadability(html, opts) {
  const text = htmlToText(visibleHtml(html));
  const info = structuredInfo(html.includes("ld+json") ? visibleHtml(html, isJsonLd) : "");
  const shop = opts.kind === "shop";
  const missing = (id, detail) => opts.truncated ? { id, status: "unknown", detail: "\uD398\uC774\uC9C0\uAC00 \uAE38\uC5B4\uC11C \uC55E\uBD80\uBD84\uB9CC \uD655\uC778\uD588\uACE0, \uADF8 \uC548\uC5D0\uC11C\uB294 \uBABB \uCC3E\uC558\uC5B4\uC694" } : { id, status: "fail", detail };
  const found = (id, detail, h, value) => ({ id, status: "pass", detail, value: value ?? h.text.trim(), evidence: snippet(text, h) });
  const condition = (id, re, word, name, notAfter) => {
    const h = find(text, re, (m) => !notAfter?.test(text.slice(Math.max(0, m.index - 8), m.index)));
    if (h) return found(id, `${name} \uC870\uAC74\uC774 \uAE00\uC790\uB85C \uC788\uC5B4\uC694`, h);
    return missing(id, word.test(text) ? `\u2018${name}\u2019 \uAE00\uC790\uB294 \uC788\uC9C0\uB9CC \uBA70\uCE60, \uC5BC\uB9C8\uC778\uC9C0\uB294 \uBABB \uCC3E\uC558\uC5B4\uC694` : `${name} \uC870\uAC74\uC744 \uAE00\uC790\uB85C \uBABB \uCC3E\uC558\uC5B4\uC694`);
  };
  const items = [];
  items.push(text.length >= MIN_BODY_CHARS ? { id: "body", status: "pass", detail: `\uAE00\uC790 ${text.length.toLocaleString("en-US")}\uC790\uB97C \uC77D\uC5C8\uC5B4\uC694` } : missing("body", `\uC77D\uD78C \uAE00\uC790\uAC00 ${text.length}\uC790\uBFD0\uC774\uC5D0\uC694. \uC124\uBA85\uC774 \uC774\uBBF8\uC9C0\uB85C \uB418\uC5B4 \uC788\uAC70\uB098, \uD398\uC774\uC9C0\uAC00 \uC5F4\uB9B0 \uB4A4\uC5D0 \uBD88\uB7EC\uC624\uB294 \uBC29\uC2DD\uC77C \uC218 \uC788\uC5B4\uC694`));
  const price = findPrice(text);
  if (price) items.push(found("price", "\uAC00\uACA9\uC774 \uAE00\uC790\uB85C \uC788\uC5B4\uC694", price));
  else if (info.price !== null) items.push({ id: "price", status: "pass", detail: "\uBCF8\uBB38\uC5D0\uB294 \uC5C6\uACE0 \uAD6C\uC870\uD654 \uB370\uC774\uD130\uC5D0\uB9CC \uC788\uC5B4\uC694", value: info.price, evidence: info.price });
  else items.push(missing("price", "\uAC00\uACA9\uC744 \uAE00\uC790\uB85C \uBABB \uCC3E\uC558\uC5B4\uC694"));
  if (shop) items.push(condition("shipping", SHIPPING, /배송/, "\uBC30\uC1A1", NOT_SHIPPING_BEFORE));
  items.push(shop ? condition("refund", REFUND_SHOP, /반품|환불|교환/, "\uBC18\uD488\xB7\uAD50\uD658") : condition("refund", REFUND_SERVICE, /환불|해지|취소/, "\uD658\uBD88\xB7\uD574\uC9C0"));
  if (shop) {
    const h = find(text, REVIEWS, (m) => Number((m[1] ?? m[2] ?? "0").replace(/,/g, "")) > 0);
    items.push(h ? found("reviews", "\uD6C4\uAE30 \uC218\uAC00 \uAE00\uC790\uB85C \uC788\uC5B4\uC694", h, `${/\d[\d,]*/.exec(h.text)[0]}\uAC1C`) : missing("reviews", "\uD6C4\uAE30 \uC218\uB97C \uBABB \uCC3E\uC558\uC5B4\uC694. \uC544\uC9C1 \uD6C4\uAE30\uAC00 \uC5C6\uAC70\uB098, \uD6C4\uAE30\uB97C \uB098\uC911\uC5D0 \uBD88\uB7EC\uC624\uB294 \uBC29\uC2DD\uC77C \uC218 \uC788\uC5B4\uC694"));
  }
  items.push(info.product ? { id: "structured", status: "pass", detail: "\uC0C1\uD488 \uAD6C\uC870\uD654 \uB370\uC774\uD130(JSON-LD)\uAC00 \uC788\uC5B4\uC694", reference: true } : { ...missing("structured", "\uC0C1\uD488 \uAD6C\uC870\uD654 \uB370\uC774\uD130(JSON-LD)\uB294 \uC5C6\uC5B4\uC694"), reference: true });
  return items;
}
var SHOP_LINKS = [
  /\/product\/detail\.html\?(?:.*&)?product_no=\d+/i,
  // 카페24
  /\/product\/detail\/?\?\w+=\w+/i,
  /\/product\/[^/?#]+\/\d+(?:\/|$)/i,
  // 카페24 검색엔진용 주소
  /\/shop_view\/?\?(?:.*&)?idx=\d+/i,
  // 아임웹
  /^\/\d+\/?\?idx=\d+$/i,
  // 아임웹
  /\/goods\/goods_view\.php\?(?:.*&)?goodsno=\d+/i,
  // 고도몰
  /\/shop\/shopdetail\.html\?(?:.*&)?branduid=/i,
  // 메이크샵
  /\/(?:products|goods|items?)\/(?!list|search|category|all(?:\/|$))[^/?#]+/i
];
var PRICING_LINKS = [/^\/(?:[a-z-]{2,5}\/)?(?:pricing|prices?|plans?|요금제?|가격)\/?(?:[?#]|$)/i];
function findDetailPath(html, domain, kind) {
  const bare = (h) => h.toLowerCase().replace(/^www\./, "");
  for (const m of html.matchAll(/<a\b[^>]*?\shref\s*=\s*["']([^"']{1,1000})["']/gi)) {
    if (!/product|goods|item|idx=|shopdetail|pric|plan|%|요금|가격/i.test(m[1])) continue;
    let u;
    try {
      u = new URL(m[1].replace(/&amp;/g, "&"), `https://${domain}/`);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(u.protocol) || bare(u.hostname) !== bare(domain)) continue;
    const path = u.pathname + u.search;
    let readable = path;
    try {
      readable = decodeURIComponent(path);
    } catch {
    }
    if ((kind === "shop" ? SHOP_LINKS : PRICING_LINKS).some((re) => re.test(readable))) return path;
  }
  return null;
}
function siteSignals(html) {
  const platform = /vendor-cdn\.imweb\.me\//i.test(html) ? "imweb" : /\bEC_(?:ROOT_DOMAIN|GLOBAL_INFO|GLOBAL_DATETIME)\b/.test(html) ? "cafe24" : /(?:src|href)\s*=\s*["'](?:https?:)?\/\/cdn\.shopify\.com\//i.test(html) ? "shopify" : null;
  return { platform, kakaoChannel: /https?:\/\/pf\.kakao\.com\/_/i.test(html) };
}

// packages/core/src/sitefacts.ts
var FACT_IDS = ["what", "price", "trial", "where", "cancel"];
var MIN_WHAT_CHARS = 20;
var TRIAL = /\d+\s*(?:일|주|개월|달)\s*(?:간|동안)?\s*무료(?!\s*배송)|무료\s*(?:체험|플랜|요금제|버전|샘플|로\s*(?:시작|사용|이용|써))|(?:체험판|샘플|견본|테스터)\s*(?:신청|제공|증정|받기|키트)|free\s*(?:trial|plan|tier|forever)|(?:start|try|get\s*started)\s*(?:it\s*)?(?:for\s*)?free|\d+[-\s]day\s*(?:free\s*)?trial/;
var TOOL = "Slack|\uC2AC\uB799|Notion|\uB178\uC158|Zapier|\uC7AC\uD53C\uC5B4|Zoom|Google\\s*(?:Calendar|Drive|Meet|Sheets|Workspace)|\uAD6C\uAE00\\s*(?:\uCE98\uB9B0\uB354|\uB4DC\uB77C\uC774\uBE0C|\uBBF8\uD2B8|\uC2DC\uD2B8|\uC6CC\uD06C\uC2A4\uD398\uC774\uC2A4)|(?:Microsoft\\s*)?Teams|\uD300\uC988|Jira|\uC9C0\uB77C|GitHub|\uAE43\uD5C8\uBE0C|Figma|\uD53C\uADF8\uB9C8|Salesforce|\uC138\uC77C\uC988\uD3EC\uC2A4|HubSpot|\uD5C8\uBE0C\uC2A4\uD31F|\uCE74\uCE74\uC624\uD1A1|\uCE74\uCE74\uC624\uC6CC\uD06C|\uB124\uC774\uBC84\\s*\uC6CD\uC2A4|\uC794\uB514|JANDI|\uB450\uB808\uC774|Shopify|\uCE74\uD39824|\uC544\uC784\uC6F9|n8n";
var LINK_WORD = "\uC5F0\uB3D9|\uD1B5\uD569|integrat\\w*|\uD50C\uB7EC\uADF8\uC778|plug-?in|add-?on|\uD655\uC7A5\\s*\uD504\uB85C\uADF8\uB7A8";
var CONNECT = new RegExp(`(?:${LINK_WORD})[^.]{0,40}?(?:${TOOL})|(?:${TOOL})[^.]{0,40}?(?:${LINK_WORD})|(?:open|\uC624\uD508|rest|\uACF5\uAC1C)\\s*API|API\\s*(?:\uBB38\uC11C|\uC81C\uACF5|\uC5F0\uB3D9|\uD0A4)|\uC6F9\uD6C5|webhooks?`);
var SOLD_AT = /(?:입점|판매)처|(?:오프라인\s*)?매장\s*(?:안내|찾기|위치)|store\s*locator|stockists?/;
var MARKET_HOSTS = [
  [/(?:smartstore|brand)\.naver\.com/i, "\uB124\uC774\uBC84 \uC2A4\uD1A0\uC5B4"],
  [/(?:^|\.)coupang\.com/i, "\uCFE0\uD321"],
  [/(?:store|gift)\.kakao\.com/i, "\uCE74\uCE74\uC624 \uC120\uBB3C\uD558\uAE30\xB7\uD1A1\uC2A4\uD1A0\uC5B4"],
  [/(?:^|\.)29cm\.co\.kr/i, "29CM"],
  [/(?:^|\.)musinsa\.com/i, "\uBB34\uC2E0\uC0AC"],
  [/(?:^|\.)kurly\.com/i, "\uCEEC\uB9AC"],
  [/(?:^|\.)oliveyoung\.co\.kr/i, "\uC62C\uB9AC\uBE0C\uC601"],
  [/(?:^|\.)11st\.co\.kr/i, "11\uBC88\uAC00"],
  [/(?:^|\.)gmarket\.co\.kr/i, "G\uB9C8\uCF13"],
  [/(?:^|\.)ohou\.se/i, "\uC624\uB298\uC758\uC9D1"],
  [/(?:^|\.)amazon\.[a-z.]+/i, "\uC544\uB9C8\uC874"]
];
function anchors(html) {
  const out = [];
  for (const m of html.matchAll(/<a\b[^>]*?\shref\s*=\s*["']([^"']{1,1000})["'][^>]*>([^]{0,300}?)<\/a>/gi)) {
    out.push({ href: m[1].replace(/&amp;/g, "&"), text: m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) });
    if (out.length >= 600) break;
  }
  return out;
}
function metaContent(html, key) {
  const tag = new RegExp(`<meta\\b[^>]*(?:name|property)\\s*=\\s*["']${key}["'][^>]*>`, "i").exec(html);
  const c = tag && /\scontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag[0]);
  const v = c ? (c[1] ?? c[2] ?? "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim() : "";
  return v || null;
}
function whatLine(html) {
  const d = metaContent(html, "description") ?? metaContent(html, "og:description");
  if (d && d.length >= MIN_WHAT_CHARS) return d;
  const h1 = /<h1\b[^>]*>([^]{0,400}?)<\/h1>/i.exec(html);
  const t = h1 ? h1[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : "";
  return t.length >= MIN_WHAT_CHARS ? t : null;
}
var plain = (s) => s.replace(/&(?:amp;)?(gt|lt|quot|#39);/g, (_, k) => ({ gt: ">", lt: "<", quot: '"', "#39": "'" })[k]);
var notLicense = (text) => (m) => !/비독점|양도|라이선스|license/i.test(text.slice(Math.max(0, m.index - 30), m.index + m[0].length + 30));
function readFacts(pages) {
  const read = pages.map((p) => {
    const shown = visibleHtml(p.html);
    return { ...p, shown, text: htmlToText(shown) };
  });
  const unsure = read.length === 0 || read.some((p) => p.truncated);
  const fact = (id, first, ...looks) => {
    const rank = (p) => p.purpose !== void 0 && first.includes(p.purpose) ? first.indexOf(p.purpose) : first.length;
    const ordered = read.map((p, i) => ({ p, i })).sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i).map((x) => x.p);
    for (const look of looks) {
      for (const p of ordered) {
        const hit = look(p);
        if (hit) return { id, status: "pass", value: plain(hit.value).slice(0, 80), evidence: plain(hit.evidence).slice(0, 80), page: p.url };
      }
    }
    return { id, status: unsure ? "unknown" : "fail" };
  };
  const byText = (h, text) => h ? { value: h.text.trim(), evidence: snippet(text, h) } : null;
  return [
    fact("what", [], (p) => {
      const line = whatLine(p.html);
      return line ? { value: line, evidence: line } : null;
    }),
    // 본문 글자를 읽은 쪽 전부에서 먼저 찾고, 없을 때만 구조화 데이터를 쓴다
    fact("price", ["price", "product"], (p) => byText(findPrice(p.text), p.text), (p) => {
      const info = p.html.includes("ld+json") ? structuredInfo(visibleHtml(p.html, isJsonLd)) : null;
      const n = Number(info?.price);
      if (!info?.price || !(n > 0) || !info.currency && n < 100) return null;
      const value = info.currency ? `${info.price} ${info.currency}` : info.price;
      return { value, evidence: value };
    }),
    fact("trial", ["price", "product"], (p) => byText(find(p.text, TRIAL), p.text)),
    fact("where", ["connect"], (p) => {
      const h = byText(find(p.text, CONNECT) ?? find(p.text, SOLD_AT), p.text);
      if (h) return h;
      for (const a of anchors(p.shown)) {
        if (!/^https?:\/\//i.test(a.href)) continue;
        let host;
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
    fact("cancel", ["policy", "price", "product"], (p) => byText(find(p.text, REFUND_SERVICE, notLicense(p.text)) ?? find(p.text, REFUND_SHOP, notLicense(p.text)), p.text))
  ];
}
var PRICE_TEXT = /^(?:요금제?|가격(?:\s*(?:안내|정책))?|플랜|pricing|plans?|prices?)$/i;
var POLICY = [
  [/(?:refund|return|cancel)/i, /환불|반품|교환|해지/, 3],
  [/(?:faq|help|guide(?!line)|support)/i, /자주\s*묻는|FAQ|이용\s*안내|고객\s*센터|도움말/i, 2],
  [/(?:terms|(?<!privacy[-_]?)policy|agreement)/i, /이용\s*약관/, 1]
];
var CONNECT_PATH = /^\/(?:[a-z-]{2,5}\/)?(?:integrations?|apps|connect|developers?|api|stores?|stockists?)\/?(?:[?#]|$)/i;
var CONNECT_TEXT = /^(?:연동|integrations?|앱\s*연동|개발자|API|입점처|판매처|매장\s*안내|stores?|stockists?)$/i;
function findFactPages(html, domain) {
  const bare = (h) => h.toLowerCase().replace(/^www\./, "");
  const picked = /* @__PURE__ */ new Map();
  const offer = (purpose, path, score) => {
    const cur = picked.get(purpose);
    if (!cur || score > cur.score) picked.set(purpose, { path, score });
  };
  for (const a of anchors(visibleHtml(html))) {
    let u;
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
    }
    if (SHOP_LINKS.some((re) => re.test(readable))) offer("product", path, 1);
    if (PRICING_LINKS.some((re) => re.test(readable)) || PRICE_TEXT.test(a.text)) offer("price", path, 1);
    if (!/privacy|brand|개인정보/i.test(`${readable} ${a.text}`)) {
      for (const [byPath, byText, score] of POLICY) if (byPath.test(readable) || byText.test(a.text)) offer("policy", path, score);
    }
    if (CONNECT_PATH.test(readable) || CONNECT_TEXT.test(a.text)) offer("connect", path, 1);
  }
  const order = ["product", "price", "policy", "connect"];
  return order.flatMap((purpose) => picked.has(purpose) ? [{ purpose, path: picked.get(purpose).path }] : []);
}
function guessKind(html, path, pages) {
  const platform = siteSignals(html).platform;
  if (platform === "cafe24" || platform === "shopify") return "shop";
  if (pages.some((p) => p.purpose === "product")) return "shop";
  if (anchors(visibleHtml(html)).some((a) => /^(?:장바구니|cart|basket)(?:\s*\(?\d+\)?)?$/i.test(a.text) || /\/(?:cart|basket)(?:[/?.]|$)/i.test(a.href))) return "shop";
  let readable = path;
  try {
    readable = decodeURIComponent(path);
  } catch {
  }
  return SHOP_LINKS.some((re) => re.test(readable)) ? "shop" : "service";
}
export {
  FACT_IDS,
  checkReadability,
  findDetailPath,
  findFactPages,
  guessKind,
  readFacts,
  robotsDisallows,
  siteSignals
};
