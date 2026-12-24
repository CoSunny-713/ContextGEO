// 생성 파일: packages/core (저장소 b675a82 기준)를 scripts/build-pilot.mjs로 묶은 것. 직접 고치지 마세요.

// packages/core/src/spec.ts
var SPEC_VERSION = "v4.1";
var MEASUREMENT_SPEC = {
  version: SPEC_VERSION,
  /** [결정] Haiku급 고정. 모델 ID를 바꾸면 방법론 페이지에 날짜와 함께 기록. */
  engine: "claude",
  model: "claude-haiku-5-5",
  /**
   * 기본형(직접 호출)을 쓴다. 20260209 이후 버전의 동적 필터링은 검색 결과를 코드 실행 안에서 걸러 모델에 넘기므로,
   * 우리가 저장하는 "검색 결과에 있었나" 관측의 뜻이 달라진다. 파일럿과 같은 조건 유지 (docs/DECISIONS.md 2026-12-08).
   */
  webSearchTool: "web_search_20250305",
  webSearchMaxUses: 3,
  /** 파일럿(pilot-2026-11-28)과 동일 조건: 시스템 프롬프트 없음, effort low, 한국 위치 */
  effort: "low",
  userLocation: { type: "approximate", country: "KR", timezone: "Asia/Seoul" },
  maxTokens: 4e3,
  category: { prompts: 10, runs: 2 },
  // 10 × 2 = 20응답 / 주
  brand: { prompts: 3, runs: 1 },
  /** 주간 측정을 며칠에 나눠 실행하나. 같은 질문의 두 번째 실행은 다른 날에 돈다. 첫 측정은 나누지 않고 즉시. */
  spreadDays: 7,
  /** 점수에 쓰는 표본: 최근 3회 측정 누적 (최대 60응답) */
  rollingRuns: 3,
  /** 정확도: 판정 가능한 주장이 이 수 미만이면 보류 */
  minAccuracyClaims: 3,
  /**
   * 같은 질문 반복 응답의 상관(ICC) 하한 [가정]. 레드팀 2-1에서 0.3~0.7로 가정.
   * 데이터로 추정한 값이 이보다 작으면 이 값을 쓴다 → 범위를 좁게 잡지 않는다. 파일럿 실측 후 교체.
   */
  iccFloor: 0.3
};
var DOCS_CHECK_COUNT = 6;
var DOCS_SCORED_IDS = ["robots_ai_bots", "indexable", "text_basics", "listed_on_cited_sites"];
var DOCS_SCORED_COUNT = DOCS_SCORED_IDS.length;

// packages/core/src/wilson.ts
function wilson(k, n, z2 = 1.96) {
  if (!Number.isInteger(k) || !Number.isInteger(n) || k < 0 || n < 0 || k > n) {
    throw new RangeError(`invalid k=${k}, n=${n}`);
  }
  if (n === 0) return { low: 0, high: 1 };
  const p = k / n;
  const z22 = z2 * z2;
  const denom = 1 + z22 / n;
  const center = (p + z22 / (2 * n)) / denom;
  const half = z2 * Math.sqrt(p * (1 - p) / n + z22 / (4 * n * n)) / denom;
  return { low: Math.max(0, center - half), high: Math.min(1, center + half) };
}

// packages/core/src/interval.ts
function wilsonReal(p, n, z2 = 1.96) {
  if (n <= 0) return { low: 0, high: 1 };
  const z22 = z2 * z2;
  const denom = 1 + z22 / n;
  const center = (p + z22 / (2 * n)) / denom;
  const half = z2 * Math.sqrt(p * (1 - p) / n + z22 / (4 * n * n)) / denom;
  return { low: Math.max(0, center - half), high: Math.min(1, center + half) };
}
function estimateIcc(obs) {
  const groups = /* @__PURE__ */ new Map();
  for (const o of obs) {
    const g = groups.get(o.cluster) ?? { m: 0, k: 0 };
    g.m++;
    if (o.hit) g.k++;
    groups.set(o.cluster, g);
  }
  const G = groups.size;
  const N = obs.length;
  if (G < 2 || N - G < 1) return null;
  const p = obs.filter((o) => o.hit).length / N;
  let ssb = 0, ssw = 0, sumM2 = 0;
  for (const { m, k } of groups.values()) {
    const pi = k / m;
    ssb += m * (pi - p) ** 2;
    ssw += m * pi * (1 - pi);
    sumM2 += m * m;
  }
  const msb = ssb / (G - 1);
  const msw = ssw / (N - G);
  const m0 = (N - sumM2 / N) / (G - 1);
  const den = msb + (m0 - 1) * msw;
  if (den <= 0) return null;
  return Math.max(0, Math.min(1, (msb - msw) / den));
}
function clusteredRate(obs, iccFloor = MEASUREMENT_SPEC.iccFloor) {
  const n = obs.length;
  const k = obs.filter((o) => o.hit).length;
  const clusters = new Set(obs.map((o) => o.cluster)).size;
  const rate = n === 0 ? 0 : k / n;
  const icc = Math.max(iccFloor, estimateIcc(obs) ?? iccFloor);
  const mBar = clusters === 0 ? 1 : n / clusters;
  const deff = 1 + (mBar - 1) * icc;
  const nEff = n / deff;
  return { k, n, rate, interval: wilsonReal(rate, nEff), clusters, icc, deff, nEff };
}
function compareRates(now, before, z2 = 1.96) {
  if (now.n === 0 || before.n === 0) return "same";
  const pooled = (now.k + before.k) / (now.n + before.n);
  if (pooled === 0 || pooled === 1) return "same";
  const se = Math.sqrt(pooled * (1 - pooled) * (now.deff / now.n + before.deff / before.n));
  const d = now.rate - before.rate;
  if (Math.abs(d) <= z2 * se) return "same";
  return d > 0 ? "up" : "down";
}
function compareTotals(now, before, z2 = 1.96) {
  const seNow = (now.high - now.low) / (2 * z2);
  const seBefore = (before.high - before.low) / (2 * z2);
  const se = Math.sqrt(seNow ** 2 + seBefore ** 2);
  const d = now.total - before.total;
  if (se === 0) return d === 0 ? "same" : d > 0 ? "up" : "down";
  if (Math.abs(d) <= z2 * se) return "same";
  return d > 0 ? "up" : "down";
}

