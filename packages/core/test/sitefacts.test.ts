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

// 2026-12-25 실제 사이트 17곳에 돌렸을 때 틀리게 읽은 글자들 (tools/sitecheck). 같은 실수를 다시 하지 않게 붙잡아 둔다.
describe("실제 사이트에서 틀리게 읽었던 것", () => {
  const p = (html: string, purpose?: any, url = "https://a.kr/") => ({ url, html, truncated: false, purpose });
  const price = (...pages: any[]) => readFacts(pages).find((f) => f.id === "price")!;

  it("매출·손실 사례의 금액은 가격이 아니다 ($370K)", () => {
    expect(price(p("<p>That delay caused about $370K in lost revenue.</p>")).status).toBe("fail");
  });
  it("누적 금액은 가격이 아니다", () => {
    expect(price(p("<p>100% 돌려드립니다 4,272,355,220 원 총 누적 참여 금액</p>")).status).toBe("fail");
    expect(price(p("<p>누적 거래액 1,200,000,000원</p>")).status).toBe("fail");
  });
  it("배송비는 금액이 앞에 와도 가격이 아니다", () => {
    expect(price(p("<p>4만원 이하로 주문하시면 3,000원의 배송비가 부과됩니다.</p>")).status).toBe("fail");
  });
  it("요금 쪽을 읽었으면 첫 화면의 화면 예시 금액보다 요금 쪽 가격을 쓴다", () => {
    const f = price(p("<p>Potential 8 $44,000 Linear $10,000</p>", "home"), p("<p>Pro $20 per seat</p>", "price", "https://a.kr/pricing"));
    expect(f).toMatchObject({ status: "pass", value: "$20", page: "https://a.kr/pricing" });
  });
  it("구조화 데이터의 0이나 단위 없는 작은 숫자는 가격으로 쓰지 않고, 본문 가격이 어느 쪽에든 있으면 그것을 쓴다", () => {
    const zero = `<script type="application/ld+json">{"@type":"Offer","price":"0"}</script>`;
    const five = `<script type="application/ld+json">{"@type":"Offer","price":"5"}</script>`;
    expect(price(p(zero)).status).toBe("fail");
    expect(price(p(five)).status).toBe("fail");
    expect(price(p(`<script type="application/ld+json">{"@type":"Offer","price":"5","priceCurrency":"USD"}</script>`)).value).toBe("5 USD");
    expect(price(p(zero, "home"), p("<p>월 9,900원</p>", "price", "https://a.kr/pricing")).value).toBe("9,900원");
  });
  it("약관의 '취소 가능한 권리'는 해지 조건이 아니다", () => {
    const f = readFacts([p("<p>회사는 이용할 수 있는 비독점적이며 취소 가능한 양도할 수 없는 권리를 부여합니다.</p>")]).find((x) => x.id === "cancel")!;
    expect(f.status).toBe("fail");
  });
  it("찾은 글자에 HTML 문자 표기를 그대로 남기지 않는다", () => {
    const f = readFacts([p("<p>무료로 사용해보러 가기 &gt; 필요한</p>")]).find((x) => x.id === "trial")!;
    expect(f.evidence).not.toContain("&gt;");
  });
  it("브랜드 가이드라인, 개인정보 처리방침은 환불·해지 안내 쪽으로 고르지 않는다", () => {
    expect(findFactPages(`<a href="/brand-guideline">Brand</a><a href="/guideline/">Guideline</a><a href="/privacy-policy">개인정보 처리방침</a>`, "a.kr")).toEqual([]);
    expect(findFactPages(`<a href="/brand-guideline">Brand</a><a href="/guide">이용 안내</a>`, "a.kr")).toEqual([{ purpose: "policy", path: "/guide" }]);
  });
  it("플랫폼 표식이 없는 가게도 장바구니가 있으면 가게로 짐작한다", () => {
    expect(guessKind(`<a href="/cart">장바구니</a><p>18,000원</p>`, "/", [])).toBe("shop");
  });
});

it("가격 바로 뒤에 배송비 안내가 이어져도 앞의 가격은 읽는다", () => {
  const f = readFacts([{ url: "https://a.kr/", html: "<b>18,000원</b><p>배송비 3,000원</p>", truncated: false }]).find((x) => x.id === "price")!;
  expect(f).toMatchObject({ status: "pass", value: "18,000원" });
});

it("소개 글에 '장바구니'가 나올 뿐인 서비스는 가게로 짐작하지 않는다 (2차 시험: 쇼핑몰용 상담 서비스)", () => {
  expect(guessKind(`<p>카페24는 연동만 하면 주문·배송·장바구니 문의를 처리합니다</p><a href="/pricing">요금</a>`, "/", [{ purpose: "price", path: "/pricing" }])).toBe("service");
  expect(guessKind(`<a href="/order/basket.html">Cart (0)</a>`, "/", [])).toBe("shop");
});
