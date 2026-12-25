import { describe, expect, it } from "vitest";
import { findFactPages, guessKind, readFacts, type Fact } from "../src/sitefacts";

const page = (html: string, url = "https://a.kr/", truncated = false) => ({ url, html, truncated });
const by = (facts: Fact[]) => Object.fromEntries(facts.map((f) => [f.id, f.status]));
const get = (facts: Fact[], id: Fact["id"]) => facts.find((f) => f.id === id)!;

describe("readFacts", () => {
  it("서비스 사이트: 첫 화면과 요금 쪽에서 다섯 가지를 찾고 어느 쪽인지 남긴다", () => {
    const home = page(`<html><head><meta name="description" content="회의를 녹음하면 회의록으로 정리해 주는 서비스입니다."></head><body><h1>회의록</h1><p>Slack 연동으로 요약을 바로 받아 보세요.</p></body></html>`);
    const pricing = page(`<body><p>프로 월 9,900원</p><p>14일 무료 체험</p><p>언제든 해지 가능</p></body>`, "https://a.kr/pricing");
    const facts = readFacts([home, pricing]);
    expect(by(facts)).toEqual({ what: "pass", price: "pass", trial: "pass", where: "pass", cancel: "pass" });
    expect(get(facts, "what").page).toBe("https://a.kr/");
    expect(get(facts, "price")).toMatchObject({ value: "9,900원", page: "https://a.kr/pricing" });
    expect(get(facts, "trial").value).toBe("14일 무료");
    expect(get(facts, "where").evidence).toContain("Slack");
  });
  it("가게: 반품 조건과 다른 장터 링크를 같은 항목으로 읽는다", () => {
    const facts = readFacts([page(`<body><h1>손으로 만든 천연 비누를 파는 작은 가게</h1><b>18,000원</b><p>수령 후 7일 이내 반품 가능</p><p>샘플 신청</p><a href="https://smartstore.naver.com/soap">네이버에서 보기</a></body>`)]);
    expect(by(facts)).toEqual({ what: "pass", price: "pass", trial: "pass", where: "pass", cancel: "pass" });
    expect(get(facts, "where").value).toBe("네이버 스토어");
  });
  it("낱말만 있고 조건이 없으면 찾은 것으로 세지 않는다", () => {
    const facts = readFacts([page(`<body><p>다양한 연동을 지원합니다. 환불 정책 보기. 무료 배송. 무료 상담.</p></body>`)]);
    expect(by(facts)).toEqual({ what: "fail", price: "fail", trial: "fail", where: "fail", cancel: "fail" });
  });
  it("주석과 스크립트 속 글자는 읽지 않는다", () => {
    const facts = readFacts([page(`<body><!-- 월 9,900원 14일 무료 체험 --><script>var a="언제든 해지 가능";</script><p>안녕하세요</p></body>`)]);
    expect(by(facts)).toMatchObject({ price: "fail", trial: "fail", cancel: "fail" });
  });
  it("본문에 가격이 없어도 구조화 데이터에 있으면 읽는다", () => {
    const facts = readFacts([page(`<script type="application/ld+json">{"@type":"Product","offers":{"@type":"Offer","price":"12000"}}</script><p>비누</p>`)]);
    expect(get(facts, "price")).toMatchObject({ status: "pass", value: "12000" });
  });
  it("끝까지 못 읽은 쪽이 있거나 읽은 쪽이 없으면 '없음'이 아니라 모름", () => {
    expect(by(readFacts([page("<p>안녕</p>", "https://a.kr/", true)])).price).toBe("unknown");
    expect(by(readFacts([])).what).toBe("unknown");
  });
  it("영어로 쓴 조건도 읽는다", () => {
    const facts = readFacts([page(`<body><p>Start for free. $12 per seat. Integrates with Slack and Notion. Cancel anytime 언제든 취소 가능</p></body>`)]);
    expect(by(facts)).toMatchObject({ price: "pass", trial: "pass", where: "pass" });
  });
});

describe("findFactPages", () => {
  it("쓰임새마다 한 쪽씩, 같은 사이트 링크만 고른다", () => {
    const html = `<a href="/pricing">요금</a><a href="https://evil.com/pricing">요금제</a><a href="/terms">이용약관</a><a href="/faq">자주 묻는 질문</a><a href="/policy/refund">환불 정책</a><a href="/integrations">연동</a><a href="/product/soap/12/">비누</a><a href="/">홈</a>`;
    expect(findFactPages(html, "a.kr")).toEqual([
      { purpose: "product", path: "/product/soap/12/" },
      { purpose: "price", path: "/pricing" },
      { purpose: "policy", path: "/policy/refund" },
      { purpose: "connect", path: "/integrations" },
    ]);
  });
  it("주소로는 알 수 없어도 링크 글자로 찾는다", () => {
    expect(findFactPages(`<a href="/p/3"><span>요금제</span></a><a href="/board/7">자주 묻는 질문</a>`, "a.kr")).toEqual([
      { purpose: "price", path: "/p/3" },
      { purpose: "policy", path: "/board/7" },
    ]);
  });
  it("주석 속 링크는 고르지 않는다", () => {
    expect(findFactPages(`<!-- <a href="/pricing">요금</a> -->`, "a.kr")).toEqual([]);
  });
});

describe("guessKind", () => {
  it("상품 쪽 링크나 쇼핑몰 표식이 있으면 가게, 아니면 서비스", () => {
    expect(guessKind("<p>x</p>", "/", [{ purpose: "product", path: "/product/a/1/" }])).toBe("shop");
    expect(guessKind(`<script src="https://cdn.shopify.com/s/a.js"></script>`, "/", [])).toBe("shop");
    expect(guessKind("<p>x</p>", "/product/detail.html?product_no=3", [])).toBe("shop");
    expect(guessKind("<p>x</p>", "/", [{ purpose: "price", path: "/pricing" }])).toBe("service");
  });
});