// packages/core/src/scoring-config.ts
var DEFAULT_SCORING = {
  // s2 (2026-11-29 사용자 결정): 정확도를 총점에서 뺌. 정답을 회사가 직접 정해 맞춰 넣으면 100%가 되고,
  // 등장 0번이어도 기본기+정확도만으로 대리(35)에 닿았다 (레드팀 2-6). 정확도는 "AI가 틀리게 말한 것 N건"으로 따로 보여준다.
  // 나머지 네 지표는 s1의 비율(10:30:20:15)을 정수로 반올림해 100점에 맞춤 → 기존 "정확도 미확인 환산"과 지표별 0.4점 이내 차이.
  // s3 (2026-11-29 레드팀 3-6 승인): 기본기 6항목 중 근거 약한 2개(수치·외부 출처)를 점수에서 빼 4항목으로 13점. 배점 자체는 s2와 같다.
  version: "s3-provisional",
  // [임시값] 파일럿 대조군으로 보정 전
  metrics: {
    docs: { weight: 13, fullAt: 1, label: "\uAE30\uBCF8\uAE30" },
    discovery: { weight: 40, fullAt: 0.5, label: "\uBC1C\uACAC\uB3C4" },
    recommendation: { weight: 27, fullAt: 0.4, label: "\uCD94\uCC9C\uB3C4" },
    accuracy: { weight: 0, fullAt: 1, label: "\uC815\uD655\uB3C4 (\uCD1D\uC810 \uC81C\uC678)" },
    citation: { weight: 20, fullAt: 0.3, label: "\uC778\uC6A9\uB3C4" }
  }
};
var METRICS = DEFAULT_SCORING.metrics;

// packages/core/src/rng.ts
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 1831565813 >>> 0;
    let t = a;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// packages/core/src/score.ts
function points(cfg, key, rate) {
  const m = cfg.metrics[key];
  return m.weight * Math.min(1, rate / m.fullAt);
}
function clustered(cfg, key, obs, fast) {
  if (fast) {
    const k = obs.filter((o) => o.hit).length;
    const rate = obs.length === 0 ? 0 : k / obs.length;
    return { key, k, n: obs.length, rate, interval: { low: 0, high: 1 }, points: points(cfg, key, rate), maxPoints: cfg.metrics[key].weight, pending: false };
  }
  const c = clusteredRate(obs);
  return { key, k: c.k, n: c.n, rate: c.rate, interval: c.interval, nEff: c.nEff, points: points(cfg, key, c.rate), maxPoints: cfg.metrics[key].weight, pending: false };
}
function metric(cfg, key, k, n, pending = false) {
  const rate = n === 0 ? 0 : k / n;
  return {
    key,
    k,
    n,
    rate,
    interval: wilson(k, n),
    points: pending ? 0 : points(cfg, key, rate),
    maxPoints: cfg.metrics[key].weight,
    pending
  };
}
function computePoint(cfg, input, fast = false) {
  const r = input.responses.filter((x) => x.usable !== false);
  const withCites = r.filter((x) => x.hasCitations);
  const decidable = (input.claims ?? []).filter((c) => c.verdict !== "unverifiable");
  const correct = decidable.filter((c) => c.verdict === "correct").length;
  const accuracyPending = input.claims === null || decidable.length < MEASUREMENT_SPEC.minAccuracyClaims;
  if (input.docsPassed < 0 || input.docsPassed > DOCS_SCORED_COUNT) throw new RangeError("docsPassed");
  return {
    docs: metric(cfg, "docs", input.docsPassed, DOCS_SCORED_COUNT),
    discovery: clustered(cfg, "discovery", r.map((x) => ({ cluster: x.promptId, hit: x.mentioned })), fast),
    recommendation: clustered(cfg, "recommendation", r.map((x) => ({ cluster: x.promptId, hit: x.recommended })), fast),
    accuracy: metric(cfg, "accuracy", correct, decidable.length, accuracyPending),
    citation: clustered(cfg, "citation", withCites.map((x) => ({ cluster: x.promptId, hit: x.citesOwnDomain })), fast)
  };
}
function sum(m) {
  const keys = Object.keys(m);
  const raw = keys.reduce((s, k) => s + m[k].points, 0);
  const totalWeight = keys.reduce((s, k) => s + m[k].maxPoints, 0);
  const activeWeight = keys.reduce((s, k) => s + (m[k].pending ? 0 : m[k].maxPoints), 0);
  return activeWeight === 0 ? 0 : raw * totalWeight / activeWeight;
}
function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))));
  return sorted[idx];
}
function computeScore(input, opts = {}) {
  const cfg = opts.config ?? DEFAULT_SCORING;
  const metrics = computePoint(cfg, input);
  const total = sum(metrics);
  const iterations = opts.iterations ?? 1e3;
  const rand = mulberry32(opts.seed ?? 42);
  const byPrompt = /* @__PURE__ */ new Map();
  for (const r of input.responses) {
    if (r.usable === false) continue;
    const list = byPrompt.get(r.promptId) ?? [];
    list.push(r);
    byPrompt.set(r.promptId, list);
  }
  const groups = [...byPrompt.values()];
  const claims = input.claims;
  const stats = groups.map((list) => {
    let mentioned = 0, recommended = 0, withCites = 0, ownCites = 0;
    for (const r of list) {
      if (r.mentioned) mentioned++;
      if (r.recommended) recommended++;
      if (r.hasCitations) {
        withCites++;
        if (r.citesOwnDomain) ownCites++;
      }
    }
    return { n: list.length, mentioned, recommended, withCites, ownCites };
  });
  const claimDecidable = claims?.map((c) => c.verdict !== "unverifiable") ?? [];
  const claimCorrect = claims?.map((c) => c.verdict === "correct") ?? [];
  const keys = Object.keys(metrics);
  const totalWeight = keys.reduce((acc, k) => acc + metrics[k].maxPoints, 0);
  const accWeight = metrics.accuracy.maxPoints;
  const docsPoints = metrics.docs.points;
  const rateOf = (k, n) => n === 0 ? 0 : k / n;
  const totals = new Array(iterations);
  for (let i = 0; i < iterations; i++) {
    let n = 0, mentioned = 0, recommended = 0, withCites = 0, ownCites = 0;
    for (let g = 0; g < groups.length; g++) {
      const st = stats[Math.floor(rand() * groups.length)];
      n += st.n;
      mentioned += st.mentioned;
      recommended += st.recommended;
      withCites += st.withCites;
      ownCites += st.ownCites;
    }
    let accPending = true;
    let accPoints = 0;
    if (claims !== null) {
      let decidable = 0, correct = 0;
      for (let c = 0; c < claims.length; c++) {
        const j = Math.floor(rand() * claims.length);
        if (claimDecidable[j]) {
          decidable++;
          if (claimCorrect[j]) correct++;
        }
      }
      accPending = decidable < MEASUREMENT_SPEC.minAccuracyClaims;
      if (!accPending) accPoints = points(cfg, "accuracy", rateOf(correct, decidable));
    }
    const raw = 0 + docsPoints + points(cfg, "discovery", rateOf(mentioned, n)) + points(cfg, "recommendation", rateOf(recommended, n)) + accPoints + points(cfg, "citation", rateOf(ownCites, withCites));
    const activeWeight = totalWeight - (accPending ? accWeight : 0);
    totals[i] = activeWeight === 0 ? 0 : raw * totalWeight / activeWeight;
  }
  totals.sort((a, b) => a - b);
  const ci = groups.length === 0 && claims === null ? { low: total, high: total } : {
    low: Math.min(total, percentile(totals, 0.025)),
    high: Math.max(total, percentile(totals, 0.975))
  };
  return {
    specVersion: MEASUREMENT_SPEC.version,
    scoringVersion: cfg.version,
    total,
    accuracyUnverified: metrics.accuracy.pending,
    ci,
    metrics,
    sampleSize: input.responses.filter((r) => r.usable !== false).length,
    discoveryZero: metrics.discovery.k === 0
  };
}
function rollingWindow(runs, n = MEASUREMENT_SPEC.rollingRuns) {
  return runs.slice(-n).flat();
}

