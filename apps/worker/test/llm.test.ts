import { describe, expect, it } from "vitest";
import { extractSearch } from "../src/llm";

describe("extractSearch (진단: 검색어·검색 결과)", () => {
  it("검색어·https 결과만, 본문은 저장 안 함", () => {
    const t = extractSearch([
      { type: "server_tool_use", name: "web_search", input: { query: "AI 회의록 추천" } },
      { type: "web_search_tool_result", content: [
        { type: "web_search_result", url: "https://a.example.com/x", title: "A", encrypted_content: "zzz" } as never,
        { type: "web_search_result", url: "http://insecure.example.com/", title: "B" },
        { type: "web_search_result", url: "https://a.example.com/x", title: "A" },
      ] },
      { type: "text", text: "답" },
    ]);
    expect(t).toEqual({ searched: true, queries: ["AI 회의록 추천"], results: [{ url: "https://a.example.com/x", title: "A" }], error: null });
  });
  it("검색 오류 코드", () => {
    expect(extractSearch([{ type: "web_search_tool_result", content: { type: "web_search_tool_result_error", error_code: "max_uses_exceeded" } }]).error).toBe("max_uses_exceeded");
  });
  it("검색 안 함", () => expect(extractSearch([{ type: "text", text: "기억으로 답함" }])).toEqual({ searched: false, queries: [], results: [], error: null }));
});
