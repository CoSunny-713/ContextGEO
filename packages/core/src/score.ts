import { DOCS_SCORED_COUNT, MEASUREMENT_SPEC, type MetricKey } from "./spec";
import { clusteredRate, type ClusterObs } from "./interval";
import { DEFAULT_SCORING, type ScoringConfig } from "./scoring-config";
import { wilson, type Interval } from "./wilson";
import { mulberry32 } from "./rng";

/** 판정이 끝난 응답 1개 (카테고리 질문). 회사별로 계산한 값. */
export interface ResponseObs {
  promptId: string;
  /** 응답 원문에 회사 이름/별칭이 등장 (코드 문자열 매칭) */
  mentioned: boolean;
  /** 판정 모델이 뽑은 '추천 목록' 안에 회사가 있음 (원문 재검증 통과분만) */
  recommended: boolean;
  /** API citation 필드에 출처가 1개 이상 */
  hasCitations: boolean;
  /** citation 중 회사 도메인이 있음 */
  citesOwnDomain: boolean;
  /** false면 표본에서 뺀다 (잘린 답변·검색 오류, 레드팀 2-5). 기본 true */
  usable?: boolean;
}

export type ClaimVerdict = "correct" | "wrong" | "unverifiable";
export interface ClaimObs { verdict: ClaimVerdict }

export interface ScoreInput {
  docsPassed: number;
  responses: ResponseObs[];
  /** null = 소유 확인 전 → 정확도 판정 보류 */
  claims: ClaimObs[] | null;
}

export interface MetricResult {
  key: MetricKey;
  k: number;
  n: number;
  /** 비율 (n=0이면 0) */
  rate: number;
  /** 95% 비율 범위. 답변 지표는 질문 단위 상관을 반영(interval.ts), 나머지는 Wilson */
  interval: Interval;
  /** 답변 지표만: 설계효과를 반영한 실효 표본 */
  nEff?: number;
  points: number;
  maxPoints: number;
  pending: boolean;
}

export interface ScoreResult {
  specVersion: string;
  scoringVersion: string;
  /** 100점 만점 기준 총점. 정확도는 배점 0(s2부터 총점 제외)이라 총점에 영향 없음 */
  total: number;
  /** 정확도 판정이 없는가(소유 미확인·주장 부족). 총점과 무관, "틀리게 말한 것 N건" 표시 여부에만 씀 */
  accuracyUnverified: boolean;
  /** 질문 단위 부트스트랩 95% */
  ci: Interval;
  metrics: Record<MetricKey, MetricResult>;
  sampleSize: number;
  discoveryZero: boolean;
}

function points(cfg: ScoringConfig, key: MetricKey, rate: number): number {
  const m = cfg.metrics[key];
  return m.weight * Math.min(1, rate / m.fullAt);
}

function clustered(cfg: ScoringConfig, key: MetricKey, obs: ClusterObs[], fast: boolean): MetricResult {
  if (fast) {
    // 부트스트랩 반복 안에서는 점수만 필요 (범위 계산 생략, CPU 절약)
    const k = obs.filter((o) => o.hit).length;
    const rate = obs.length === 0 ? 0 : k / obs.length;
    return { key, k, n: obs.length, rate, interval: { low: 0, high: 1 }, points: points(cfg, key, rate), maxPoints: cfg.metrics[key].weight, pending: false };
  }
  const c = clusteredRate(obs);
  return { key, k: c.k, n: c.n, rate: c.rate, interval: c.interval, nEff: c.nEff, points: points(cfg, key, c.rate), maxPoints: cfg.metrics[key].weight, pending: false };
}

function metric(cfg: ScoringConfig, key: MetricKey, k: number, n: number, pending = false): MetricResult {
  const rate = n === 0 ? 0 : k / n;
  return {
    key,
    k,
    n,
    rate,
    interval: wilson(k, n),
    points: pending ? 0 : points(cfg, key, rate),
    maxPoints: cfg.metrics[key].weight,
    pending,
  };
}

function computePoint(cfg: ScoringConfig, input: ScoreInput, fast = false): Record<MetricKey, MetricResult> {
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
    citation: clustered(cfg, "citation", withCites.map((x) => ({ cluster: x.promptId, hit: x.citesOwnDomain })), fast),
  };
}

/**
 * 총점 (100점 환산). 보류된 지표는 나머지 배점 합으로 나눠 다시 환산한다.
 * s2 배점에선 보류될 수 있는 지표가 정확도(배점 0)뿐이라 사실상 단순 합.
 */
function sum(m: Record<MetricKey, MetricResult>): number {
  const keys = Object.keys(m) as MetricKey[];
  const raw = keys.reduce((s, k) => s + m[k].points, 0);
  const totalWeight = keys.reduce((s, k) => s + m[k].maxPoints, 0);
  const activeWeight = keys.reduce((s, k) => s + (m[k].pending ? 0 : m[k].maxPoints), 0);
  return activeWeight === 0 ? 0 : (raw * totalWeight) / activeWeight;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))));
  return sorted[idx]!;
}

