import { describe, expect, it } from "vitest";
import { checkReadability, findDetailPath, parsePoppy, siteSignals, type ReadItemId, type ShopKind } from "../src/readiness";

const filler = "<p>무선 마우스 상세 설명입니다.</p>".repeat(60);
const page = (body: string, head = "") => `<html><head>${head}</head><body>${filler}${body}</body></html>`;
const item = (html: string, id: ReadItemId, kind: ShopKind = "shop", truncated = false) =>
  checkReadability(html, { kind, truncated }).find((i) => i.id === id)!;

describe("가격", () => {
  it("원 단위 가격과 근거 글자를 함께 준다", () => {
    const r = item(page("<b>판매가 29,900원</b>"), "price");
    expect(r.status).toBe("pass");
    expect(r.evidence).toContain("29,900원");
  });
  it("근거 글자는 낱말 중간에서 시작하지 않는다", () => expect(item(page("<p>아주아주긴낱말 하나 판매가 29,900원</p>"), "price").evidence).toMatch(/^하나 판매가 29,900원/));
  it.each(["₩29,900", "3만 원", "2만 9천원", "9900원", "$19"])("%s 를 가격으로 읽는다", (p) => expect(item(page(`<b>${p}</b>`), "price").status).toBe("pass"));
  it.each(["50,000원 이상 무료배송", "배송비 3,000원", "적립금 500원", "3,000원 할인 쿠폰"])("%s 은 상품 가격이 아니다", (p) => expect(item(page(`<p>${p}</p>`), "price").status).toBe("fail"));
  it("글자에는 없고 구조화 정보에만 있으면 통과시키되 그렇게 적는다", () => {
    const ld = `<script type="application/ld+json">{"@graph":[{"@type":"Product","offers":{"@type":"Offer","price":"29900"}}]}</script>`;
    const r = item(page("", ld), "price");
    expect(r.status).toBe("pass");
    expect(r.detail).toContain("구조화 데이터");
  });
  it("스크립트 안의 숫자는 세지 않는다", () => expect(item(page("<script>var p='29,900원'</script>"), "price").status).toBe("fail"));
});

describe("한 줄로 보여 줄 값", () => {
  it.each([
    ["price", "<b>판매가 29,900원</b>", "29,900원"],
    ["shipping", "<p>배송비 3,000원, 2일 뒤 도착</p>", "배송비 3,000원"],
    ["refund", "<p>받은 날부터 7일 이내 반품 가능</p>", "7일 이내 반품"],
    ["reviews", "<p>후기( 1,284 )</p>", "1,284개"],
  ] as const)("%s", (id, html, want) => expect(item(page(html), id).value).toBe(want));
  it("못 찾으면 값이 없다", () => expect(item(page(""), "price").value).toBeUndefined());
});

describe("화면에 없는 글자", () => {
  // 실제 원두 가게 상품 페이지에서 주석 속 옛 가격 "66000 원"이 가격으로 잡혔다 (2026-12-25 확인)
  it("HTML 주석 속 글자는 세지 않는다", () => expect(item(page("<!-- <b>66000 원</b> --><p>후기</p>"), "price").status).toBe("fail"));
  it("스크립트 안의 주석 기호가 뒤 본문을 지우지 않는다", () => expect(item(page("<script>var a='<!--';</script><b>18,000원</b>"), "price").status).toBe("pass"));
  it("닫히지 않은 태그가 많아도 금방 끝난다", () => {
    const t = Date.now();
    checkReadability("<!-- <script ".repeat(50_000), { kind: "shop", truncated: false });
    checkReadability("<script ".repeat(80_000), { kind: "shop", truncated: false });
    expect(Date.now() - t).toBeLessThan(1000);
  });
});

describe("배송·반품은 낱말이 아니라 조건을 본다", () => {
  it.each(["무료배송", "배송비 3,000원", "배송비: 무료", "오늘 주문하면 내일 도착", "결제 후 2~3일 이내 출고", "당일 발송"])("배송: %s", (s) => expect(item(page(`<p>${s}</p>`), "shipping").status).toBe("pass"));
  it("배송조회 메뉴만 있으면 조건이 없다고 알린다", () => {
    const r = item(page("<a>배송조회</a>"), "shipping");
    expect(r.status).toBe("fail");
    expect(r.detail).toContain("글자는 있지만");
  });
  it.each(["배송조회 받은 날부터 7일 이내 반품할 수 있어요", "왕복 배송비 6,000원", "반품 배송비 3,000원"])("반품 조건은 배송 조건이 아니다: %s", (s) => expect(item(page(`<p>${s}</p>`), "shipping").status).toBe("fail"));
  it.each(["배송 기간: 평균 2~3일", "배송은 결제 후 영업일 기준 3일", "3영업일 이내 출고"])("배송 기간: %s", (s) => expect(item(page(`<p>${s}</p>`), "shipping").status).toBe("pass"));
  it.each(["수령 후 7일 이내 반품 가능", "단순 변심 교환은 14일 안에", "개봉한 상품은 환불 불가"])("반품: %s", (s) => expect(item(page(`<p>${s}</p>`), "refund").status).toBe("pass"));
  it("환불정책 링크만 있으면 조건이 없다", () => expect(item(page("<a>환불정책</a>"), "refund").status).toBe("fail"));
});

