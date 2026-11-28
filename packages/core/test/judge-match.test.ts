import { describe, expect, it } from "vitest";
import { isOwnDomain, mentions } from "../src/match";
import { revalidateClaims, revalidateRecommendations } from "../src/judge";
import { observe } from "../src/observe";

const daglo = { name: "다글로", aliases: ["Daglo"], domain: "daglo.ai" };

describe("mentions", () => {
  it("한글은 조사 붙어도 매칭", () => expect(mentions("다글로는 받아쓰기 서비스입니다", daglo)).toBe(true));
  it("영문은 단어 경계", () => {
    expect(mentions("Try DAGLO today", daglo)).toBe(true);
    expect(mentions("dagloria is different", daglo)).toBe(false);
  });
  it("없으면 false", () => expect(mentions("클로바노트 추천", daglo)).toBe(false));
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
    expect(o).toEqual({ promptId: "C1", mentioned: true, recommended: true, hasCitations: true, citesOwnDomain: false });
  });
  it("판정 실패(null)면 추천 아님", () => {
    expect(observe({ promptId: "C1", text: "다글로", citationUrls: [], recommended: null }, daglo).recommended).toBe(false);
  });
});
