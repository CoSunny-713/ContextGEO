import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Readiness } from "../api";
import { checkReadability } from "@geo/core/src/readiness";
import { todo } from "../lib/readiness";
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
  await waitFor(() => expect(screen.queryByRole("button", { name: "확인하는 중" })).toBeNull());
  return r;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("AI 비서 점검 화면", () => {
  it("결과가 나오면 입력칸 대신 무엇을 못 찾았는지부터 이름으로 말한다", async () => {
    await check(base);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("배송 정보와 후기 수를\n못 찾았어요");
    expect(screen.queryByLabelText("상품 페이지 주소")).toBeNull();
  });
  it("찾은 값과 못 찾은 항목을 한 줄씩 보여 준다", async () => {
    await check(base);
    const tag = screen.getByRole("list", { name: "페이지에서 찾은 상품 정보" });
    expect(within(tag).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["가격18,000원", "배송못 찾음", "반품7일 이내", "후기 수못 찾음"]);
  });
  it("못 찾은 항목은 하나만 앞세우지 않고 같은 칸에 함께 적는다", async () => {
    await check(withStatus({ price: "fail", refund: "fail" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("상품 정보를\n못 찾았어요");
    expect(within(screen.getByTestId("copy-lines")).getAllByRole("listitem").map((l) => l.textContent)).toEqual([
      "판매가 ○원", "배송비 ○원, 결제 후 ○일 이내 출고", "받은 날부터 ○일 이내 반품 가능, 반품비 ○원",
    ]);
    expect(screen.getAllByRole("button", { name: "문구 복사" })).toHaveLength(1);
    expect(screen.getByText(/후기 수는/)).toBeTruthy();
    expect(screen.queryByText(/다음에 할 일/)).toBeNull();
  });
  it("복사할 문구에 지어낸 숫자를 넣지 않는다", async () => {
    await check(withStatus({ price: "fail", refund: "fail" }));
    expect(screen.getByTestId("copy-lines").textContent).not.toMatch(/\d/);
  });
  it.each(["shop", "service"] as const)("문구를 숫자로 채워 넣으면 다시 점검할 때 찾는다 (%s)", (kind) => {
    const r = { ...withStatus({ price: "fail", shipping: "fail", refund: "fail" }), kind };
    const html = todo(r)!.lines.map((l) => `<p>${l.replace(/○(?=일)/g, "7").replace(/○(?=원)/g, "3,000")}</p>`).join("");
    const failed = checkReadability(html, { kind, truncated: false }).filter((i) => i.status === "fail").map((i) => i.id);
    for (const id of ["price", "shipping", "refund"]) expect(failed).not.toContain(id);
  });
  it("후기 수만 없으면 복사할 문구 없이 확인할 곳만 알려 준다", async () => {
    await check(withStatus({ shipping: "pass" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("후기 수를\n못 찾았어요");
    expect(screen.queryByRole("button", { name: "문구 복사" })).toBeNull();
    expect(screen.getByText(/후기 표시 설정/)).toBeTruthy();
  });
  it("셋까지는 못 찾은 항목을 모두 이름으로 부른다", async () => {
    await check(withStatus({ price: "fail" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("가격, 배송 정보, 후기 수를\n못 찾았어요");
  });
  it("이미지에만 적은 내용은 못 찾는다고 밝힌다", async () => {
    await check(base);
    expect(screen.getByText(/이미지에만 적힌 내용도/)).toBeTruthy();
  });
  it("못 찾은 항목의 문구를 한 번에 복사한다", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await check(withStatus({ refund: "fail" }));
    fireEvent.click(screen.getByRole("button", { name: "문구 복사" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "복사했어요" })).toBeTruthy());
    expect(writeText).toHaveBeenCalledWith("배송비 ○원, 결제 후 ○일 이내 출고\n받은 날부터 ○일 이내 반품 가능, 반품비 ○원");
  });
  it("봇이 막혀 있으면 그것만 권한다", async () => {
    await check(withStatus({ bots: "fail" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("막고 있어요");
    expect(screen.getByRole("heading", { level: 2 }).textContent).toContain("robots.txt");
    expect(screen.queryByRole("button", { name: "문구 복사" })).toBeNull();
  });
  it("다 찾으면 할 일을 억지로 만들지 않는다", async () => {
    await check(withStatus({ shipping: "pass", reviews: "pass" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("상품 정보를\n모두 찾았어요");
    expect(screen.queryByRole("button", { name: "문구 복사" })).toBeNull();
  });
  it("앞부분만 읽어 모르는 항목은 '못 찾음'으로 세지 않는다", async () => {
    await check(withStatus({ shipping: "unknown", reviews: "unknown" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).not.toContain("못 찾았어요");
    expect(screen.getAllByText("확인 불가")).toHaveLength(2);
    expect(screen.queryByText(/모두 찾았어요/)).toBeNull();
  });
  it("찾은 내용과 등록 방법은 접혀 있다", async () => {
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
    expect(screen.getByText(/더 추천하는지는 아직 확인되지 않았어요/)).toBeTruthy();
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
