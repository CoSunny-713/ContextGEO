import { compareTotals, RANKS } from "@geo/core";
import type { MailSender } from "./mail";

/**
 * 주간 측정이 끝나면 결과 메일을 원한 회사(소유 확인 + 수신 동의 + 메일 주소)에 보낸다.
 * 보낼 주소(origin)는 서비스 도메인이 정해진 뒤 PUBLIC_ORIGIN 설정값으로. 없으면 보내지 않는다.
 * 실패해도 측정은 성공으로 둔다. 로그에는 개수만 (주소·이름 없음).
 */
export async function notifyWeeklyResults(db: D1Database, mail: MailSender, categoryId: number, origin: string | undefined): Promise<{ sent: number; failed: number; skipped: boolean }> {
  if (!origin) return { sent: 0, failed: 0, skipped: true };
  const { results } = await db
    .prepare("SELECT id, domain, name, owner_email FROM companies WHERE category_id = ? AND verified_at IS NOT NULL AND consent_marketing = 1 AND owner_email IS NOT NULL")
    .bind(categoryId).all<{ id: number; domain: string; name: string; owner_email: string }>();
  let sent = 0;
  let failed = 0;
  for (const co of results) {
    const { results: two } = await db
      .prepare("SELECT total, ci_low, ci_high, rank FROM scores WHERE company_id = ? ORDER BY id DESC LIMIT 2")
      .bind(co.id).all<{ total: number; ci_low: number; ci_high: number; rank: string }>();
    const [now, before] = two;
    if (!now) continue;
    const ch = before ? compareTotals({ total: now.total, low: now.ci_low, high: now.ci_high }, { total: before.total, low: before.ci_low, high: before.ci_high }) : null;
    const change = ch === "up" ? "지난번보다 올랐어요 (오차 범위를 넘음)" : ch === "down" ? "지난번보다 내려갔어요 (오차 범위를 넘음)" : ch === "same" ? "지난번과 비슷해요 (오차 범위 안)" : "첫 측정이에요";
    try {
      await mail.sendWeeklyResult(co.owner_email, {
        link: `${origin}/c/${encodeURIComponent(co.domain)}`,
        manageLink: `${origin}/manage?domain=${encodeURIComponent(co.domain)}`,
        name: co.name,
        rankName: RANKS.find((r) => r.id === now.rank)?.name ?? now.rank,
        change,
      });
      sent++;
    } catch {
      failed++;
    }
  }
  console.log(`weekly result mail: sent=${sent} failed=${failed}`);
  return { sent, failed, skipped: false };
}
