/**
 * AI 비서 입구 지도: 가게나 서비스가 비서 안으로 들어가는 길. 사람이 출처를 읽고 채운다 (자동 갱신 아님).
 * 규칙: 공식 출처 없이는 "열림"이라고 쓰지 않는다. 모르면 "미확인". 고치면 checkedOn도 바꾼다.
 */
export type RouteStatus = "open" | "business" | "partner" | "none" | "unknown";
export const ROUTE_STATUS_LABEL: Record<RouteStatus, string> = {
  open: "열림",
  business: "사업자 확인 필요",
  partner: "제휴만",
  none: "공개된 길 없음",
  unknown: "미확인",
};
export interface RouteSource { label: string; url: string; kind: "official" | "press" | "other" }
export interface EntranceRoute {
  id: string;
  name: string;
  status: RouteStatus;
  what: string;
  /** 확인하지 못한 점. 화면에 그대로 보여준다 */
  unverified?: string;
  sources: RouteSource[];
  checkedOn: string;
  /** 사이트 점검 결과로 채워지는 길 */
  signal?: "poppy" | "kakao";
}
export interface Assistant { id: string; name: string; note: string; /** 접힌 줄에 보일 상태: 작은 가게 기준으로 가장 가까운 길 */ headline: RouteStatus; routes: EntranceRoute[] }

const ON = "2026-12-25";
const MUSE_DOCS: RouteSource = { label: "Muse 연결 안내", url: "https://platform.muse.ai/docs", kind: "official" };
const KBC_PAGE: RouteSource = { label: "카나나 비즈니스 커넥트", url: "https://business.kakao.com/kananabusinessconnect", kind: "official" };
const KBC_NEWS: RouteSource = { label: "카카오 발표 (12-16)", url: "https://www.kakaocorp.com/page/detail/12231", kind: "official" };
const HEARTS: RouteSource = { label: "바이라인네트워크 (12-22)", url: "https://byline.network/2026/12/22_hearts/", kind: "press" };

export const ENTRANCES: Assistant[] = [
  {
    id: "muse", name: "Meta Muse", note: "12월 10일 한국 출시", headline: "open",
    routes: [
      { id: "muse_web", name: "그냥 찾아오기", status: "open", what: "Muse는 등록 없이도 웹사이트를 직접 열어 봐요. 그래서 읽히는 페이지가 먼저예요.", sources: [MUSE_DOCS], checkedOn: ON },
      {
        id: "muse_poppy", name: "안내 파일 올리기 (poppy.json)", status: "open", signal: "poppy",
        what: "비서에게 이 사이트에서 무엇을 해도 되는지 알려 주는 파일이에요. 등록이나 심사 없이 사이트에 올려요. Muse가 지원해요.",
        unverified: "올리면 더 추천된다는 근거는 없어요.",
        sources: [{ label: "Muse 블로그", url: "https://muse.ai/blog/poppy-personal-agent-protocol", kind: "official" }, { label: "규격 1.0", url: "https://personalagentprotocol.org/docs/1.0/spec", kind: "official" }], checkedOn: ON,
      },
      { id: "muse_connector", name: "연결 앱 (커넥터)", status: "business", what: "검색부터 주문까지 해 주는 서버를 만들어 심사를 받아요. 조직과 신청 권한을 확인해요.", unverified: "한국 개인사업자가 통과하는지는 안내에 없어요.", sources: [MUSE_DOCS], checkedOn: ON },
      { id: "muse_catalog", name: "상품 목록 공유", status: "unknown", what: "공유된 상품 목록을 웹보다 먼저 찾는다고 해요.", unverified: "Meta 공식 문서와 한국 가게 대상 여부를 확인하지 못했어요.", sources: [{ label: "commercetools 블로그", url: "https://commercetools.com/blog/meta-muse-for-merchants-questions-answered", kind: "other" }], checkedOn: ON },
    ],
  },
  {
    id: "kakao_hearts", name: "카카오 하츠", note: "12월 29일부터 일부 이용자만 비공개 시험", headline: "none",
    routes: [
      { id: "hearts_direct", name: "하츠에 바로 등록", status: "none", what: "가게가 들어가는 길은 아직 공개되지 않았어요.", sources: [HEARTS], checkedOn: ON },
      {
        id: "kakao_kbc", name: "카나나 비즈니스 커넥트", status: "partner", signal: "kakao",
        what: "카카오톡 채널과 쇼핑몰을 카카오의 AI에 연결해요. 업종과 규모에 상관없이 문의할 수 있고, 연결은 따로 제휴 계약을 맺어요.",
        unverified: "지금은 채널 상담용이에요. 하츠에도 쓰이는지는 발표되지 않았어요.",
        sources: [KBC_PAGE, KBC_NEWS], checkedOn: ON,
      },
    ],
  },
  {
    id: "modu", name: "모두의 AI", note: "12월 15일 출시. 에이닷올, 톡톡박사, 이음큐브", headline: "partner",
    routes: [
      { id: "modu_toktok", name: "톡톡박사 (카카오)", status: "partner", what: "카카오 툴즈와 제휴사 서비스가 연결돼 있어요. 누구나 신청하는 창구는 못 찾았어요.", sources: [{ label: "카카오 발표 (12-14)", url: "https://www.kakaocorp.com/page/detail/12228", kind: "official" }], checkedOn: ON },
      { id: "modu_playmcp", name: "카카오 PlayMCP", status: "open", what: "개발자가 도구(MCP 서버)를 만들어 올리고 심사를 받아요. 가게보다는 앱이나 서비스에 맞아요.", unverified: "여기 올린 도구가 톡톡박사에도 나오는지는 확인하지 못했어요.", sources: [{ label: "PlayMCP 안내", url: "https://playmcp.kakao.com/llms.txt", kind: "official" }], checkedOn: ON },
      { id: "modu_adot", name: "에이닷올 (SKT)", status: "partner", what: "공공기관, 전문 파트너와 협의한 범위에서만 연결해요.", sources: [{ label: "SKT 뉴스룸", url: "https://news.sktelecom.com/233980", kind: "official" }], checkedOn: ON },
      { id: "modu_eum", name: "이음큐브 (KT)", status: "partner", what: "무신사, 직방 같은 제휴사 서비스를 보여 줘요. 입점 방식은 아직 검토 중이라고 해요.", sources: [{ label: "바이라인네트워크 (12-14)", url: "https://byline.network/2026/12/14_ai/", kind: "press" }, { label: "딜사이트", url: "https://dealsite.co.kr/articles/174779", kind: "press" }], checkedOn: ON },
    ],
  },
  {
    id: "pickle", name: "피클", note: "브라우저를 직접 조작하는 비서", headline: "none",
    routes: [
      { id: "pickle_register", name: "가게 등록", status: "none", what: "가게가 신청하는 창구를 못 찾았어요. 포피 표준에 참여해 기업 연결을 넓힐 계획이라고 해요.", unverified: "피클이 poppy.json을 지금 읽는지는 확인하지 못했어요.", sources: [{ label: "Sierra 블로그", url: "https://sierra.ai/kr/blog/pickle-joins-poppy", kind: "other" }, { label: "전자신문 (12-17)", url: "https://etnews.com/20261217000287", kind: "press" }], checkedOn: ON },
    ],
  },
];

export const STALE_DAYS = 30;
export function isStale(checkedOn: string, nowMs: number): boolean {
  return nowMs - Date.parse(`${checkedOn}T00:00:00Z`) > STALE_DAYS * 86_400_000;
}
