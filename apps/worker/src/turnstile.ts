import { sha256Hex } from "./crypto";

/**
 * Turnstile 서버 검증 (레드팀 필수 3번). 토큰 없음·실패·재사용 → false.
 * siteverify: https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
 */
export async function verifyTurnstile(
  db: D1Database,
  secret: string | undefined,
  token: unknown,
  remoteIp: string | null,
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  if (!secret || typeof token !== "string" || token.length < 10 || token.length > 2048) return false;
  const hash = await sha256Hex(token);
  const seen = await db.prepare("SELECT 1 AS x FROM turnstile_seen WHERE token_hash = ?").bind(hash).first();
  if (seen) return false;
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  if (remoteIp) form.append("remoteip", remoteIp);
  let ok = false;
  try {
    const res = await fetcher("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
    const data = (await res.json()) as { success?: boolean };
    ok = data.success === true;
  } catch {
    ok = false;
  }
  if (ok) await db.prepare("INSERT INTO turnstile_seen (token_hash, seen_at) VALUES (?, ?)").bind(hash, Date.now()).run();
  return ok;
}
