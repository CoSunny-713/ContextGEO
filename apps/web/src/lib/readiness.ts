import type { Readiness, ReadinessItem } from "../api";

type Id = ReadinessItem["id"];
type Kind = Readiness["kind"];

export const ITEM_TITLE: Record<Id, string> = {
  bots: "AI 검색 봇 접근",
  body: "글자로 된 설명",
  price: "가격",
  shipping: "배송비, 출고일",
  refund: "반품, 환불",
  reviews: "후기 수",
  structured: "상품 구조화 데이터 (참고)",
};

/** 결과 표에 나오는 항목 이름. 여기 없는 항목은 표에 넣지 않는다 */
export const factLabel = (id: Id, kind: Kind): string | undefined =>
  ({ price: "가격", shipping: "배송", refund: kind === "shop" ? "반품" : "해지", reviews: "후기 수" } as Partial<Record<Id, string>>)[id];
/** 제목에 이어 부를 때의 이름 */
const factName = (id: Id, kind: Kind) =>
  ({ price: "가격", shipping: "배송 정보", refund: kind === "shop" ? "반품 조건" : "해지 조건", reviews: "후기 수" } as Record<string, string>)[id]!;

export function factValue(i: ReadinessItem, kind: Kind): string {
  if (i.status === "fail") return "못 찾음";
  if (i.status === "unknown") return "확인 불가";
  // "반품 · 7일 이내 반품"처럼 이름이 겹치지 않게
  const v = kind === "shop" && i.id === "refund" ? i.value?.replace(/\s*반품$/, "") : i.value;
  return v || i.value || "찾음";
}

const endsWithConsonant = (w: string) => (w.charCodeAt(w.length - 1) - 0xac00) % 28 !== 0;
/** "배송 정보와 후기 수를" */
function listed(names: string[]): string {
  const joined = names.length === 2 ? `${names[0]}${endsWithConsonant(names[0]!) ? "과" : "와"} ${names[1]}` : names.join(", ");
  return `${joined}${endsWithConsonant(joined) ? "을" : "를"}`;
}

export interface Todo { title: string; /** 붙여 넣을 문구. 숫자는 가게가 채운다 (지어낸 조건을 올리지 않게) */ lines: string[]; notes: string[] }

/**
 * 못 찾은 항목을 한 번에 적게 한다. 표와 같은 순서로 모두 싣고 하나를 앞세우지 않는다:
 * 어떤 항목이 AI의 선택에 더 중요한지 시험한 적이 없다 (12-25 사용자 지적). 봇 차단만 따로 낸다. 막혀 있으면 글을 고쳐도 읽지 못한다.
 */
export function todo(r: Readiness): Todo | null {
  const failed = new Set(r.items.filter((i) => i.status === "fail" && !i.reference).map((i) => i.id));
  if (failed.has("bots")) return { title: "robots.txt 설정을 확인해 주세요", lines: [], notes: ["막힌 봇 이름은 아래 ‘페이지에서 찾은 내용’에 있어요. 일부러 막은 게 아니라면 그 봇의 Disallow 줄을 지우면 돼요."] };
  const shop = r.kind === "shop";
  const copy: [Id, string][] = [
    ["price", shop ? "판매가 ○원" : "월 ○원"],
    ["shipping", "배송비 ○원, 결제 후 ○일 이내 출고"],
    ["refund", shop ? "받은 날부터 ○일 이내 반품 가능, 반품비 ○원" : "결제 후 ○일 이내 환불 가능, 해지 신청은 ○에서"],
  ];
  const lines = copy.filter(([id]) => failed.has(id)).map(([, line]) => line);
  const notes: string[] = [];
  if (lines.length > 0) notes.push("○를 실제 조건으로 바꿔 주세요.");
  if (failed.has("reviews")) notes.push("후기 수는 쇼핑몰의 후기 표시 설정을 확인해 주세요.");
  if (failed.has("body")) notes.push(shop ? "이미지에 있는 소재, 크기, 구성도 글자로 적어 주세요." : "이미지에 있는 요금제 설명도 글자로 적어 주세요.");
  if (notes.length === 0) return null;
  const title = lines.length > 0 || failed.has("body") ? `${shop ? "상세페이지" : "요금 페이지"}에 글자로 적어 주세요` : "후기 수가 보이는지 확인해 주세요";
  return { title, lines, notes };
}

