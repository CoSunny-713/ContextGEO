import type { Readiness, ReadinessItem } from "../api";

export const ITEM_TITLE: Record<ReadinessItem["id"], string> = {
  bots: "AI 검색 봇이 들어올 수 있음",
  body: "본문이 글자로 있음",
  price: "가격",
  shipping: "배송비와 도착일",
  refund: "반품·환불 조건",
  reviews: "후기 수",
  structured: "상품 구조화 정보 (참고)",
};

/** 못 찾은 항목에 보탤 글. 디자인을 바꾸라는 말이 아니라 글을 더하는 방식으로만 권한다 (12-09 사용자 결정). 숫자는 예시. */
export function addition(item: ReadinessItem, kind: Readiness["kind"]): { where: string; text: string } | null {
  if (item.status !== "fail" || item.reference) return null;
  switch (item.id) {
    case "bots": return { where: "robots.txt", text: "검색에 나오고 싶은 페이지라면 위 봇을 막는 줄을 빼세요. 일부러 막았다면 그대로 두세요." };
    case "body": return { where: "상세 설명 아래", text: "이미지로 된 설명은 그대로 두고, 같은 내용을 글로 한 번 더 적어요. 소재, 크기, 구성, 누구에게 맞는지면 충분해요." };
    case "price": return kind === "shop"
      ? { where: "상품 이름 근처", text: "예: 판매가 18,000원" }
      : { where: "요금 안내", text: "예: 월 9,900원부터, 14일 무료 체험" };
    case "shipping": return { where: "상세 설명 끝", text: "예: 배송비 3,000원, 결제 후 2일 안에 출고해요." };
    case "refund": return kind === "shop"
      ? { where: "상세 설명 끝", text: "예: 받은 날부터 7일 안에 반품할 수 있어요. 왕복 배송비 6,000원." }
      : { where: "요금 안내나 자주 묻는 질문", text: "예: 언제든 해지할 수 있고, 결제 후 7일 안에는 환불해 드려요." };
    case "reviews": return { where: "상품 이름 근처", text: "후기가 있다면 개수를 글자로 보여 주세요. 아직 없다면 넘어가도 돼요." };
    default: return null;
  }
}

export function explainFetchError(reason: string): string {
  if (reason === "robots") return "robots.txt가 이 페이지를 읽지 못하게 해서 멈췄어요. 막힌 곳은 돌아가서 읽지 않아요.";
  if (reason === "redirect_offsite") return "다른 사이트로 넘어가는 주소예요. 실제 상품 페이지 주소를 넣어 주세요.";
  if (reason === "timeout") return "사이트가 5초 안에 열리지 않았어요. 잠시 뒤 다시 해 보세요.";
  if (reason === "http_404") return "없는 페이지예요. 주소를 확인해 주세요.";
  if (reason === "http_403" || reason === "http_429") return "사이트가 우리 점검기를 막았어요. AI 비서도 막히는지는 이 결과로 알 수 없어요.";
  return "페이지를 열지 못했어요. 주소를 확인하고 다시 해 보세요.";
}

export const PAGE_FROM: Record<Readiness["page"]["from"], (kind: Readiness["kind"]) => string> = {
  input: () => "넣어 주신 페이지를 읽었어요.",
  found: (k) => `첫 화면에서 ${k === "shop" ? "상품" : "요금"} 페이지 하나를 찾아 읽었어요.`,
  home: (k) => `첫 화면을 읽었어요. ${k === "shop" ? "상품" : "요금"} 페이지 주소를 넣으면 더 정확해요.`,
};

const PLATFORM = { imweb: "아임웹", cafe24: "카페24", shopify: "Shopify" } as const;

export function signalNote(signal: "poppy" | "kakao", s: Readiness["signals"]): string | null {
  if (signal === "poppy") {
    return { ok: "우리 사이트: 파일이 있어요", closed: "우리 사이트: 파일은 있지만 비서의 웹 이용을 막아 뒀어요", invalid: "우리 사이트: 파일은 있지만 필수 칸이 빠졌거나 도메인이 달라요", none: "우리 사이트: 아직 없어요", unknown: null }[s.poppy];
  }
  if (s.kakaoChannel === null) return null;
  const channel = s.kakaoChannel ? "카카오톡 채널 링크가 있어요" : "읽은 페이지에서 카카오톡 채널 링크는 못 찾았어요";
  const platform = s.platform ? ` ${PLATFORM[s.platform]}으로 만든 사이트로 보여요.`.replace("카페24으로", "카페24로").replace("Shopify으로", "Shopify로") : "";
  const imweb = s.platform === "imweb" ? " 아임웹은 첫 참여사라 아임웹에 연결 일정을 물어보세요." : "";
  return `우리 사이트: ${channel}.${platform}${imweb}`;
}