describe("후기 수", () => {
  it.each(["리뷰 1,284", "후기(32)", "구매평 5개", "1,284개 리뷰"])("%s", (s) => expect(item(page(`<p>${s}</p>`), "reviews").status).toBe("pass"));
  it("0건은 있음으로 세지 않는다", () => expect(item(page("<p>리뷰 (0)</p>"), "reviews").status).toBe("fail"));
  it("날짜를 후기 수로 읽지 않는다", () => expect(item(page("<p>후기 2026.01.03</p>"), "reviews").status).toBe("fail"));
});

describe("본문·구조화 정보·종류", () => {
  it("이미지뿐인 페이지는 본문 부족", () => expect(item(`<body><img src="a.jpg"></body>`, "body").status).toBe("fail"));
  it("구조화 정보는 참고 항목이다", () => {
    const r = item(page(""), "structured");
    expect(r.reference).toBe(true);
    expect(r.status).toBe("fail");
  });
  it("깨진 JSON-LD에도 멈추지 않는다", () => expect(item(page("", `<script type="application/ld+json">{oops</script>`), "structured").status).toBe("fail"));
  it("서비스에는 배송과 후기 수를 묻지 않는다", () => {
    const ids = checkReadability(page("월 9,900원"), { kind: "service", truncated: false }).map((i) => i.id);
    expect(ids).toEqual(["body", "price", "refund", "structured"]);
  });
  it("서비스의 해지 조건을 읽는다", () => expect(item(page("언제든 해지 가능"), "refund", "service").status).toBe("pass"));
  it("끝까지 못 읽은 페이지에서 못 찾은 것은 '없음'이 아니라 '모름'", () => {
    expect(item(page(""), "shipping", "shop", true).status).toBe("unknown");
    expect(item(page("무료배송"), "shipping", "shop", true).status).toBe("pass");
  });
});

describe("상세 페이지 찾기", () => {
  const a = (h: string) => `<a href="${h}">x</a>`;
  it.each([
    ["/product/detail.html?product_no=12&amp;cate_no=1", "/product/detail.html?product_no=12&cate_no=1"],
    ["https://www.shop.kr/product/soap/12/category/1/", "/product/soap/12/category/1/"],
    ["/shop_view/?idx=88", "/shop_view/?idx=88"],
    ["/goods/goods_view.php?goodsNo=1000", "/goods/goods_view.php?goodsNo=1000"],
    ["/products/soap-set", "/products/soap-set"],
    ["/product/detail/?ItemCode=100819", "/product/detail/?ItemCode=100819"],
  ])("%s", (href, want) => expect(findDetailPath(a("/product/list.html?cate_no=1") + a(href), "shop.kr", "shop")).toBe(want));
  it("다른 사이트 링크는 따라가지 않는다", () => expect(findDetailPath(a("https://evil.com/product/x/12"), "shop.kr", "shop")).toBeNull());
  it("서비스는 가격 페이지를 찾는다", () => expect(findDetailPath(a("/blog/price-war-story") + a("/pricing"), "app.kr", "service")).toBe("/pricing"));
  it("없으면 null", () => expect(findDetailPath(a("/about"), "shop.kr", "shop")).toBeNull());
});

describe("사이트 신호", () => {
  it("아임웹·카페24·Shopify", () => {
    expect(siteSignals(`<script src="https://vendor-cdn.imweb.me/js/a.js"></script>`).platform).toBe("imweb");
    expect(siteSignals(`<script>var EC_ROOT_DOMAIN='cafe24.com'</script>`).platform).toBe("cafe24");
    expect(siteSignals(`<script src="//cdn.shopify.com/s/a.js"></script>`).platform).toBe("shopify");
    expect(siteSignals(`<p>아임웹에서 만든 후기</p>`).platform).toBeNull();
  });
  it("카카오톡 채널 링크", () => {
    expect(siteSignals(`<a href="https://pf.kakao.com/_abCd/chat">상담</a>`).kakaoChannel).toBe(true);
    expect(siteSignals(`<a href="https://open.kakao.com/x">방</a>`).kakaoChannel).toBe(false);
  });
});

describe("poppy.json", () => {
  const ok = { protocol_version: "1.0", organization: { name: "비누", domain: "shop.kr" }, web: {} };
  it("필수 칸이 있으면 ok", () => expect(parsePoppy(JSON.stringify(ok), "shop.kr")).toBe("ok"));
  it("웹을 막아 두면 closed", () => expect(parsePoppy(JSON.stringify({ ...ok, web: { disabled: true } }), "shop.kr")).toBe("closed"));
  it("HTML을 돌려주면 파일이 없는 것", () => expect(parsePoppy("<!doctype html><html></html>", "shop.kr")).toBe("none"));
  it("칸이 빠지거나 도메인이 다르면 invalid", () => {
    expect(parsePoppy(JSON.stringify({ protocol_version: "1.0" }), "shop.kr")).toBe("invalid");
    expect(parsePoppy(JSON.stringify({ ...ok, web: undefined }), "shop.kr")).toBe("invalid");
    expect(parsePoppy(JSON.stringify(ok), "other.kr")).toBe("invalid");
    expect(parsePoppy("null", "shop.kr")).toBe("invalid");
  });
});
