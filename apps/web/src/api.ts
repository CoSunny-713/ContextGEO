/** API 타입과 호출. 서버와 같은 도메인(/api)이라 CORS 없음. */
import { DEMO, demoReport, demoScreen } from "./demo";
export type CheckStatus = "pass" | "fail" | "unknown";
export type CheckId = "robots_ai_bots" | "indexable" | "text_basics" | "numbers" | "sources" | "listed_on_cited_sites";
export interface Check { id: CheckId; status: CheckStatus; detail: string }
export interface Provisional { total: number; rank: string; rankName: string; docsPassed: number }
export interface AiSearch { checked: number; mentioned: number }
/** v4: 점수에 들어가는 4개. numbers·sources는 참고용 */
export const SCORED_CHECKS: CheckId[] = ["robots_ai_bots", "indexable", "text_basics", "listed_on_cited_sites"];
export interface PageFacts { title: string | null; h1: string | null; nameInHeading: boolean; queryTerms: { query: string; found: string[]; missing: string[] }[] }
export interface Screening { domain: string; passed: number; scored?: CheckId[]; checks: Check[]; page?: PageFacts; previousPassed?: number | null; fetchError?: string; cached?: boolean; provisional?: Provisional; aiSearch?: AiSearch }
export interface HistoryPoint { date: string; total: number; low?: number; high?: number; rank: string; discovery: { k: number; n: number }; docs: number }
export interface WeekCount { date: string; k: number; n: number; low?: number; high?: number }
export type Change = "up" | "down" | "same";
export type Stage = "excluded" | "unknown" | "no_search" | "not_found" | "found_not_cited" | "mentioned_not_recommended" | "recommended";
export interface Diagnosis {
  stages: Record<Stage, number>;
  judged: number;
  searched: number;
  queries: { query: string; count: number }[];
  resultHosts: { host: string; count: number; ours: boolean }[];
  bottleneck: Stage | null;
  /** 점수와 같은 창에 든 측정 횟수 (주 단위) */
  runs?: number;
}
export interface BrandDiagnosis {
  measuredAt: string;
  responses: number;
  ownInResults: number;
  ownCited: number;
  traced: number;
  answers: { prompt: string; searched: boolean; queries: string[]; ownInResults: boolean; ownCited: boolean; truncated: boolean }[];
  claims: { correct: number; wrong: number; total: number; wrongQuotes: { field: string; quote: string }[] };
}
export interface Basis { engine: string; model: string; specVersion: string; text: string; prompts?: number; runs?: number; answers?: number; excluded?: number; scoreRuns?: number; scoreAnswers?: number }

