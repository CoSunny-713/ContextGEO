/**
 * 고정 창(fixed window) 레이트리밋, D1 저장.
 * 키 예: "screen:ip:<hash>", "recheck:company:12", "accuracy:domain:example.com", "brand:site:example.com"
 */
export interface RateRule { limit: number; windowSec: number }

export const RATE_RULES = {
  screenPerIp: { limit: 20, windowSec: 3600 },
  recheckPerCompany: { limit: 3, windowSec: 3600 }, // 실행계획 P3-11: 회사당 1시간 3회
  accuracyPerCompany: { limit: 1, windowSec: 7 * 24 * 3600 }, // P3-12: 회사당 주 1회
  registerPerIp: { limit: 5, windowSec: 3600 },
  siteVerifyPerDomain: { limit: 10, windowSec: 3600 },
  rescreenPerDomain: { limit: 3, windowSec: 3600 }, // 등록 전 "고쳤어요, 다시 확인": 도메인당 1시간 3회 (AI 호출 0, 사이트 읽기만)
  readinessPerSite: { limit: 10, windowSec: 3600 }, // AI 비서 점검: 사이트당 1시간 10회 (AI 호출 0, 한 번에 최대 7번 요청: robots, 넣은 쪽, 상품·요금 쪽, 더 읽는 쪽 3, poppy)
  // 이름 질문(유료) 시작: 사이트(등록 도메인 단위)당 주 3회 = 첫 확인 + 정답 첫 저장 + 정확도 다시 묻기.
  // 회사 id가 아니라 사이트로 세므로 삭제 후 재등록, 서브도메인 돌려쓰기로 다시 열리지 않는다 (리뷰 H3·L3, 11-30)
  brandPerSite: { limit: 3, windowSec: 7 * 24 * 3600 },
} as const satisfies Record<string, RateRule>;

/**
 * 2단계 국가 도메인 (co.kr 등). 이 목록에 있으면 끝 3마디, 아니면 끝 2마디를 사이트로 본다.
 * Public Suffix List 전체가 아니라 근사치다 [추론]: 목록에 없는 공용 접미사(vercel.app 등)는 그 접미사 전체가 한 사이트로 묶여
 * 한도를 같이 쓴다. 공용 접미사 등록 자체를 막는 건 별도 과제(리뷰 M1).
 */
const SECOND_LEVEL = new Set(["co.kr", "or.kr", "ne.kr", "go.kr", "ac.kr", "re.kr", "pe.kr", "ms.kr", "hs.kr", "es.kr", "sc.kr", "kg.kr", "seoul.kr", "co.uk", "org.uk", "ac.uk", "co.jp", "or.jp", "ne.jp", "com.au", "com.cn", "com.tw", "com.sg", "com.br"]);

/** a.b.example.co.kr → example.co.kr, x.example.com → example.com */
export function siteKey(domain: string): string {
  const parts = domain.toLowerCase().split(".").filter(Boolean);
  const n = parts.length >= 3 && SECOND_LEVEL.has(parts.slice(-2).join(".")) ? 3 : 2;
  return parts.slice(-n).join(".");
}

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
