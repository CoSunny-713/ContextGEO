import { describe, expect, it } from "vitest";
import { dailyCleanup } from "../src/cleanup";
import { createFakeD1 } from "./fake-d1";
import { seedCategory } from "./seed";

const NOW = Date.UTC(2026, 11, 10);
const sec = (ms: number) => Math.floor(ms / 1000);
const DAY = 86400_000;

describe("dailyCleanup (보관 기간)", () => {
  it("IP 키는 2일, 회사 키는 8일, 만료 토큰·이메일 행은 1일 뒤 삭제", async () => {
    const { d1, raw } = createFakeD1();
    await seedCategory(d1);
    const ins = (sql: string, ...a: unknown[]) => raw.prepare(sql).run(...(a as never[]));
    ins("INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)", "screen:ip:old", sec(NOW - 3 * DAY));
    ins("INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)", "screen:ip:new", sec(NOW - 1 * DAY));
    ins("INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)", "accuracy:company:2", sec(NOW - 6 * DAY));
    ins("INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)", "accuracy:company:3", sec(NOW - 9 * DAY));
    ins("INSERT INTO turnstile_seen (token_hash, seen_at) VALUES (?, ?)", "t-old", NOW - 2 * DAY);
    ins("INSERT INTO turnstile_seen (token_hash, seen_at) VALUES (?, ?)", "t-new", NOW - 1000);
    ins("INSERT INTO magic_links (token_hash, company_id, email, expires_at) VALUES (?, 2, ?, ?)", "m-old", "a@newco.kr", NOW - 2 * DAY);
    ins("INSERT INTO magic_links (token_hash, company_id, email, expires_at) VALUES (?, 2, ?, ?)", "m-new", "b@newco.kr", NOW + 1000);
    ins("INSERT INTO site_challenges (token_hash, company_id, expires_at) VALUES (?, 2, ?)", "s-old", NOW - 2 * DAY);

    expect(await dailyCleanup(d1, NOW)).toBe(5);
    const keys = (raw.prepare("SELECT key FROM rate_limits ORDER BY key").all() as Array<{ key: string }>).map((r) => r.key);
    expect(keys).toEqual(["accuracy:company:2", "screen:ip:new"]);
    expect(raw.prepare("SELECT token_hash FROM turnstile_seen").all()).toEqual([{ token_hash: "t-new" }]);
    expect(raw.prepare("SELECT token_hash FROM magic_links").all()).toEqual([{ token_hash: "m-new" }]);
    expect(raw.prepare("SELECT COUNT(*) AS n FROM site_challenges").get()).toEqual({ n: 0 });
  });
});