export interface Metric { key: string; k: number; n: number; rate: number; interval: { low: number; high: number }; points: number; maxPoints: number; pending: boolean }
export type MetricKey = "docs" | "discovery" | "recommendation" | "accuracy" | "citation";
export interface Score {
  total: number;
  range: { low: number; high: number };
  rank: string;
  rankName?: string;
  title: string;
  badge: string | null;
  pointsToPromotion: number | null;
  sampleSize: number;
  accuracyUnverified: boolean;
  metrics: Record<MetricKey, Metric>;
  specVersion: string;
  scoringVersion: string;
  computedAt: string;
}
export interface Insights {
  total: number;
  judged: number;
  alsoRecommended: { name: string; count: number }[];
  citedSites: { host: string; count: number; ours: boolean }[];
  withCitations: number;
  quote: { prompt: string; sentence: string } | null;
  /** alsoRecommended를 무엇으로 셌나. "mentioned" = 추천 판정 없이 이름이 나온 답변 수 (파일럿 결과 미리보기) */
  countBasis?: "recommended" | "mentioned";
}
export interface Answer { prompt: string; repetition: number; text: string; citations: { url: string; title?: string }[]; mentioned: boolean; recommended: boolean; usable?: boolean; queries?: string[] }
export type SourceKind = "competitor" | "directory" | "community" | "blog" | "comparison" | "article";
export type GapStatus = "gap" | "in" | "none" | "unread";
export interface GapEntry { url: string; title: string | null; host: string; retrieved: number; cited: number; prompts: number; kind: SourceKind; owner: string | null; status: GapStatus; brands: string[]; reason: string | null; howTo: string }
export interface EngineRate {
  engine: "claude" | "openai";
  label: string;
  model: string;
  measuredAt: string;
  mentioned: { k: number; n: number; low: number; high: number };
  recommended: { k: number; n: number; low: number; high: number };
  cited: number;
  inResults: number;
  traced: number;
}
export interface SourceGap { runId: number; answers: number; competitors: string[]; entries: GapEntry[]; own: { url: string; retrieved: number; cited: number }[]; checked: number; checkedAt: string | null }
export interface CompetitorRate { name: string; ours: boolean; k: number; n: number; range: { low: number; high: number }; share: number; recommended: { k: number; n: number } | null }
export type RxStatus = "todo" | "doing" | "done";
export type ChangeKind = "page" | "price" | "comparison" | "outreach" | "listing" | "robots" | "other";
export interface ChangeEntry { id?: number; changedOn: string; kind: ChangeKind; note?: string; url?: string | null }
export interface Report {
  domain: string;
  registered: boolean;
  name?: string | null;
  verified?: boolean;
  category?: { slug: string; name: string } | null;
  measuredAt?: string | null;
  model?: string | null;
  score?: Score | null;
  prompts?: { prompt: string; runs: { mentioned: boolean; recommended: boolean; usable?: boolean }[] }[];
  answers?: Answer[];
  insights?: Insights | null;
  diagnosis?: Diagnosis | null;
  brand?: BrandDiagnosis | null;
  ladder?: { brand: BrandDiagnosis | null; usecaseEnabled: boolean };
  screening: Screening | null;
  provisional?: Provisional;
  aiSearch?: AiSearch;
  history?: HistoryPoint[];
  weekAgo?: HistoryPoint | null;
  scoreChange?: Change | null;
  weekly?: { thisWeek: WeekCount | null; lastWeek: WeekCount | null; change?: Change | null } | null;
  competitors?: CompetitorRate[] | null;
  engines?: EngineRate[];
  sourceGap?: SourceGap | null;
  changes?: ChangeEntry[];
  prescriptionStatus?: { key: string; status: RxStatus; updatedAt: string }[];
  basis?: Basis;
  label?: string;
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, public body: Record<string, unknown> = {}) {
    super(code);
  }
}

async function call<T>(method: string, path: string, body?: unknown, token?: string): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let data: Record<string, unknown> = {};
  try {
    data = await res.json();
  } catch {
    /* empty */
  }
  if (!res.ok) throw new ApiError(res.status, String(data.error ?? `http_${res.status}`), data);
  return data as T;
}

/** 미리보기 빌드: 결과 읽기는 실측 파일에서, 쓰기는 하지 않는다 */
async function demoCall<T>(f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (e) {
    const code = (e as { demo?: string }).demo ?? "demo_readonly";
    throw new ApiError(code === "not_found" ? 404 : 400, code);
  }
}
const readonly = () => Promise.reject(new ApiError(400, "demo_readonly"));

const liveApi = {
  categories: () => call<{ categories: { slug: string; name: string }[] }>("GET", "/api/categories"),
  screen: (domain: string, turnstileToken: string, fresh = false) => call<Screening>("POST", "/api/screen", { domain, turnstileToken, ...(fresh ? { fresh: true } : {}) }),
  mailPref: (t: string, weekly: boolean) => call<{ ok: boolean; weekly: boolean; hasEmail: boolean }>("POST", "/api/manage/mail", { weekly }, t),
  report: (domain: string) => call<Report>("GET", `/api/companies/${encodeURIComponent(domain)}/report`),
  registerByEmail: (b: { domain: string; name: string; categorySlug?: string; email: string; consentRequired: true; consentMarketing: boolean; turnstileToken: string }) =>
    call<{ status: string }>("POST", "/api/companies", b),
  verifyEmail: (token: string) => call<{ manageToken: string; domain: string }>("POST", "/api/verify", { token }),
  siteStart: (b: { domain: string; name: string; categorySlug?: string; consentRequired: true; turnstileToken: string }) =>
    call<{ token: string; meta: string; file: { path: string; url: string; content: string }; expiresInDays: number }>("POST", "/api/companies/site-verification", b),
  siteCheck: (domain: string, token: string) => call<{ manageToken: string; method: string; domain: string }>("POST", "/api/companies/site-verification/check", { domain, token }),
  facts: (t: string, f: { price?: string; target?: string; feature?: string }) => call<{ ok: boolean; measurementStarted: boolean }>("POST", "/api/manage/facts", f, t),
  identity: (t: string, b: { name: string; aliases: string[] }) => call<{ ok: boolean }>("POST", "/api/manage/identity", b, t),
  recheckDocs: (t: string) => call<{ screening: Screening; total: number | null }>("POST", "/api/manage/recheck-docs", undefined, t),
  askAccuracy: (t: string) => call<{ queued: boolean }>("POST", "/api/manage/accuracy", undefined, t),
  changes: (t: string) => call<{ changes: ChangeEntry[] }>("GET", "/api/manage/changes", undefined, t),
  addChange: (t: string, c: { changedOn: string; kind: ChangeKind; note: string; url?: string | null }) => call<{ ok: boolean; id: number }>("POST", "/api/manage/changes", c, t),
  deleteChange: (t: string, id: number) => call<{ ok: boolean }>("POST", "/api/manage/changes/delete", { id }, t),
  setRxStatus: (t: string, key: string, status: RxStatus) => call<{ ok: boolean }>("POST", "/api/manage/prescriptions", { key, status }, t),
  deleteAll: (t: string) => call<{ deleted: boolean }>("POST", "/api/manage/delete", undefined, t),
};