/**
 * 총점 + 질문 단위(cluster) 부트스트랩 오차.
 * 같은 질문의 반복 응답은 서로 상관되므로 질문 단위로 복원추출한다 (판정기준 v2 2-3).
 * v4.0부터 질문이 10개라 묶음 수가 2배 → 묶음이 적을 때 범위가 좁게 나오는 문제가 줄어든다 (레드팀 2-1).
 */
export function computeScore(input: ScoreInput, opts: { iterations?: number; seed?: number; config?: ScoringConfig } = {}): ScoreResult {
  const cfg = opts.config ?? DEFAULT_SCORING;
  const metrics = computePoint(cfg, input);
  const total = sum(metrics);
  const iterations = opts.iterations ?? 1000;
  const rand = mulberry32(opts.seed ?? 42);

  const byPrompt = new Map<string, ResponseObs[]>();
  for (const r of input.responses) {
    if (r.usable === false) continue;
    const list = byPrompt.get(r.promptId) ?? [];
    list.push(r);
    byPrompt.set(r.promptId, list);
  }
  const groups = [...byPrompt.values()];
  const claims = input.claims;

  // 부트스트랩 반복은 질문 묶음별 개수만 더하면 된다 (응답 배열을 매번 새로 만들지 않음).
  // 결과는 응답을 이어 붙여 다시 세던 방식과 같다: 같은 난수 순서, 같은 계산 순서 (Workers 무료 플랜 CPU 10ms, 리뷰 H4)
  const stats = groups.map((list) => {
    let mentioned = 0, recommended = 0, withCites = 0, ownCites = 0;
    for (const r of list) {
      if (r.mentioned) mentioned++;
      if (r.recommended) recommended++;
      if (r.hasCitations) { withCites++; if (r.citesOwnDomain) ownCites++; }
    }
    return { n: list.length, mentioned, recommended, withCites, ownCites };
  });
  const claimDecidable = claims?.map((c) => c.verdict !== "unverifiable") ?? [];
  const claimCorrect = claims?.map((c) => c.verdict === "correct") ?? [];
  const keys = Object.keys(metrics) as MetricKey[];
  const totalWeight = keys.reduce((acc, k) => acc + metrics[k].maxPoints, 0);
  const accWeight = metrics.accuracy.maxPoints;
  const docsPoints = metrics.docs.points;
  const rateOf = (k: number, n: number) => (n === 0 ? 0 : k / n);

  const totals: number[] = new Array(iterations);
  for (let i = 0; i < iterations; i++) {
    let n = 0, mentioned = 0, recommended = 0, withCites = 0, ownCites = 0;
    for (let g = 0; g < groups.length; g++) {
      const st = stats[Math.floor(rand() * groups.length)]!;
      n += st.n; mentioned += st.mentioned; recommended += st.recommended; withCites += st.withCites; ownCites += st.ownCites;
    }
    let accPending = true;
    let accPoints = 0;
    if (claims !== null) {
      let decidable = 0, correct = 0;
      for (let c = 0; c < claims.length; c++) {
        const j = Math.floor(rand() * claims.length);
        if (claimDecidable[j]) { decidable++; if (claimCorrect[j]) correct++; }
      }
      accPending = decidable < MEASUREMENT_SPEC.minAccuracyClaims;
      if (!accPending) accPoints = points(cfg, "accuracy", rateOf(correct, decidable));
    }
    // sum()과 같은 순서로 더한다: docs, discovery, recommendation, accuracy, citation
    const raw = 0 + docsPoints + points(cfg, "discovery", rateOf(mentioned, n)) + points(cfg, "recommendation", rateOf(recommended, n)) + accPoints + points(cfg, "citation", rateOf(ownCites, withCites));
    const activeWeight = totalWeight - (accPending ? accWeight : 0);
    totals[i] = activeWeight === 0 ? 0 : (raw * totalWeight) / activeWeight;
  }
  totals.sort((a, b) => a - b);
  const ci = groups.length === 0 && claims === null ? { low: total, high: total } : {
    low: Math.min(total, percentile(totals, 0.025)),
    high: Math.max(total, percentile(totals, 0.975)),
  };

  return {
    specVersion: MEASUREMENT_SPEC.version,
    scoringVersion: cfg.version,
    total,
    accuracyUnverified: metrics.accuracy.pending,
    ci,
    metrics,
    sampleSize: input.responses.filter((r) => r.usable !== false).length,
    discoveryZero: metrics.discovery.k === 0,
  };
}

/** 최근 N회 측정만 남긴다 (롤링 표본, 최대 60응답). runs는 오래된 것 → 최신 순. */
export function rollingWindow<T>(runs: T[][], n = MEASUREMENT_SPEC.rollingRuns): T[] {
  return runs.slice(-n).flat();
}