// packages/core/src/rank.ts
var RANKS = [
  { id: "intern", name: "\uC778\uD134", min: 0 },
  { id: "staff", name: "\uC0AC\uC6D0", min: 20 },
  { id: "assistant_manager", name: "\uB300\uB9AC", min: 35 },
  { id: "manager", name: "\uACFC\uC7A5", min: 50 },
  { id: "general_manager", name: "\uBD80\uC7A5", min: 65 },
  { id: "ceo", name: "\uC0AC\uC7A5", min: 80 }
];
function indexOf(id) {
  return RANKS.findIndex((r) => r.id === id);
}
function rankForScore(score) {
  let idx = 0;
  for (let i = 0; i < RANKS.length; i++) if (score >= RANKS[i].min) idx = i;
  return RANKS[idx].id;
}
function nextRank(previous, score, ci) {
  if (previous === null) return rankForScore(score);
  let idx = indexOf(previous);
  while (idx + 1 < RANKS.length && score >= RANKS[idx + 1].min && ci.low >= RANKS[idx].min) idx++;
  while (idx > 0 && score < RANKS[idx].min && ci.high < RANKS[idx].min) idx--;
  return RANKS[idx].id;
}
function badgeFor(rank, ci) {
  const idx = indexOf(rank);
  const cur = RANKS[idx];
  const next = RANKS[idx + 1];
  if (next && ci.high >= next.min) return { kind: "threshold", label: `${next.name} \uBB38\uD131`, target: next.id };
  if (idx > 0 && ci.low < cur.min) return { kind: "boundary", label: `${cur.name} \uC720\uC9C0 \uC911(\uACBD\uACC4)`, current: cur.id };
  return null;
}
function pointsToPromotion(rank, score) {
  const next = RANKS[indexOf(rank) + 1];
  return next ? Math.max(0, Math.ceil((next.min - score) * 10) / 10) : null;
}
var NICKNAMES = {
  discovery: "\uC778\uB9E5 \uB113\uC740",
  recommendation: "\uC5D0\uC774\uC2A4",
  accuracy: "\uAF3C\uAF3C\uD55C",
  citation: "\uC790\uB8CC \uC798 \uCC59\uAE30\uB294"
};
function nicknameFor(percentiles) {
  const order = ["discovery", "recommendation", "accuracy", "citation"];
  const entries = order.filter((k) => percentiles[k] !== void 0).map((k) => [k, percentiles[k]]);
  if (entries.length === 0) return { nickname: null, strongest: null, weakest: null };
  let best = entries[0];
  let worst = entries[0];
  for (const e of entries) {
    if (e[1] > best[1]) best = e;
    if (e[1] < worst[1]) worst = e;
  }
  return { nickname: NICKNAMES[best[0]], strongest: best[0], weakest: worst[0] };
}
function displayTitle(args) {
  return RANKS[indexOf(args.rank)].name;
}

