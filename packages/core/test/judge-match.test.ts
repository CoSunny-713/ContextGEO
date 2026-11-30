import { describe, expect, it } from "vitest";
import { isOwnDomain, mentions } from "../src/match";
import { revalidateClaims, revalidateRecommendations } from "../src/judge";
import { observe } from "../src/observe";
import { isGenericTerm } from "../src/match";

const daglo = { name: "다글로", aliases: ["Daglo"], domain: "daglo.ai" };

describe("mentions", () => {
  it("한글은 조사 붙어도 매칭", () => expect(mentions("다글로는 받아쓰기 서비스입니다", daglo)).toBe(true));
  it("영문은 단어 경계", () => {
    expect(mentions("Try DAGLO today", daglo)).toBe(true);
    expect(mentions("dagloria is different", daglo)).toBe(false);
  });
  it("없으면 false", () => expect(mentions("클로바노트 추천", daglo)).toBe(false));
});

describe("mentions — 한글 경계 (레드팀 2-3)", () => {
  const noi = { name: "노이", aliases: [], domain: "noi.example.com" };
  const clova = { name: "클로바노트", aliases: [], domain: "clovanote.example.com" };
  it("뒤에 다른 한글이 이어지면 다른 단어 (노이즈)", () => {
    expect(mentions("노이즈 제거가 잘 되는 앱", noi)).toBe(false);
    expect(mentions("배경 노이즈를 줄여줍니다", noi)).toBe(false);
  });
  it("앞에 한글이 붙으면 다른 단어", () => expect(mentions("어노이 효과", noi)).toBe(false));
  it("조사·문장부호·끝은 같은 이름", () => {
    expect(mentions("노이는 회의록 앱입니다", noi)).toBe(true);
    expect(mentions("추천: 노이, 다글로", noi)).toBe(true);
    expect(mentions("1. 노이", noi)).toBe(true);
    expect(mentions("노이에서 제공하는", noi)).toBe(true);
  });
  it("띄어쓰기 차이는 같은 이름", () => {
    expect(mentions("클로바 노트를 써 보세요", clova)).toBe(true);
    expect(mentions("클로바노트는 무료", clova)).toBe(true);
  });
  it("이름 뒤에 다른 단어가 붙어 한 단어가 되면 아님", () => expect(mentions("클로바노트북", clova)).toBe(false));
});

describe("isGenericTerm (레드팀 2-4)", () => {
  const ctx = { categoryName: "AI 회의록", prompts: ["무료로 쓸 수 있는 AI 회의록 앱 추천해줘."], answers: [] as string[] };
  it("카테고리 이름·질문 문구에 있는 말은 별칭 불가", () => {
    expect(isGenericTerm("회의록", ctx)).toBe(true);
    expect(isGenericTerm("AI 회의록", ctx)).toBe(true);
    expect(isGenericTerm("무료", ctx)).toBe(true);
  });
  it("답변 절반 이상에 나오는 말은 별칭 불가, 회사 이름은 빈도 검사 안 함", () => {
    const answers = ["요약 기능이 좋습니다", "요약이 빠릅니다", "녹음 후 요약", "다글로 추천"];
    expect(isGenericTerm("요약", { ...ctx, answers })).toBe(true);
    expect(isGenericTerm("요약", { ...ctx, answers }, false)).toBe(false);
    expect(isGenericTerm("다글로", { ...ctx, answers })).toBe(false);
  });
});

describe("isOwnDomain", () => {
  it("하위 도메인 포함, 비슷한 도메인 제외", () => {
    expect(isOwnDomain("https://www.daglo.ai/pricing", "daglo.ai")).toBe(true);
    expect(isOwnDomain("https://blog.daglo.ai/x", "daglo.ai")).toBe(true);
    expect(isOwnDomain("https://notdaglo.ai/", "daglo.ai")).toBe(false);
    expect(isOwnDomain("javascript:alert(1)", "daglo.ai")).toBe(false);
  });
});

describe("판정 재검증", () => {
  const raw = "추천: 1. 클로바노트 2. 다글로 3. 티로";
  it("원문에 없는 브랜드는 버림", () => {
    expect(revalidateRecommendations(raw, { recommended: ["클로바노트", "다글로", "가짜회사"] })).toEqual(["클로바노트", "다글로"]);
  });
  it("스키마 위반이면 빈 목록", () => {
    expect(revalidateRecommendations(raw, { recommended: "다글로" })).toEqual([]);
    expect(revalidateRecommendations(raw, null)).toEqual([]);
  });
  it("주장 quote가 원문에 없으면 버림", () => {
    const text = "다글로는 월 9,900원부터 시작합니다.";
    const out = revalidateClaims(text, {
      claims: [
        { field: "price", quote: "월 9,900원부터", verdict: "correct" },
        { field: "price", quote: "무료입니다", verdict: "wrong" },
      ],
    });
    expect(out).toHaveLength(1);
  });
});

describe("observe", () => {
  it("응답 → 회사 관측값 (https 인용만)", () => {
    const o = observe(
      { promptId: "C1", text: "다글로를 추천합니다", citationUrls: ["http://daglo.ai/", "https://news.example.com/a"], recommended: ["다글로"] },
      daglo,
    );
    expect(o).toEqual({ promptId: "C1", mentioned: true, recommended: true, hasCitations: true, citesOwnDomain: false, usable: true });
  });
  it("판정 실패(null)면 추천 아님", () => {
    expect(observe({ promptId: "C1", text: "다글로", citationUrls: [], recommended: null }, daglo).recommended).toBe(false);
  });
});
