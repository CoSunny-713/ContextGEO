import { describe, expect, it } from "vitest";
import { brandRates, checkPage, classifySource, collectSources, detectCompetitors, nameIdentity, normalizeUrl, sourceGap, type PageCheck } from "../src/gap";
import type { CompanyIdentity } from "../src/match";
import type { StoredResponse } from "../src/observe";

const us: CompanyIdentity = { name: "doppia", aliases: [], domain: "doppia.ai" };
const photoroom = nameIdentity("Photoroom");
const flair = nameIdentity("Flair");

function resp(promptId: string, text: string, results: string[], cites: string[] = [], recommended: string[] | null = null, extra: Partial<StoredResponse> = {}): StoredResponse {
  return { promptId, text, citationUrls: cites, recommended, search: { searched: true, queries: ["q"], results: results.map((url) => ({ url, title: `T ${url}` })), error: null }, ...extra };
}

describe("normalizeUrl", () => {
  it("추적 파라미터·조각·끝 슬래시·www를 걷어내 같은 페이지를 하나로 본다", () => {
    expect(normalizeUrl("https://www.Example.com/best-tools/?utm_source=x&id=3#top")).toBe("https://example.com/best-tools?id=3");
    expect(normalizeUrl("https://example.com/")).toBe("https://example.com");
  });
  it("https가 아니면 버린다", () => {
    expect(normalizeUrl("http://example.com/a")).toBeNull();
    expect(normalizeUrl("javascript:alert(1)")).toBeNull();
  });
});

describe("collectSources", () => {
  const rows = [
    resp("P1", "a", ["https://list.com/best?utm_source=a", "https://doppia.ai/ko", "https://once.com/x"], ["https://list.com/best"]),
    resp("P2", "b", ["https://list.com/best", "https://other.com/y"]),
    resp("P2", "c", ["https://other.com/y"]),
    resp("P3", "d", ["https://list.com/best"], [], null, { truncated: true }),
  ];
  const r = collectSources(rows, us);
  it("답변당 한 번만 세고, 잘린 답변은 빼고, 2번 이상 잡힌 것만", () => {
    expect(r.answers).toBe(3);
    expect(r.sources.map((s) => s.url)).toEqual(["https://list.com/best", "https://other.com/y"]);
    const list = r.sources[0]!;
    expect(list).toMatchObject({ retrieved: 2, cited: 1, prompts: 2, host: "list.com" });
  });
  it("우리 도메인은 갭 후보가 아니라 따로 센다", () => {
    expect(r.own.map((s) => s.url)).toEqual(["https://doppia.ai/ko"]);
    expect(r.sources.some((s) => s.host === "doppia.ai")).toBe(false);
  });
});

describe("classifySource", () => {
  it("경쟁사 자기 사이트 (영문 이름이 호스트 첫 칸)", () => {
    expect(classifySource("https://www.photoroom.com/ko/blog/ai-tools", null, [photoroom, flair])).toEqual({ kind: "competitor", owner: "Photoroom" });
  });
  it("4자 미만 이름은 호스트로 추정하지 않는다", () => {
    expect(classifySource("https://abc.io/x", null, [nameIdentity("abc")]).kind).toBe("article");
  });
  it("디렉터리·커뮤니티·블로그·비교 글", () => {
    expect(classifySource("https://www.producthunt.com/products/x", null, []).kind).toBe("directory");
    expect(classifySource("https://www.reddit.com/r/ecommerce/abc", null, []).kind).toBe("community");
    expect(classifySource("https://someone.tistory.com/12", null, []).kind).toBe("blog");
    expect(classifySource("https://autogpt.net/best-ai-product-photo-tools", null, []).kind).toBe("comparison");
    expect(classifySource("https://imweb.me/blog?id=1", "상품 사진 AI 추천 9가지", []).kind).toBe("comparison");
    expect(classifySource("https://news.example.com/article/1", "출시 소식", []).kind).toBe("article");
  });
});