// packages/core/src/tiers.ts
var DEFAULT_TIER_PLAN = {
  ladderEnabled: false,
  tiers: {
    category: {
      id: "category",
      enabled: true,
      feeds: ["discovery", "recommendation", "citation"],
      prompts: MEASUREMENT_SPEC.category.prompts,
      runs: MEASUREMENT_SPEC.category.runs,
      triggers: ["weekly"],
      sharedAcrossCategory: true
    },
    brand: {
      id: "brand",
      enabled: true,
      // 정확도(총점 제외, "틀리게 말한 것 N건")와 진단("이름으로 물으면 우리 사이트를 찾아 읽는가")
      feeds: ["accuracy"],
      prompts: MEASUREMENT_SPEC.brand.prompts,
      runs: MEASUREMENT_SPEC.brand.runs,
      // 비용 버그 수정: 주 1회 전체 재측정(100곳 ≈ $14.3/월) 대신 등록 시 1회 + 소유자 요청(주 1회 한도)
      triggers: ["on_register", "on_owner_request"],
      sharedAcrossCategory: false,
      categoryIndependent: true,
      ownerRequestCooldownDays: 7
    },
    usecase: {
      id: "usecase",
      enabled: false,
      feeds: ["discovery", "recommendation", "citation"],
      prompts: 0,
      runs: 0,
      triggers: [],
      sharedAcrossCategory: false
    }
  }
};
function enabledTiers(plan, trigger) {
  return Object.values(plan.tiers).filter((t) => t.enabled && t.triggers.includes(trigger));
}
function fillTemplate(template, vars) {
  return template.replace(/\{(\w+)\}/g, (_, key) => {
    if (key !== "brand" && key !== "category" && key !== "usecase") throw new Error(`unknown placeholder {${key}}`);
    const v = vars[key];
    if (v === void 0) throw new Error(`missing value for {${key}}`);
    return v;
  });
}

// packages/core/src/cost.ts
var WEEKS_PER_MONTH = 4.33;
function estimateMonthlyCost(plan, a) {
  const cat = plan.tiers.category;
  const categoryCalls = cat.enabled && cat.triggers.includes("weekly") ? a.categories * cat.prompts * cat.runs * WEEKS_PER_MONTH : 0;
  const usecase = plan.tiers.usecase;
  const usecaseCalls = usecase.enabled && usecase.triggers.includes("weekly") ? (usecase.sharedAcrossCategory ? a.categories : a.companies) * usecase.prompts * usecase.runs * WEEKS_PER_MONTH : 0;
  const b = plan.tiers.brand;
  const perRun = b.prompts * b.runs;
  let brandCalls = 0;
  if (b.enabled) {
    if (b.triggers.includes("weekly")) brandCalls += a.companies * perRun * WEEKS_PER_MONTH;
    if (b.triggers.includes("on_register")) brandCalls += a.newCompaniesPerMonth * perRun;
    if (b.triggers.includes("on_owner_request")) {
      const maxPerMonth = b.ownerRequestCooldownDays ? 30 / b.ownerRequestCooldownDays : Infinity;
      brandCalls += a.companies * a.ownerRequestShare * Math.min(a.ownerRequestsPerMonth, maxPerMonth) * perRun;
    }
  }
  const categoryUsd = (categoryCalls + usecaseCalls) * a.usdPerCall;
  const brandUsd = brandCalls * a.usdPerCall;
  return { categoryUsd, brandUsd, totalUsd: categoryUsd + brandUsd };
}

// packages/core/src/match.ts
var NORMALIZED = /* @__PURE__ */ new Map();
var NORMALIZED_MAX = 512;
function normalizeText(s) {
  const hit = NORMALIZED.get(s);
  if (hit !== void 0) return hit;
  const out = s.normalize("NFKC").toLowerCase().replace(/\s{2,}|[^\S ]/g, " ");
  if (NORMALIZED.size >= NORMALIZED_MAX) NORMALIZED.clear();
  NORMALIZED.set(s, out);
  return out;
}
function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
var HANGUL = /[\uac00-\ud7a3\u3131-\u318e]/;
var PARTICLES = [
  "\uC73C\uB85C\uC11C",
  "\uC73C\uB85C\uC368",
  "\uC5D0\uC11C\uB294",
  "\uC774\uB77C\uB294",
  "\uC774\uB77C\uACE0",
  "\uC774\uB77C\uBA74",
  "\uC5D0\uAC8C\uC11C",
  "\uC5D0\uC11C",
  "\uC5D0\uAC8C",
  "\uC73C\uB85C",
  "\uAE4C\uC9C0",
  "\uBD80\uD130",
  "\uCC98\uB7FC",
  "\uBCF4\uB2E4",
  "\uC774\uB098",
  "\uC774\uB791",
  "\uD558\uACE0",
  "\uC774\uB780",
  "\uB77C\uB294",
  "\uB77C\uACE0",
  "\uB85C\uC11C",
  "\uB85C\uC368",
  "\uAED8\uC11C",
  "\uC774\uBA70",
  "\uC774\uACE0",
  "\uC640\uB294",
  "\uACFC\uB294",
  "\uB85C\uB294",
  "\uC5D0\uB294",
  "\uB9CC\uD07C",
  "\uC740",
  "\uB294",
  "\uC774",
  "\uAC00",
  "\uC744",
  "\uB97C",
  "\uC758",
  "\uB3C4",
  "\uC640",
  "\uACFC",
  "\uB85C",
  "\uC5D0",
  "\uB9CC",
  "\uB098",
  "\uB791",
  "\uB780",
  "\uBA70",
  "\uACE0"
].sort((a, b) => b.length - a.length);
function hangulMentions(hay, needle) {
  const chars = [...needle.replace(/\s+/g, "")];
  if (chars.length === 0) return false;
  const re = new RegExp(chars.map(escapeRe).join("\\s?"), "g");
  for (let m = re.exec(hay); m !== null; m = re.exec(hay)) {
    const before = m.index > 0 ? hay[m.index - 1] : "";
    const after = hay.slice(m.index + m[0].length);
    re.lastIndex = m.index + 1;
    if (before && HANGUL.test(before)) continue;
    if (after === "" || !HANGUL.test(after[0])) return true;
    const p = PARTICLES.find((x) => after.startsWith(x));
    if (p && (after.length === p.length || !HANGUL.test(after[p.length]))) return true;
  }
  return false;
}
function termMentioned(text, term) {
  const hay = normalizeText(text);
  const n = normalizeText(term).trim();
  if (n.length < 2) return false;
  if (/^[a-z0-9.\- ]+$/.test(n)) return new RegExp(`(^|[^a-z0-9])${escapeRe(n)}([^a-z0-9]|$)`).test(hay);
  return hangulMentions(hay, n);
}
function mentions(text, who) {
  return [who.name, ...who.aliases, who.domain].some((t) => termMentioned(text, t));
}
function hostOf(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}
function isOwnDomain(url, domain) {
  const h = hostOf(url);
  const d = domain.toLowerCase().replace(/^www\./, "");
  return h !== null && (h === d || h.endsWith(`.${d}`));
}
function isGenericTerm(term, ctx, checkFrequency = true) {
  const n = normalizeText(term).trim();
  if (n.length < 2) return true;
  const cat = ctx.categoryName ? normalizeText(ctx.categoryName) : "";
  if (cat && (cat.includes(n) || n.includes(cat))) return true;
  const squash = (s) => normalizeText(s).replace(/\s+/g, "");
  if (ctx.prompts.some((p) => squash(p).includes(n.replace(/\s+/g, "")))) return true;
  if (checkFrequency && ctx.answers.length >= 4) {
    const hits = ctx.answers.filter((a) => termMentioned(a, term)).length;
    if (hits * 2 >= ctx.answers.length) return true;
  }
  return false;
}