export const api: typeof liveApi = DEMO
  ? {
      ...(Object.fromEntries(Object.keys(liveApi).map((k) => [k, readonly])) as unknown as typeof liveApi),
      report: (domain: string) => demoCall(() => demoReport(domain)),
      screen: (domain: string) => demoCall(() => demoScreen(domain)),
      categories: async () => ({ categories: [] }),
    }
  : liveApi;

/** 오류 코드 → 사람이 읽는 문장 */
export function explainError(e: unknown): string {
  if (!(e instanceof ApiError)) return "연결에 실패했습니다. 잠시 후 다시 시도해 주세요.";
  const m: Record<string, string> = {
    invalid_input: "입력값을 확인해 주세요.",
    ip_literal: "IP 주소 말고 도메인을 넣어 주세요. 예: example.com",
    single_label: "도메인 전체를 넣어 주세요. 예: example.com",
    internal_host: "공개된 도메인만 검사할 수 있습니다.",
    port_or_userinfo_not_allowed: "포트 번호나 계정 정보 없이 도메인만 넣어 주세요.",
    scheme_not_allowed: "http 또는 https 주소만 넣을 수 있습니다.",
    self_domain: "이 서비스의 도메인은 검사할 수 없습니다.",
    turnstile_failed: "봇 확인을 통과하지 못했습니다. 확인 상자를 다시 눌러 주세요.",
    rate_limited: "요청이 많습니다. 잠시 후 다시 시도해 주세요.",
    email_domain_mismatch: "회사 도메인과 같은 주소의 이메일만 쓸 수 있습니다. 없다면 '사이트에 확인 코드 올리기'를 써 주세요.",
    mail_not_configured: "메일 발송을 아직 준비 중입니다. '사이트에 확인 코드 올리기'로 확인해 주세요.",
    mail_failed: "메일을 보내지 못했습니다. 잠시 후 다시 시도해 주세요.",
    invalid_token: "링크나 코드가 만료되었거나 이미 사용되었습니다.",
    token_not_found_on_site: "사이트에서 확인 코드를 찾지 못했습니다. 배포가 끝났는지 확인해 주세요.",
    unknown_category: "카테고리를 다시 골라 주세요.",
    unauthorized: "관리 권한이 없습니다. 소유 확인을 다시 해 주세요.",
    not_found: "아직 평가 기록이 없습니다.",
    generic_name: "카테고리 이름이나 질문에 흔히 나오는 말이라 회사 이름으로 쓸 수 없어요. 고유한 이름을 넣어 주세요.",
    invalid_date: "날짜를 확인해 주세요. 오늘 이후 날짜는 넣을 수 없어요.",
    too_many: "기록이 너무 많아요. 오래된 기록을 지운 뒤 다시 해 주세요.",
    generic_alias: "흔히 쓰는 말이 별칭에 있어요. 다른 회사 답변까지 우리로 잡히게 되니 빼 주세요.",
    demo_readonly: "미리보기라 실제로 저장하거나 다시 읽지 않아요. 서비스가 열리면 이 버튼이 바로 동작해요.",
    demo_other_domain: "이 미리보기는 한 회사 전용이에요. 미리 채워 둔 주소로 봐 주세요.",
  };
  return m[e.code] ?? "처리하지 못했습니다. 잠시 후 다시 시도해 주세요.";
}
