/** API 타입과 호출. 서버와 같은 도메인(/api)이라 CORS 없음. */
export type CheckStatus = "pass" | "fail" | "unknown";
export type CheckId = "robots_ai_bots" | "indexable" | "text_basics" | "numbers" | "sources" | "listed_on_cited_sites";
export interface Check { id: CheckId; status: CheckStatus; detail: string }
export interface Provisional { total: number; rank: string; rankName: string; docsPassed: number }
export interface AiSearch { checked: number; mentioned: number }
export interface Screening { domain: string; passed: number; checks: Check[]; fetchError?: string; cached?: boolean; provisional?: Provisional; aiSearch?: AiSearch }
export interface HistoryPoint { date: string; total: number; rank: string; discovery: { k: number; n: number }; docs: number }
export interface WeekCount { date: string; k: number; n: number }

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
}
export interface BrandStage { measuredAt: string; responses: number; ownDomainCited: number; claims: { correct: number; total: number } }
export interface Answer { prompt: string; repetition: number; text: string; citations: { url: string; title?: string }[]; mentioned: boolean; recommended: boolean }
export interface Report {
  domain: string;
  registered: boolean;
  name?: string | null;
  verified?: boolean;
  category?: { slug: string; name: string } | null;
  measuredAt?: string | null;
  model?: string | null;
  score?: Score | null;
  prompts?: { prompt: string; runs: { mentioned: boolean; recommended: boolean }[] }[];
  answers?: Answer[];
  insights?: Insights | null;
  ladder?: { brand: BrandStage | null; usecaseEnabled: boolean };
  screening: Screening | null;
  provisional?: Provisional;
  aiSearch?: AiSearch;
  history?: HistoryPoint[];
  weekAgo?: HistoryPoint | null;
  weekly?: { thisWeek: WeekCount | null; lastWeek: WeekCount | null } | null;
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

export const api = {
  categories: () => call<{ categories: { slug: string; name: string }[] }>("GET", "/api/categories"),
  screen: (domain: string, turnstileToken: string) => call<Screening>("POST", "/api/screen", { domain, turnstileToken }),
  report: (domain: string) => call<Report>("GET", `/api/companies/${encodeURIComponent(domain)}/report`),
  registerByEmail: (b: { domain: string; name: string; categorySlug: string; email: string; consentRequired: true; consentMarketing: boolean; turnstileToken: string }) =>
    call<{ status: string }>("POST", "/api/companies", b),
  verifyEmail: (token: string) => call<{ manageToken: string; domain: string }>("POST", "/api/verify", { token }),
  siteStart: (b: { domain: string; name: string; categorySlug: string; consentRequired: true; turnstileToken: string }) =>
    call<{ token: string; meta: string; file: { path: string; url: string; content: string }; expiresInDays: number }>("POST", "/api/companies/site-verification", b),
  siteCheck: (domain: string, token: string) => call<{ manageToken: string; method: string; domain: string }>("POST", "/api/companies/site-verification/check", { domain, token }),
  facts: (t: string, f: { price?: string; target?: string; feature?: string }) => call<{ ok: boolean; measurementStarted: boolean }>("POST", "/api/manage/facts", f, t),
  recheckDocs: (t: string) => call<{ screening: Screening; total: number | null }>("POST", "/api/manage/recheck-docs", undefined, t),
  askAccuracy: (t: string) => call<{ queued: boolean }>("POST", "/api/manage/accuracy", undefined, t),
  deleteAll: (t: string) => call<{ deleted: boolean }>("POST", "/api/manage/delete", undefined, t),
};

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
  };
  return m[e.code] ?? "처리하지 못했습니다. 잠시 후 다시 시도해 주세요.";
}