// packages/core/src/judge.ts
import { z } from "zod";
var RecommendationJudgement = z.object({
  recommended: z.array(z.string().min(1).max(80)).max(30)
});
var ClaimJudgement = z.object({
  claims: z.array(
    z.object({
      field: z.enum(["price", "target", "feature", "other"]),
      /** 응답 원문에서 그대로 옮긴 문장 조각 */
      quote: z.string().min(2).max(300),
      verdict: z.enum(["correct", "wrong", "unverifiable"])
    })
  ).max(20)
});
function revalidateRecommendations(rawText, j) {
  const parsed = RecommendationJudgement.safeParse(j);
  if (!parsed.success) return [];
  const hay = normalizeText(rawText);
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const b of parsed.data.recommended) {
    const n = normalizeText(b.trim());
    if (n.length < 2 || !hay.includes(n) || seen.has(n)) continue;
    seen.add(n);
    out.push(b.trim());
  }
  return out;
}
function isRecommended(validatedBrands, who) {
  return validatedBrands.some((b) => mentions(b, who) || [who.name, ...who.aliases].some((a) => normalizeText(a) === normalizeText(b)));
}
function revalidateClaims(rawText, j) {
  const parsed = ClaimJudgement.safeParse(j);
  if (!parsed.success) return [];
  const hay = normalizeText(rawText);
  return parsed.data.claims.filter((c) => hay.includes(normalizeText(c.quote)));
}

// packages/core/src/observe.ts
var MAX_USES_EXCEEDED = "max_uses_exceeded";
function isUsable(r) {
  if (r.truncated) return false;
  const err = r.search?.error;
  if (!err) return true;
  return err === MAX_USES_EXCEEDED && (r.search?.results.length ?? 0) > 0;
}
function observe(r, who) {
  const httpsCites = r.citationUrls.filter((u) => u.startsWith("https://"));
  return {
    promptId: r.promptId,
    mentioned: mentions(r.text, who),
    recommended: r.recommended !== null && isRecommended(r.recommended, who),
    hasCitations: httpsCites.length > 0,
    citesOwnDomain: httpsCites.some((u) => isOwnDomain(u, who.domain)),
    usable: isUsable(r)
  };
}
var STAGES = ["no_search", "not_found", "found_not_cited", "mentioned_not_recommended", "recommended"];
function stageOf(r, who) {
  if (!isUsable(r)) return "excluded";
  const o = observe(r, who);
  if (o.recommended) return "recommended";
  if (o.mentioned || o.citesOwnDomain) return "mentioned_not_recommended";
  if (!r.search) return "unknown";
  if (r.search.results.some((x) => isOwnDomain(x.url, who.domain))) return "found_not_cited";
  return r.search.searched ? "not_found" : "no_search";
}
function diagnose(rows, who) {
  const stages = { excluded: 0, unknown: 0, no_search: 0, not_found: 0, found_not_cited: 0, mentioned_not_recommended: 0, recommended: 0 };
  const q = /* @__PURE__ */ new Map();
  const hosts = /* @__PURE__ */ new Map();
  let searched = 0;
  for (const r of rows) {
    stages[stageOf(r, who)]++;
    if (!r.search || !isUsable(r)) continue;
    if (r.search.searched) searched++;
    for (const query of r.search.queries) {
      const k = query.trim();
      if (k) q.set(k, (q.get(k) ?? 0) + 1);
    }
    const seen = /* @__PURE__ */ new Set();
    for (const x of r.search.results) {
      const h = hostOf(x.url);
      if (h && !seen.has(h)) {
        seen.add(h);
        hosts.set(h, (hosts.get(h) ?? 0) + 1);
      }
    }
  }
  const judged = rows.length - stages.excluded - stages.unknown;
  const blockers = ["no_search", "not_found", "found_not_cited", "mentioned_not_recommended"].filter((s) => stages[s] > 0);
  const bottleneck = blockers.length === 0 ? null : blockers.reduce((a, b) => stages[b] > stages[a] ? b : a);
  return {
    stages,
    judged,
    searched,
    queries: [...q.entries()].map(([query, count]) => ({ query, count })).sort((a, b) => b.count - a.count).slice(0, 15),
    resultHosts: [...hosts.entries()].map(([host, count]) => ({ host, count, ours: isOwnDomain(`https://${host}`, who.domain) })).sort((a, b) => b.count - a.count).slice(0, 8),
    bottleneck
  };
}

