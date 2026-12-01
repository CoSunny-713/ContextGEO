import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { InlineVerify } from "./InlineVerify";

function mockFetch(handler: (path: string, body: unknown) => { status: number; json: unknown }) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    calls.push(path);
    const r = handler(path, init?.body ? JSON.parse(String(init.body)) : undefined);
    return new Response(JSON.stringify(r.json), { status: r.status });
  }));
  return calls;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("결과 화면 안 소유 확인", () => {
  it("메일 발송이 준비 안 됐으면 사이트 태그 방법으로 바로 바뀐다", async () => {
    mockFetch(() => ({ status: 503, json: { error: "mail_not_configured" } }));
    render(<InlineVerify domain="x.example.com" onVerified={() => {}} />);
    fireEvent.change(screen.getByLabelText("서비스 이름"), { target: { value: "엑스" } });
    fireEvent.change(screen.getByLabelText("회사 메일"), { target: { value: "me@x.example.com" } });
    // 필수 동의(첫 번째)만 체크. 결과 메일 받기(두 번째, 선택)는 미리 체크하지 않음
    const boxes = screen.getAllByRole("checkbox") as HTMLInputElement[];
    expect(boxes[1]!.checked).toBe(false);
    fireEvent.click(boxes[0]!);
    fireEvent.click(screen.getByRole("button", { name: "확인 링크 받기" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "태그 받기" })).toBeTruthy());
    expect(screen.queryByLabelText("회사 메일")).toBeNull();
  });

  it("태그 확인이 끝나면 관리 권한을 저장하고 이름 진단 대기로 넘긴다", async () => {
    mockFetch((path) => path.endsWith("/check")
      ? { status: 200, json: { manageToken: "mt", method: "meta", domain: "x.example.com" } }
      : { status: 201, json: { token: "cgv-aaaaaaaaaaaaaaaaaaaaaaaa", meta: '<meta name="v" content="cgv-a">', file: { url: "https://x.example.com/f", content: "cgv-a" } } });
    const onVerified = vi.fn();
    render(<InlineVerify domain="x.example.com" onVerified={onVerified} />);
    fireEvent.change(screen.getByLabelText("서비스 이름"), { target: { value: "엑스" } });
    fireEvent.click(screen.getByLabelText("사이트에 태그 한 줄 넣기"));
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "태그 받기" }));
    await waitFor(() => expect(screen.getByText('<meta name="v" content="cgv-a">')).toBeTruthy());
    // 화면을 떠났다 와도 같은 코드로 확인할 수 있게 저장
    expect(localStorage.getItem("cg:challenge:x.example.com")).toContain("cgv-");
    fireEvent.click(screen.getByRole("button", { name: "넣었어요, 확인하기" }));
    await waitFor(() => expect(onVerified).toHaveBeenCalled());
    expect(localStorage.getItem("cg:manage:x.example.com")).toBe("mt");
    expect(localStorage.getItem("cg:challenge:x.example.com")).toBeNull();
  });

  it("업종은 지금 보이는 업종이 기본이고, 확인하는 사람이 바꾼 값으로 보낸다", async () => {
    const bodies: Array<{ path: string; body: unknown }> = [];
    mockFetch((path, body) => {
      bodies.push({ path, body });
      if (path.endsWith("/api/categories")) return { status: 200, json: { categories: [{ slug: "ai-meeting-notes", name: "AI 회의록" }, { slug: "crm", name: "CRM" }] } };
      return { status: 201, json: { token: "cgv-aaaaaaaaaaaaaaaaaaaaaaaa", meta: "<meta>", file: { url: "https://x.example.com/f", content: "cgv-a" } } };
    });
    render(<InlineVerify domain="x.example.com" category="ai-meeting-notes" onVerified={() => {}} />);
    const select = (await screen.findByLabelText("업종")) as HTMLSelectElement;
    expect(select.value).toBe("ai-meeting-notes");
    fireEvent.change(select, { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("서비스 이름"), { target: { value: "엑스" } });
    fireEvent.click(screen.getByLabelText("사이트에 태그 한 줄 넣기"));
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "태그 받기" }));
    await waitFor(() => expect(bodies.some((b) => b.path.endsWith("/site-verification"))).toBe(true));
    const sent = bodies.find((b) => b.path.endsWith("/site-verification"))!.body as { categorySlug?: string };
    expect(sent.categorySlug).toBeUndefined();
  });
});
