import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Readiness } from "../api";
import { Ready } from "./Ready";

const base: Readiness = {
  domain: "shop.example.com", kind: "shop", page: { url: "https://shop.example.com/product/1", from: "found" },
  items: [
    { id: "bots", status: "pass", detail: "막지 않아요" },
    { id: "price", status: "pass", detail: "가격이 글자로 있어요", evidence: "판매가 18,000원 <img src=x>" },
    { id: "shipping", status: "fail", detail: "배송 이야기를 글자로 못 찾았어요" },
    { id: "structured", status: "fail", detail: "없어요", reference: true },
  ],
  signals: { platform: "imweb", kakaoChannel: false, poppy: "none" },
};
const respond = (status: number, json: unknown) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(json), { status })));
async function submit() {
  fireEvent.change(screen.getByLabelText("상품 페이지 주소"), { target: { value: "shop.example.com" } });
  fireEvent.click(screen.getByRole("button", { name: "점검하기" }));
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("AI 비서 점검 화면", () => {
  it("점검 전에도 입구 지도와 확인 날짜, 출처를 볼 수 있다", () => {
    render(<Ready />);
    for (const n of ["Meta Muse", "카카오 하츠", "모두의 AI", "피클"]) expect(screen.getByRole("heading", { name: n })).toBeTruthy();
    expect(screen.getAllByText(/2026-12-25/).length).toBeGreaterThan(0);
    for (const a of screen.getAllByRole("link", { name: /안내|발표|규격/ })) expect(a.getAttribute("href")).toMatch(/^https:\/\//);
  });
  it("찾은 글자를 근거로 보여 주고 HTML로 해석하지 않는다", async () => {
    respond(200, base);
    const { container } = render(<Ready />);
    await submit();
    await waitFor(() => expect(screen.getByText(/판매가 18,000원 <img src=x>/)).toBeTruthy());
    expect(container.querySelector("img")).toBeNull();
  });
  it("못 찾은 항목에만 보탤 글을 권하고, 참고 항목에는 권하지 않는다", async () => {
    respond(200, base);
    render(<Ready />);
    await submit();
    await waitFor(() => expect(screen.getByRole("heading", { name: "글로 보태면 좋은 것 1개" })).toBeTruthy());
    expect(screen.getByText(/배송비 3,000원, 결제 후 2일 안에 출고/)).toBeTruthy();
  });
  it("AI가 골라 준다고 약속하지 않는다", async () => {
    respond(200, base);
    render(<Ready />);
    await submit();
    await waitFor(() => expect(screen.getByText(/고른다는 뜻은 아니에요/)).toBeTruthy());
  });
  it("페이지를 못 읽었으면 할 일 대신 못 읽은 이유를 말한다", async () => {
    respond(200, { ...base, fetchError: "robots", items: base.items.map((i) => ({ ...i, status: "unknown", evidence: undefined })) });
    render(<Ready />);
    await submit();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("robots.txt"));
    expect(screen.queryByRole("heading", { name: /보태면/ })).toBeNull();
  });
  it("사이트에서 본 것을 해당 입구 옆에 붙인다", async () => {
    respond(200, { ...base, signals: { ...base.signals, poppy: "ok" } });
    render(<Ready />);
    await submit();
    await waitFor(() => expect(screen.getByText("우리 사이트: 파일이 있어요")).toBeTruthy());
    expect(screen.getByText(/아임웹으로 만든 사이트/)).toBeTruthy();
  });
  it("오류를 사람 말로 알려 준다", async () => {
    respond(429, { error: "rate_limited" });
    render(<Ready />);
    await submit();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("요청이 많습니다"));
  });
});