describe("sourceGap", () => {
  const sources = [
    { url: "https://list.com/best", title: "Best tools", host: "list.com", retrieved: 2, cited: 1, prompts: 2 },
    { url: "https://photoroom.com/blog", title: null, host: "photoroom.com", retrieved: 5, cited: 0, prompts: 3 },
    { url: "https://in.com/x", title: null, host: "in.com", retrieved: 3, cited: 0, prompts: 1 },
    { url: "https://none.com/x", title: null, host: "none.com", retrieved: 4, cited: 0, prompts: 1 },
    { url: "https://blocked.com/x", title: null, host: "blocked.com", retrieved: 9, cited: 0, prompts: 1 },
  ];
  const checks = new Map<string, PageCheck>([
    ["https://list.com/best", checkPage("Photoroom, Flair, Pebblely 비교", us, [photoroom, flair])],
    ["https://photoroom.com/blog", checkPage("Photoroom is the best", us, [photoroom, flair])],
    ["https://in.com/x", checkPage("Flair와 doppia를 비교", us, [photoroom, flair])],
    ["https://none.com/x", checkPage("상품 사진 찍는 법", us, [photoroom, flair])],
    ["https://blocked.com/x", { ok: false, reason: "http_403", us: false, brands: [] }],
  ]);
  const g = sourceGap(sources, checks, [photoroom, flair]);
  it("경쟁사만 있으면 gap, 우리가 있으면 in, 아무도 없으면 none, 못 읽으면 unread", () => {
    const by = Object.fromEntries(g.map((e) => [e.host, e.status]));
    expect(by).toEqual({ "list.com": "gap", "photoroom.com": "gap", "in.com": "in", "none.com": "none", "blocked.com": "unread" });
  });
  it("gap이 먼저, 그 안에서 많이 잡힌 순. 못 읽은 이유를 남긴다", () => {
    expect(g.map((e) => e.host)).toEqual(["photoroom.com", "list.com", "in.com", "blocked.com", "none.com"]);
    expect(g.find((e) => e.host === "blocked.com")!.reason).toBe("http_403");
    expect(g[0]!.howTo).toContain("우리 사이트");
  });
  it("검사 결과가 없는 페이지는 추정하지 않고 unread", () => {
    expect(sourceGap([sources[0]!], new Map(), [])[0]!.status).toBe("unread");
  });
});

describe("detectCompetitors / brandRates", () => {
  const rows = [
    resp("P1", "Photoroom과 Flair를 추천해요", [], [], ["Photoroom", "Flair"]),
    resp("P1", "Photoroom이 좋아요. doppia도 있어요", [], [], ["Photoroom", "doppia"]),
    resp("P2", "Pebblely 하나만", [], [], ["Pebblely"]),
    resp("P2", "판정 실패", [], [], null),
  ];
  it("추천 목록에 2번 이상 나온 이름만, 우리는 빼고", () => {
    expect(detectCompetitors(rows, us)).toEqual(["Photoroom"]);
    expect(detectCompetitors(rows, us, 1)).toEqual(["Photoroom", "Flair", "Pebblely"]);
  });
  it("우리와 경쟁사를 같은 답변으로 세고, 점유율 합은 1", () => {
    const r = brandRates(rows, us, [photoroom, flair]);
    expect(r.map((b) => [b.name, b.mentioned.k, b.mentioned.n])).toEqual([["Photoroom", 2, 4], ["doppia", 1, 4], ["Flair", 1, 4]]);
    expect(r.find((b) => b.ours)!.recommended).toEqual({ k: 1, n: 3 });
    expect(r.reduce((s, b) => s + b.share, 0)).toBeCloseTo(1, 10);
    // 범위는 질문 단위 상관을 반영한다 (점 추정만 내지 않는다)
    expect(r[0]!.mentioned.interval.low).toBeLessThan(0.5);
    expect(r[0]!.mentioned.interval.high).toBeGreaterThan(0.5);
  });
  it("언급이 하나도 없으면 점유율 0 (0으로 나누지 않음)", () => {
    expect(brandRates([resp("P1", "없음", [])], us, [photoroom]).every((b) => b.share === 0)).toBe(true);
  });
});