// packages/core/src/calibrate.ts
function percentileOf(values, p) {
  if (values.length === 0) throw new RangeError("no values");
  const s = [...values].sort((a, b) => a - b);
  const idx = (s.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return s[lo] + (s[hi] - s[lo]) * (idx - lo);
}
function calibrateFullAt(controlRates, opts) {
  const base = opts.base ?? DEFAULT_SCORING;
  const p = opts.percentile ?? 0.9;
  const floor = opts.floor ?? 0.15;
  const metrics = structuredClone(base.metrics);
  for (const key of Object.keys(controlRates)) {
    const v = controlRates[key];
    if (!v || v.length === 0) continue;
    metrics[key].fullAt = Math.min(1, Math.max(floor, percentileOf(v, p)));
  }
  return { version: opts.version, metrics };
}
function discrimination(control, fresh) {
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const controlMean = mean(control);
  const newMean = mean(fresh);
  const share = fresh.filter((x) => x >= controlMean).length / fresh.length;
  const separated = Math.min(...control) > Math.max(...fresh);
  let verdict = "ok";
  if (newMean >= 50 && share >= 0.5) verdict = "too_easy";
  else if (controlMean < 35) verdict = "too_hard";
  else if (controlMean - newMean < 15) verdict = "weak";
  return { controlMean, newMean, gap: controlMean - newMean, separated, newAboveControlMeanShare: share, verdict };
}

// packages/core/src/insights.ts
var MAX_QUOTE = 140;
function quoteFor(text, who) {
  const plain = text.replace(/[*_`#>|]+/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
  const parts = plain.split(/(?<=[.!?。])\s+|\n+/).map((s) => s.replace(/^\s*(\d+\.|[-•])\s*/, "").replace(/\s+/g, " ").trim()).filter(Boolean);
  const names = [who.name, ...who.aliases].filter((n) => n.length >= 2);
  const hit = parts.find((s) => mentions(s, who) && names.reduce((t, n) => t.split(n).join(""), s).replace(/[\s\p{P}]/gu, "").length >= 10);
  if (!hit) return null;
  if (hit.length <= MAX_QUOTE) return hit;
  const needles = [who.name, ...who.aliases].map(normalizeText).filter((n) => n.length >= 2);
  const low = normalizeText(hit);
  const at = Math.max(0, Math.min(...needles.map((n) => low.indexOf(n)).filter((i) => i >= 0)));
  const start = Math.max(0, Math.min(at - 40, hit.length - MAX_QUOTE));
  return `${start > 0 ? "\u2026" : ""}${hit.slice(start, start + MAX_QUOTE).trim()}\u2026`;
}
function categoryInsights(rows, who, limits = { names: 5, sites: 6 }) {
  const names = /* @__PURE__ */ new Map();
  const sites = /* @__PURE__ */ new Map();
  let judged = 0;
  let withCitations = 0;
  let quote = null;
  for (const r of rows) {
    if (r.recommended !== null) {
      judged++;
      const seen = /* @__PURE__ */ new Set();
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
    const hosts = new Set(r.citationUrls.map(hostOf).filter((h) => h !== null));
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
  const byCount = (a, b) => b.count - a.count;
  return {
    total: rows.length,
    judged,
    alsoRecommended: [...names.values()].sort(byCount).slice(0, limits.names),
    citedSites: [...sites.values()].sort(byCount).slice(0, limits.sites),
    withCitations,
    quote
  };
}

// packages/core/src/gap.ts
function detectCompetitors(rows, who, min = 2, limit = 8) {
  const counts = /* @__PURE__ */ new Map();
  for (const r of rows) {
    if (!isUsable(r) || r.recommended === null) continue;
    const seen = /* @__PURE__ */ new Set();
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
function nameIdentity(name, aliases = [], domain = "") {
  return { name, aliases, domain };
}
function brandRates(rows, who, competitors) {
  const usable = rows.filter(isUsable);
  const judged = usable.filter((r) => r.recommended !== null);
  const all = [{ id: who, ours: true }, ...competitors.map((c) => ({ id: c, ours: false }))];
  const recIn = (r, id) => (r.recommended ?? []).some((n) => mentions(n, id) || normalizeText(n).replace(/\s+/g, "") === normalizeText(id.name).replace(/\s+/g, ""));
  const out = all.map(({ id, ours }) => {
    const mentioned = clusteredRate(usable.map((r) => ({ cluster: r.promptId, hit: mentions(r.text, id) || id.domain !== "" && r.citationUrls.some((u) => isOwnDomain(u, id.domain)) })));
    const recommended = judged.length === 0 ? null : { k: judged.filter((r) => recIn(r, id)).length, n: judged.length };
    return { name: id.name, ours, mentioned, recommended, share: 0 };
  });
  const total = out.reduce((s, b) => s + b.mentioned.k, 0);
  for (const b of out) b.share = total === 0 ? 0 : b.mentioned.k / total;
  return out.sort((a, b) => b.mentioned.k - a.mentioned.k || Number(b.ours) - Number(a.ours));
}
function normalizeUrl(raw) {
  let u;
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
function collectSources(rows, who, opts = {}) {
  const min = opts.min ?? 2;
  const limit = opts.limit ?? 15;
  const map = /* @__PURE__ */ new Map();
  let answers = 0;
  for (const r of rows) {
    if (!isUsable(r)) continue;
    answers++;
    const retrieved = /* @__PURE__ */ new Map();
    for (const x of r.search?.results ?? []) {
      const n = normalizeUrl(x.url);
      if (n && !retrieved.has(n)) retrieved.set(n, x.title?.trim() || null);
    }
    const cited = new Set(r.citationUrls.map(normalizeUrl).filter((u) => u !== null));
    for (const url of /* @__PURE__ */ new Set([...retrieved.keys(), ...cited])) {
      const e = map.get(url) ?? { url, title: null, host: hostOf(url) ?? "", retrieved: 0, cited: 0, prompts: 0, promptSet: /* @__PURE__ */ new Set() };
      if (retrieved.has(url)) e.retrieved++;
      if (cited.has(url)) e.cited++;
      e.title ??= retrieved.get(url) ?? null;
      e.promptSet.add(r.promptId);
      map.set(url, e);
    }
  }
  const all = [...map.values()].map(({ promptSet, ...s }) => ({ ...s, prompts: promptSet.size }));
  const seen = (s) => Math.max(s.retrieved, s.cited);
  const order = (a, b) => seen(b) - seen(a) || b.cited - a.cited || a.url.localeCompare(b.url);
  return {
    sources: all.filter((s) => !isOwnDomain(s.url, who.domain) && seen(s) >= min).sort(order).slice(0, limit),
    own: all.filter((s) => isOwnDomain(s.url, who.domain)).sort(order),
    answers
  };
}
var DIRECTORY_HOSTS = ["producthunt.com", "g2.com", "capterra.com", "getapp.com", "softwareadvice.com", "alternativeto.net", "saasworthy.com", "theresanaiforthat.com", "futurepedia.io", "topai.tools", "toolify.ai", "aitoolsdirectory.com", "saashub.com", "trustradius.com", "appsumo.com", "aitoolnet.com"];
var COMMUNITY_HOSTS = ["reddit.com", "quora.com", "youtube.com", "x.com", "twitter.com", "facebook.com", "instagram.com", "threads.net", "threads.com", "linkedin.com", "clien.net", "cafe.naver.com", "kin.naver.com", "disquiet.io", "okky.kr", "news.ycombinator.com", "indiehackers.com", "stackoverflow.com"];
var BLOG_HOSTS = ["blog.naver.com", "m.blog.naver.com", "tistory.com", "brunch.co.kr", "velog.io", "medium.com", "substack.com", "wordpress.com", "blogspot.com"];
var COMPARISON_RE = /(best|top[-_ ]?\d+|alternative|\bvs\b|versus|compar|review|추천|비교|순위|대안|베스트|top\s?\d+)/i;
var onHost = (host, list) => list.some((h) => host === h || host.endsWith(`.${h}`));
function competitorHost(host, competitors) {
  const first = host.split(".")[0] ?? "";
  for (const c of competitors) {
    if (c.domain && (host === c.domain || host.endsWith(`.${c.domain}`))) return c.name;
    const token = normalizeText(c.name).replace(/[^a-z0-9]/g, "");
    if (token.length >= 4 && first.replace(/-/g, "") === token) return c.name;
  }
  return null;
}
function classifySource(url, title, competitors) {
  const host = hostOf(url) ?? "";
  const owner = competitorHost(host, competitors);
  if (owner) return { kind: "competitor", owner };
  if (onHost(host, DIRECTORY_HOSTS)) return { kind: "directory", owner: null };
  if (onHost(host, COMMUNITY_HOSTS)) return { kind: "community", owner: null };
  if (onHost(host, BLOG_HOSTS)) return { kind: "blog", owner: null };
  let path = "";
  try {
    path = decodeURIComponent(new URL(url).pathname);
  } catch {
  }
  if (COMPARISON_RE.test(path) || COMPARISON_RE.test(title ?? "")) return { kind: "comparison", owner: null };
  return { kind: "article", owner: null };
}
var HOW_TO_GET_IN = {
  competitor: "\uACBD\uC7C1\uC0AC\uAC00 \uC9C1\uC811 \uC4F4 \uAE00\uC774\uB77C \uC5EC\uAE30\uC5D0 \uB4E4\uC5B4\uAC08 \uC218\uB294 \uC5C6\uC5B4\uC694. \uAC19\uC740 \uD615\uC2DD\uC758 \uBE44\uAD50\xB7\uCD94\uCC9C \uAE00\uC744 \uC6B0\uB9AC \uC0AC\uC774\uD2B8\uC5D0 \uC4F0\uB294 \uAC8C \uD560 \uC77C\uC774\uC5D0\uC694. Claude\uAC00 \uACBD\uC7C1\uC0AC \uC790\uC0AC \uAE00\uB3C4 \uC778\uC6A9\uD55C\uB2E4\uB294 \uAC74 \uC2E4\uCE21\uC73C\uB85C \uD655\uC778\uD588\uC5B4\uC694.",
  comparison: "\uAE00\uC4F4\uC774\uB098 \uB9E4\uCCB4\uC5D0 \uC6B0\uB9AC \uC11C\uBE44\uC2A4\uB97C \uB123\uC5B4 \uB2EC\uB77C\uACE0 \uC81C\uC548\uD558\uC138\uC694. \uAC00\uACA9, \uB204\uAD6C\uC5D0\uAC8C \uB9DE\uB294\uC9C0, \uB2E4\uB978 \uACF3\uACFC \uB2E4\uB978 \uC810\uC744 \uD55C \uC904\uC529 \uAC19\uC774 \uBCF4\uB0B4\uBA74 \uB123\uAE30 \uC26C\uC6CC\uC694.",
  directory: "\uC11C\uBE44\uC2A4 \uB4F1\uB85D \uC2E0\uCCAD\uC744 \uD558\uC138\uC694. \uB300\uBD80\uBD84 \uB4F1\uB85D \uC591\uC2DD\uC774 \uC788\uC5B4\uC694.",
  community: "\uD64D\uBCF4 \uAE00\uC740 \uC9C0\uC6CC\uC9C0\uAE30 \uC26C\uC6CC\uC694. \uAC19\uC740 \uACE0\uBBFC\uC744 \uBB3B\uB294 \uAE00\uC5D0 \uC2E4\uC81C \uC0AC\uC6A9 \uC0AC\uB840\uB85C \uB2F5\uD558\uB294 \uC2DD\uC73C\uB85C \uB0A8\uAE30\uC138\uC694.",
  blog: "\uAE00\uC4F4\uC774\uC5D0\uAC8C \uCCB4\uD5D8 \uACC4\uC815\uC774\uB098 \uC0AC\uC6A9 \uC0AC\uB840\uB97C \uC81C\uC548\uD558\uC138\uC694.",
  article: "\uAE00\uC4F4\uC774\uB098 \uB9E4\uCCB4\uC5D0 \uB0B4\uC6A9 \uC5C5\uB370\uC774\uD2B8\uB97C \uC81C\uC548\uD558\uC138\uC694. \uC6B0\uB9AC\uB97C \uB123\uC744 \uC774\uC720\uAC00 \uB418\uB294 \uC0AC\uC2E4(\uAC00\uACA9, \uB300\uC0C1, \uCC28\uC774\uC810)\uC744 \uAC19\uC774 \uBCF4\uB0B4\uC138\uC694."
};
function checkPage(text, who, competitors) {
  return { ok: true, us: mentions(text, who), brands: competitors.filter((c) => mentions(text, c)).map((c) => c.name) };
}
function sourceGap(sources, checks, competitors) {
  const rank = { gap: 0, in: 1, unread: 2, none: 3 };
  return sources.map((s) => {
    const { kind, owner } = classifySource(s.url, s.title, competitors);
    const c = checks.get(s.url);
    const brands = c?.ok ? c.brands : [];
    const status = !c || !c.ok ? "unread" : c.us ? "in" : brands.length > 0 || owner ? "gap" : "none";
    return { ...s, kind, owner, status, brands, reason: c && !c.ok ? c.reason ?? "unknown" : null, howTo: HOW_TO_GET_IN[kind] };
  }).sort((a, b) => rank[a.status] - rank[b.status] || Math.max(b.retrieved, b.cited) - Math.max(a.retrieved, a.cited));
}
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

// packages/core/src/engines.ts
var PRIMARY_ENGINE = "claude";
var EXTRA_ENGINES = {
  openai: {
    id: "openai",
    label: "ChatGPT API",
    version: "openai-1",
    // 2026-11-29 파일럿(pilot_openai.mjs)의 기본 모델. 웹 검색 지원은 --smoke로 확인 전 [미확인]
    model: "gpt-6-luna",
    maxToolCalls: MEASUREMENT_SPEC.webSearchMaxUses,
    maxOutputTokens: MEASUREMENT_SPEC.maxTokens,
    tiers: ["category"],
    everyWeeks: 2,
    price: { inPerM: 0.05, cachedInPerM: 5e-3, outPerM: 0.25, perSearch: 0.01 }
  }
};
var ENGINE_LABELS = { claude: "Claude API", openai: EXTRA_ENGINES.openai.label };
function isEngineId(x) {
  return x === "claude" || x === "openai";
}
function extraEngineReserveMicro(spec) {
  const usd = spec.maxToolCalls * spec.price.perSearch + 5e4 * spec.price.inPerM / 1e6 + spec.maxOutputTokens * spec.price.outPerM / 1e6;
  return Math.ceil(usd * 1e6);
}
function isEngineWeek(spec, nowMs) {
  const week = Math.floor((nowMs - Date.UTC(1970, 0, 5)) / (7 * 864e5));
  return week % spec.everyWeeks === 0;
}
export {
  ClaimJudgement,
  DEFAULT_SCORING,
  DEFAULT_TIER_PLAN,
  DOCS_CHECK_COUNT,
  DOCS_SCORED_COUNT,
  DOCS_SCORED_IDS,
  ENGINE_LABELS,
  EXTRA_ENGINES,
  HOW_TO_GET_IN,
  MEASUREMENT_SPEC,
  METRICS,
  NICKNAMES,
  PRIMARY_ENGINE,
  RANKS,
  RecommendationJudgement,
  SPEC_VERSION,
  STAGES,
  WEEKS_PER_MONTH,
  badgeFor,
  brandRates,
  calibrateFullAt,
  categoryInsights,
  checkPage,
  classifySource,
  clusteredRate,
  collectSources,
  compareRates,
  compareTotals,
  computeScore,
  detectCompetitors,
  diagnose,
  discrimination,
  displayTitle,
  enabledTiers,
  estimateIcc,
  estimateMonthlyCost,
  extraEngineReserveMicro,
  fillTemplate,
  hostOf,
  htmlToText,
  isEngineId,
  isEngineWeek,
  isGenericTerm,
  isOwnDomain,
  isRecommended,
  isUsable,
  mentions,
  nameIdentity,
  nextRank,
  nicknameFor,
  normalizeText,
  normalizeUrl,
  observe,
  percentileOf,
  pointsToPromotion,
  quoteFor,
  rankForScore,
  revalidateClaims,
  revalidateRecommendations,
  robotsDisallows,
  rollingWindow,
  sourceGap,
  stageOf,
  termMentioned,
  wilson,
  wilsonReal
};
