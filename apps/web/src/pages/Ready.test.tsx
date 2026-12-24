import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Readiness } from "../api";
import { Ready } from "./Ready";

const base: Readiness = {
  domain: "shop.example.com", kind: "shop", page: { url: "https://shop.example.com/product/1", from: "found" },
  items: [
    { id: "bots", status: "pass", detail: "막지 않아요" },
    { id: "body", status: "pass", detail: "837자" },
    { id: "price", status: "pass", detail: "가격이 글자로 있어요", value: "18,000원", evidence: "판매가 18,000원 <img src=x>" },
    { id: "shipping", status: "fail", detail: "배송 이야기를 글자로 못 찾았어요" },
    { id: "refund", status: "pass", detail: "있어요", value: "7일 이내 반품", evidence: "7일 이내 반품" },
    { id: "reviews", status: "fail", detail: "후기 수를 못 찾았어요" },
    { id: "structured", status: "fail", detail: "없어요", reference: true },
  ],
  signals: { platform: "imweb", kakaoChannel: false, poppy: "none" },
};
const withStatus = (over: Partial<Record<string, "pass" | "fail" | "unknown">>) => ({ ...base, items: base.items.map((i) => ({ ...i, status: over[i.id] ?? i.status })) });
const respond = (status: number, json: unknown) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(json), { status })));
async function check(json: unknown, status = 200) {
  respond(status, json);
  const r = render(<Ready />);
  fireEvent.change(screen.getByLabelText("상품 페이지 주소"), { target: { value: "shop.example.com" } });
  fireEvent.click(screen.getByRole("button", { name: "점검하기" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "읽고 있어요" })).toBeNull());
  return r;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("AI 비서 점검 화면", () => {
  it("결과가 나오면 입력칸 대신 한 문장 결론이 먼저 보인다", async () => {
    await check(base);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("AI에게 2가지가\n안 보여요");
    expect(screen.queryByLabelText("상품 페이지 주소")).toBeNull();
  });
  it("AI가 읽은 값과 빈칸을 한 줄씩 보여 준다", async () => {
    await check(base);
    const tag = screen.getByRole("list", { name: "AI가 읽은 상품 정보" });
    expect(within(tag).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["가격18,000원", "배송안 보여요", "반품7일 이내 반품", "후기안 보여요"]);
  });
  it("지금 할 일은 하나만 권하고, 복사할 문장에는 지어낸 숫자를 넣지 않는다", async () => {
    await check(base);
    expect(screen.getAllByRole("button", { name: "문장 복사" })).toHaveLength(1);
    const line = screen.getByTestId("copy-line").textContent!;
    expect(line).toContain("배송비");
    expect(line).not.toMatch(/\d/);
  });
  it("문장을 복사한다", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await check(base);
    fireEvent.click(screen.getByRole("button", { name: "문장 복사" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "복사했어요" })).toBeTruthy());
    expect(writeText).toHaveBeenCalledWith(screen.getByTestId("copy-line").textContent);
  });
  it("봇이 막혀 있으면 그것부터 권한다", async () => {
    await check(withStatus({ bots: "fail" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("들어오지 못해요");
    expect(screen.getByRole("heading", { level: 2 }).textContent).toContain("robots.txt");
  });
  it("다 읽히면 할 일을 억지로 만들지 않는다", async () => {
    await check(withStatus({ shipping: "pass", reviews: "pass" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("다 읽혀요");
    expect(screen.queryByRole("button", { name: "문장 복사" })).toBeNull();
  });
  it("앞부분만 읽어 모르는 항목은 '안 보여요'로 세지 않는다", async () => {
    await check(withStatus({ shipping: "unknown", reviews: "unknown" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).not.toContain("안 보여요");
    expect(screen.getAllByText("확인 못 했어요")).toHaveLength(2);
    expect(screen.queryByText(/다 읽혀요/)).toBeNull();
  });
  it("근거와 들어가는 길은 접혀 있다", async () => {
    const { container } = await check(base);
    const all = [...container.querySelectorAll("details")];
    expect(all.length).toBeGreaterThan(0);
    expect(all.every((d) => !d.open)).toBe(true);
  });
  it("근거 글자를 HTML로 해석하지 않는다", async () => {
    const { container } = await check(base);
    expect(screen.getByText(/판매가 18,000원 <img src=x>/)).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
  });
  it("AI가 골라 준다고 약속하지 않는다", async () => {
    await check(base);
    expect(screen.getByText(/꼭 추천되는 건 아니에요/)).toBeTruthy();
  });
  it("비서 네 곳의 상태, 확인 날짜, 출처를 볼 수 있다", () => {
    render(<Ready />);
    for (const n of ["Meta Muse", "카카오 하츠", "모두의 AI", "피클"]) expect(screen.getByText(n)).toBeTruthy();
    expect(screen.getAllByText(/2026-12-25 확인/).length).toBeGreaterThan(0);
    for (const a of screen.getAllByRole("link")) expect(a.getAttribute("href")).toMatch(/^https:\/\//);
  });
  it("페이지를 못 읽었으면 이유를 말하고 주소를 다시 넣게 한다", async () => {
    await check({ ...base, fetchError: "robots" });
    expect(screen.getByRole("alert").textContent).toContain("robots.txt");
    expect(screen.getByLabelText("상품 페이지 주소")).toBeTruthy();
  });
  it("오류를 사람 말로 알려 준다", async () => {
    await check({ error: "rate_limited" }, 429);
    expect(screen.getByRole("alert").textContent).toContain("요청이 많습니다");
  });
  it("다른 주소를 다시 넣을 수 있다", async () => {
    await check(base);
    fireEvent.click(screen.getByRole("button", { name: "다른 페이지 점검" }));
    expect(screen.getByLabelText("상품 페이지 주소")).toBeTruthy();
  });
});
