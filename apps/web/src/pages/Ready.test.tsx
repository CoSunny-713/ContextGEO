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
  fireEvent.click(screen.getByRole("button", { name: "내 페이지 점검하기" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "확인하는 중" })).toBeNull());
  return r;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe("AI 비서 점검 화면", () => {
  it("결과가 나오면 입력칸 대신 무엇을 못 찾았는지부터 이름으로 말한다", async () => {
    await check(base);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("배송 정보와 후기 수를\n못 찾았어요");
    expect(screen.queryByLabelText("상품 페이지 주소")).toBeNull();
  });
  it("찾은 값과 못 찾은 항목을 한 줄씩 보여 준다", async () => {
    await check(base);
    const tag = screen.getByRole("list", { name: "페이지에서 찾은 상품 정보" });
    expect(within(tag).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["얼마예요?18,000원", "배송은요?못 찾음배송비 ○원, 결제 후 ○일 이내 출고", "반품돼요?7일 이내", "후기는 몇 개예요?못 찾음쇼핑몰 설정에서 후기 개수가 표시되는지 확인"]);
  });
  const rows = () => screen.getAllByTestId("fix").map((f) => f.textContent);
  it("못 찾은 항목은 하나만 앞세우지 않고 각 줄 바로 아래에 적는다", async () => {
    await check(withStatus({ price: "fail", refund: "fail" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("상품 정보를\n못 찾았어요");
    expect(rows()).toEqual([
      "판매가 ○원", "배송비 ○원, 결제 후 ○일 이내 출고", "받은 날부터 ○일 이내 반품 가능, 반품비 ○원", "쇼핑몰 설정에서 후기 개수가 표시되는지 확인",
    ]);
  });
  it("문구에 지어낸 숫자를 넣지 않는다", async () => {
    await check(withStatus({ price: "fail", refund: "fail" }));
    expect(rows().join()).not.toMatch(/\d/);
  });
  it.each(["shop", "service"] as const)("문구를 숫자로 채워 넣으면 다시 점검할 때 찾는다 (%s)", (kind) => {
    const r = { ...withStatus({ price: "fail", shipping: "fail", refund: "fail" }), kind };
    const html = todo(r).filter((t) => t.copy).map((t) => `<p>${t.text.replace(/○(?=일)/g, "7").replace(/○(?=원)/g, "3,000")}</p>`).join("");
    const failed = checkReadability(html, { kind, truncated: false }).filter((i) => i.status === "fail").map((i) => i.id);
    for (const id of ["price", "shipping", "refund"]) expect(failed).not.toContain(id);
  });
  it("후기 수만 없으면 복사할 문구 없이 확인할 곳만 알려 준다", async () => {
    await check(withStatus({ shipping: "pass" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("후기 수를\n못 찾았어요");
    expect(screen.queryByRole("button", { name: "문구만 복사" })).toBeNull();
    expect(rows()).toEqual(["쇼핑몰 설정에서 후기 개수가 표시되는지 확인"]);
  });
  it("셋까지는 못 찾은 항목을 모두 이름으로 부른다", async () => {
    await check(withStatus({ price: "fail" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("가격, 배송 정보, 후기 수를\n못 찾았어요");
  });
  it("설명 글자가 거의 없으면 줄을 하나 더해 알린다", async () => {
    await check(withStatus({ body: "fail" }));
    expect(screen.getByText("글자가 거의 없음")).toBeTruthy();
    expect(rows()).toHaveLength(3);
  });
  it("이미지에만 적은 내용은 못 찾는다고 밝힌다", async () => {
    await check(base);
    expect(screen.getByText(/이미지 속 글자는 읽지 않아/)).toBeTruthy();
  });
  it("못 찾은 항목의 문구를 한 번에 복사한다", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await check(withStatus({ refund: "fail" }));
    fireEvent.click(screen.getByRole("button", { name: "문구만 복사" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "복사했어요" })).toBeTruthy());
    expect(writeText).toHaveBeenCalledWith("배송비 ○원, 결제 후 ○일 이내 출고\n받은 날부터 ○일 이내 반품 가능, 반품비 ○원");
  });
  it("봇이 막혀 있으면 그것만 권한다", async () => {
    await check(withStatus({ bots: "fail" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("막고 있어요");
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toContain("Disallow");
    expect(screen.queryByRole("button", { name: "문구만 복사" })).toBeNull();
  });
  it("다 찾으면 할 일을 억지로 만들지 않는다", async () => {
    await check(withStatus({ shipping: "pass", reviews: "pass" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("상품 정보를\n모두 찾았어요");
    expect(screen.queryByRole("button", { name: "문구만 복사" })).toBeNull();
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

  it("첫 화면은 AI 비서가 비교하는 장면을 예시라고 밝히고 보여 준다", () => {
    render(<Ready />);
    expect(screen.getByText(/배송비까지 비교해 줘/)).toBeTruthy();
    expect(screen.getByText(/실제 AI 답변이 아니에요/)).toBeTruthy();
    expect(screen.getByText(/Meta Muse는/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText("서비스, 앱"));
    expect(screen.queryByText(/Meta Muse는/)).toBeNull(); // Muse가 앱을 비교한다는 출처는 없다
    expect(screen.getByText(/해지 조건까지 비교해 줘/)).toBeTruthy();
    expect(screen.getByLabelText("요금 페이지 주소")).toBeTruthy();
  });
  describe("다시 점검", () => {
    const again = async (json: unknown) => {
      respond(200, json);
      fireEvent.click(screen.getByRole("button", { name: "다시 점검하기" }));
      await waitFor(() => expect(screen.queryByRole("button", { name: /확인하는 중|다시 점검하기/ })).toBeNull());
    };
    it("같은 페이지를 다시 읽어 새로 찾은 항목부터 말한다", async () => {
      await check(base);
      fireEvent.click(screen.getByRole("button", { name: "지금 다시 점검" }));
      expect(screen.getByText(/2가지를 못 찾았어요/)).toBeTruthy();
      expect(screen.getAllByRole("term").map((t) => t.textContent)).toEqual(["배송", "후기 수"]);
      await again({ ...withStatus({ shipping: "pass" }), page: { url: "https://www.shop.example.com/product/1", from: "input" } });
      expect(JSON.parse(vi.mocked(fetch).mock.calls[0]![1]!.body as string)).toMatchObject({ url: base.page.url, kind: "shop" });
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("배송 정보를 찾았어요\n1가지 남았어요");
      expect(screen.getAllByText("새로 찾음")).toHaveLength(1);
    });
    it("다음에 들어오면 지난 점검이 먼저 보이고, 다른 페이지도 점검할 수 있다", async () => {
      await check(base);
      cleanup();
      render(<Ready />);
      expect(screen.getByText("shop.example.com/product/1")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "다른 페이지 점검" }));
      expect(screen.getByLabelText("상품 페이지 주소")).toBeTruthy();
    });
    it("있던 정보가 사라졌으면 그것부터 알린다", async () => {
      await check(base);
      fireEvent.click(screen.getByRole("button", { name: "지금 다시 점검" }));
      await again(withStatus({ refund: "fail" }));
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("지난번에 있던\n반품 조건을 못 찾았어요");
    });
    it("달라진 게 없으면 저장과 게시를 확인하게 한다", async () => {
      await check(base);
      fireEvent.click(screen.getByRole("button", { name: "지금 다시 점검" }));
      await again(base);
      expect(screen.getByText(/점검과 같아요/)).toBeTruthy();
    });
    it("다시 점검하다 페이지를 못 읽으면 기록을 덮어쓰지 않는다", async () => {
      await check(base);
      const before = localStorage.getItem("cg:ready");
      fireEvent.click(screen.getByRole("button", { name: "지금 다시 점검" }));
      respond(200, { ...base, fetchError: "timeout" });
      fireEvent.click(screen.getByRole("button", { name: "다시 점검하기" }));
      expect((await screen.findByRole("alert")).textContent).toContain("5초");
      expect(localStorage.getItem("cg:ready")).toBe(before);
    });
    it("기록을 지울 수 있고, 망가진 기록은 무시한다", async () => {
      await check(base);
      cleanup();
      render(<Ready />);
      fireEvent.click(screen.getByRole("button", { name: "기록 지우기" }));
      expect(localStorage.getItem("cg:ready")).toBeNull();
      cleanup();
      localStorage.setItem("cg:ready", '[{"url":1},null]');
      render(<Ready />);
      expect(screen.getByLabelText("상품 페이지 주소")).toBeTruthy();
    });
    it("링크로 다른 기기에서 이어서 비교하고, 결과는 # 뒤에만 넣는다", async () => {
      const writeText = vi.fn(async (_: string) => {});
      vi.stubGlobal("navigator", { clipboard: { writeText } });
      await check(base);
      fireEvent.click(screen.getByRole("button", { name: "고칠 내용과 링크 복사" }));
      await waitFor(() => expect(writeText).toHaveBeenCalled());
      const text = writeText.mock.calls[0]![0];
      expect(text).toContain("- 배송: 배송비 ○원, 결제 후 ○일 이내 출고");
      const link = new URL(text.split("\n").at(-1)!);
      expect(link.pathname + link.search).toBe("/ready");
      cleanup();
      localStorage.clear();
      window.location.hash = link.hash;
      render(<Ready />);
      expect(screen.getByText("shop.example.com/product/1")).toBeTruthy();
      await again(withStatus({ shipping: "pass" }));
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("배송 정보를 찾았어요\n1가지 남았어요");
      window.location.hash = "";
    });
    it.each(["#u=javascript:alert(1)&k=shop&s=pfpf&t=1766600000", "#u=https://a.com/&k=shop&s=pf&t=1766600000", "#u=https://a.com/&k=x&s=pfpf&t=1", "#abc"])("이상한 링크는 무시한다 %s", (hash) => {
      window.location.hash = hash;
      render(<Ready />);
      expect(screen.getByLabelText("상품 페이지 주소")).toBeTruthy();
      window.location.hash = "";
    });
  });
});
