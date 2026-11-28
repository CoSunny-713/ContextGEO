import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { AnswerText, safeCitationHref } from "./AnswerText";

describe("AnswerText (P3-4 수용 테스트)", () => {
  it("HTML·마크다운·javascript: 링크는 문자 그대로 표시", () => {
    const evil = '<img src=x onerror="alert(1)"> ![x](https://evil.example/x.png) [클릭](javascript:alert(1))';
    const { container } = render(<AnswerText text={evil} citations={[]} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelectorAll("a")).toHaveLength(0);
    expect(container.textContent).toContain('<img src=x onerror="alert(1)">');
  });
  it("citation은 https만 링크", () => {
    const { container } = render(
      <AnswerText text="답" citations={[{ url: "https://news.example.com/a", title: "기사" }, { url: "javascript:alert(1)" }, { url: "http://plain.example.com" }]} />,
    );
    const a = container.querySelectorAll("a");
    expect(a).toHaveLength(1);
    expect(a[0]!.getAttribute("href")).toBe("https://news.example.com/a");
    expect(a[0]!.getAttribute("rel")).toContain("noopener");
  });
  it("AI 생성 표시", () => {
    const { container } = render(<AnswerText text="x" citations={[]} />);
    expect(container.textContent).toContain("AI 생성");
  });
  it("safeCitationHref", () => {
    expect(safeCitationHref("data:text/html,x")).toBeNull();
    expect(safeCitationHref("not a url")).toBeNull();
  });
});