/** 결과 제목: 못 찾은 항목을 이름으로 말한다 */
export function headline(r: Readiness): string {
  const st = (id: Id) => r.items.find((i) => i.id === id)?.status;
  if (st("bots") === "fail") return "robots.txt가\nAI 검색 봇을 막고 있어요";
  const facts = r.items.filter((i) => factLabel(i.id, r.kind));
  const missing = facts.filter((i) => i.status === "fail");
  // 네 가지를 다 부르면 제목이 세 줄이 된다. 이름은 바로 아래 표에 있다
  const names = (items: ReadinessItem[]) => (items.length > 3 ? "상품 정보를" : listed(items.map((i) => factName(i.id, r.kind))));
  if (missing.length > 0) return `${names(missing)}\n못 찾았어요`;
  if (st("body") === "fail") return "글자로 된 설명이\n거의 없어요";
  if (facts.some((i) => i.status === "unknown")) return "페이지가 길어서\n앞부분만 확인했어요";
  return `${names(facts)}\n모두 찾았어요`;
}

export function explainFetchError(reason: string): string {
  if (reason === "robots") return "robots.txt에서 이 페이지 접근을 막고 있어 확인하지 않았어요.";
  if (reason === "redirect_offsite") return "다른 사이트로 이동하는 주소예요. 상품 페이지 주소를 직접 넣어 주세요.";
  if (reason === "timeout") return "사이트가 5초 안에 열리지 않았어요. 잠시 후 다시 시도해 주세요.";
  if (reason === "http_404") return "없는 페이지예요. 주소를 확인해 주세요.";
  if (reason === "http_403" || reason === "http_429") return "사이트에서 접근을 차단했어요. AI 비서도 차단되는지는 확인할 수 없어요.";
  return "페이지를 열지 못했어요. 주소를 확인하고 다시 시도해 주세요.";
}

export const PAGE_FROM: Record<Readiness["page"]["from"], (kind: Readiness["kind"]) => string> = {
  input: () => "입력한 페이지를 확인했어요.",
  found: (k) => `첫 화면에서 ${k === "shop" ? "상품" : "요금"} 페이지 하나를 골라 확인했어요.`,
  home: (k) => `첫 화면만 확인했어요. ${k === "shop" ? "상품" : "요금"} 페이지 주소를 넣으면 그 페이지를 확인할 수 있어요.`,
};

const PLATFORM = { imweb: "아임웹", cafe24: "카페24", shopify: "Shopify" } as const;

export function signalNote(signal: "poppy" | "kakao", s: Readiness["signals"]): string | null {
  if (signal === "poppy") {
    return { ok: "우리 사이트: 파일이 있어요", closed: "우리 사이트: 파일은 있지만 AI 비서의 웹 이용을 막는 설정이에요", invalid: "우리 사이트: 파일은 있지만 필수 항목이 빠졌거나 도메인이 달라요", none: "우리 사이트: 파일이 없어요", unknown: null }[s.poppy];
  }
  if (s.kakaoChannel === null) return null;
  const channel = s.kakaoChannel ? "카카오톡 채널 링크가 있어요" : "카카오톡 채널 링크를 못 찾았어요";
  const platform = s.platform ? ` ${PLATFORM[s.platform]}으로 만든 사이트로 보여요.`.replace("카페24으로", "카페24로").replace("Shopify으로", "Shopify로") : "";
  const imweb = s.platform === "imweb" ? " 아임웹은 참여사라서 연결 일정을 아임웹에 문의할 수 있어요." : "";
  return `우리 사이트: ${channel}.${platform}${imweb}`;
}
