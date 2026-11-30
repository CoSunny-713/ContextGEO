import type { BudgetCounter } from "./budget-do";

export interface Env {
  DB: D1Database;
  /** Workers static assets (apps/web/dist) */
  ASSETS?: Fetcher;
  BUDGET: DurableObjectNamespace<BudgetCounter>;
  MEASURE_WORKFLOW: Workflow;
  /** Anthropic 키. Cloudflare Secret으로만 존재한다 (wrangler secret put GEO_CLAUDE_KEY). */
  GEO_CLAUDE_KEY?: string;
  TURNSTILE_SECRET?: string;
  /** 관리 엔드포인트용 (Secret) */
  ADMIN_TOKEN?: string;
  /** 해시 솔트 (Secret). IP·토큰 해시에 사용 */
  HASH_SALT?: string;
  /** 우리 서비스 도메인 — 서류 전형 대상에서 제외 */
  SELF_DOMAIN?: string;
  DAILY_CAP_USD?: string;
  MONTHLY_CAP_USD?: string;
  /** 지정되면 이 값으로 메일 발송. 없으면 발송하지 않고 실패 처리 (H7 대기) */
  MAIL_KEY?: string;
  /** 결과 메일에 넣을 서비스 주소 (예: https://서비스도메인). 도메인을 정하기 전엔 비워 두면 결과 메일을 보내지 않는다 */
  PUBLIC_ORIGIN?: string;
}
