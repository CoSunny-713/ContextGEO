/**
 * 고정 창(fixed window) 레이트리밋, D1 저장.
 * 키 예: "screen:ip:<hash>", "recheck:company:12", "accuracy:company:12"
 */
export interface RateRule { limit: number; windowSec: number }

export const RATE_RULES = {
  screenPerIp: { limit: 20, windowSec: 3600 },
  recheckPerCompany: { limit: 3, windowSec: 3600 }, // 실행계획 P3-11: 회사당 1시간 3회
  accuracyPerCompany: { limit: 1, windowSec: 7 * 24 * 3600 }, // P3-12: 회사당 주 1회
  registerPerIp: { limit: 5, windowSec: 3600 },
  siteVerifyPerDomain: { limit: 10, windowSec: 3600 },
  rescreenPerDomain: { limit: 3, windowSec: 3600 }, // 등록 전 "고쳤어요, 다시 확인": 도메인당 1시간 3회 (AI 호출 0, 사이트 읽기만)
} as const satisfies Record<string, RateRule>;

export async function hitRateLimit(db: D1Database, key: string, rule: RateRule, nowMs = Date.now()): Promise<{ allowed: boolean; remaining: number; retryAfterSec: number }> {
  const windowStart = Math.floor(nowMs / 1000 / rule.windowSec) * rule.windowSec;
  const row = await db
    .prepare(
      `INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)
       ON CONFLICT(key, window_start) DO UPDATE SET count = count + 1
       RETURNING count`,
    )
    .bind(key, windowStart)
    .first<{ count: number }>();
  const count = row?.count ?? 1;
  const retryAfterSec = windowStart + rule.windowSec - Math.floor(nowMs / 1000);
  return { allowed: count <= rule.limit, remaining: Math.max(0, rule.limit - count), retryAfterSec };
}
