/**
 * 매일 정리 (개인정보 처리방침의 보관 기간 이행).
 * - IP 해시가 들어간 레이트리밋 행: 2일 이내 삭제
 * - 그 밖의 레이트리밋 행: 8일 (주 1회 제한 창 7일 + 여유 1일)
 * - Turnstile 재사용 방지 기록: 1일 (토큰 유효시간 300초보다 충분히 김)
 * - 만료된 메일 링크(이메일 포함)·사이트 확인 토큰: 만료 후 1일
 */
const DAY_MS = 24 * 3600 * 1000;

export async function dailyCleanup(db: D1Database, nowMs = Date.now()) {
  const nowSec = Math.floor(nowMs / 1000);
  const r = await db.batch([
    db.prepare("DELETE FROM rate_limits WHERE key LIKE ? AND window_start < ?").bind("%:ip:%", nowSec - 2 * 86400),
    db.prepare("DELETE FROM rate_limits WHERE window_start < ?").bind(nowSec - 8 * 86400),
    db.prepare("DELETE FROM turnstile_seen WHERE seen_at < ?").bind(nowMs - DAY_MS),
    db.prepare("DELETE FROM magic_links WHERE expires_at < ?").bind(nowMs - DAY_MS),
    db.prepare("DELETE FROM site_challenges WHERE expires_at < ?").bind(nowMs - DAY_MS),
  ]);
  return r.reduce((n, x) => n + (x.meta.changes ?? 0), 0);
}
