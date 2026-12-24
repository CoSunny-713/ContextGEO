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

/** 결과 맨 위에 한 줄씩 보여 줄 정보 */
export const FACT_LABEL: Partial<Record<ReadinessItem["id"], string>> = { price: "가격", shipping: "배송", refund: "반품", reviews: "후기" };

export interface Fix { id: ReadinessItem["id"]; title: string; /** 그대로 붙여 넣을 문장. 숫자는 가게가 채운다 (지어낸 조건을 올리지 않게) */ copy?: string; how: string }

/** 고칠 것, 권하는 순서대로. 디자인을 바꾸라고 하지 않고 글을 더하는 방식으로만 (12-09 사용자 결정). 순서는 [가정]: 자체 시험 결과가 나오면 바꾼다. */
export function fixes(r: Readiness): Fix[] {
  const shop = r.kind === "shop";
  const all: Partial<Record<ReadinessItem["id"], Omit<Fix, "id">>> = {
    bots: { title: "robots.txt에서 막는 줄 빼기", how: "일부러 막은 게 아니라면 아래 근거에 적힌 봇의 Disallow 줄을 지워요." },
    body: { title: "이미지 설명을 글로 한 번 더 적기", how: "이미지는 그대로 두고 그 아래에 소재, 크기, 구성을 글로 적어요." },
    price: shop
      ? { title: "가격 한 줄 보태기", copy: "판매가 ○○,○○○원", how: "○만 채워서 상품 이름 근처에 붙여요." }
      : { title: "요금 한 줄 보태기", copy: "월 ○,○○○원부터 쓸 수 있어요.", how: "○만 채워서 요금 안내에 붙여요." },
    shipping: { title: "배송 한 줄 보태기", copy: "배송비 ○,○○○원, 결제 후 ○일 안에 출고해요.", how: "○만 채워서 상세 설명 끝에 붙여요." },
    refund: shop
      ? { title: "반품 한 줄 보태기", copy: "받은 날부터 ○일 안에 반품할 수 있어요. 왕복 배송비 ○,○○○원.", how: "○만 채워서 상세 설명 끝에 붙여요." }
      : { title: "해지 한 줄 보태기", copy: "언제든 해지할 수 있고, 결제 후 ○일 안에는 환불해 드려요.", how: "실제 조건에 맞게 고쳐서 요금 안내에 붙여요." },
    reviews: { title: "후기 수를 글자로 보여 주기", how: "후기가 있다면 상품 이름 근처에 개수를 적어요. 아직 없다면 넘어가도 돼요." },
  };
  return r.items.flatMap((i) => (i.status === "fail" && !i.reference && all[i.id] ? [{ id: i.id, ...all[i.id]! }] : []));
}

/** 한 문장 결론 */
export function headline(r: Readiness): string {
  const st = (id: ReadinessItem["id"]) => r.items.find((i) => i.id === id)?.status;
  if (st("bots") === "fail") return "AI 검색 봇이\n들어오지 못해요";
  const facts = r.items.filter((i) => FACT_LABEL[i.id]);
  const missing = facts.filter((i) => i.status === "fail").length;
  if (missing > 0) return `AI에게 ${missing}가지가\n안 보여요`;
  if (st("body") === "fail") return "글로 된 설명이\n거의 없어요";
  if (facts.some((i) => i.status === "unknown")) return "앞부분만\n읽을 수 있었어요";
  return "필요한 정보가\n다 읽혀요";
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
