import { describe, expect, it, vi } from "vitest";
import { notifyWeeklyResults } from "../src/notify";
import { createFakeD1 } from "./fake-d1";
import { seedCategory } from "./seed";

async function db() {
  const { d1 } = createFakeD1();
  await seedCategory(d1);
  await d1.prepare("UPDATE companies SET verified_at = datetime('now'), owner_email = 'ceo@daglo.ai', consent_marketing = 1 WHERE id = 1").run();
  await d1.prepare("UPDATE companies SET verified_at = datetime('now'), owner_email = 'ceo@newco.kr', consent_marketing = 0 WHERE id = 2").run();
  const ins = (id: number, total: number, low: number, high: number) =>
    d1.prepare("INSERT INTO scores (company_id, spec_version, scoring_version, total, ci_low, ci_high, rank, sample_size, metrics_json) VALUES (?, 'v4.0', 's3', ?, ?, ?, 'staff', 20, '{}')").bind(id, total, low, high).run();
  await ins(1, 20, 12, 28);
  await ins(1, 24, 16, 32);
  await ins(2, 30, 20, 40);
  return d1;
}

describe("주간 결과 메일", () => {
  it("수신 동의한 확인된 회사에만, 범위가 겹치면 '비슷해요'. 링크엔 토큰 없음", async () => {
    const d1 = await db();
    const sent: Array<{ to: string; r: { link: string; change: string; rankName: string } }> = [];
    const out = await notifyWeeklyResults(d1, { sendMagicLink: async () => {}, sendWeeklyResult: async (to, r) => void sent.push({ to, r }) }, 1, "https://svc.example.com");
    expect(out).toEqual({ sent: 1, failed: 0, skipped: false });
    expect(sent[0]!.to).toBe("ceo@daglo.ai");
    expect(sent[0]!.r).toMatchObject({ link: "https://svc.example.com/c/daglo.ai", change: "지난번과 비슷해요 (오차 범위 안)", rankName: "사원" });
  });
  it("서비스 주소를 정하기 전엔 보내지 않는다", async () => {
    const d1 = await db();
    const send = vi.fn();
    expect(await notifyWeeklyResults(d1, { sendMagicLink: async () => {}, sendWeeklyResult: send }, 1, undefined)).toMatchObject({ skipped: true });
    expect(send).not.toHaveBeenCalled();
  });
  it("발송 실패는 개수만 세고 측정을 깨지 않는다 (로그에 주소 없음)", async () => {
    const d1 = await db();
    const log = vi.spyOn(console, "log");
    const out = await notifyWeeklyResults(d1, { sendMagicLink: async () => {}, sendWeeklyResult: async () => { throw new Error("x"); } }, 1, "https://svc.example.com");
    expect(out.failed).toBe(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain("ceo@");
  });
});
