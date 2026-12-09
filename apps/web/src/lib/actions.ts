import type { GapEntry, Report } from "../api";
import { BASIS, CHECK_LABEL, docsItemPoints, isScored, type Basis } from "./advice";
import { gapSummary } from "./progress";

/**
 * "먼저 할 일": 진단·사이트 점검·출처 갭에서 나온 할 일을 한 목록으로, 먼저 할 순서대로.
 *
 * 원칙 (2026-12-09 사용자 피드백):
 * - 첫 화면 디자인·문구를 뜯어고치라고 하지 않는다. 디자인을 안 건드리는 자리(검색에 보이는 제목·설명, FAQ, 요금 표,
 *   구조화 데이터, 따로 만드는 글)에 덧붙이는 일로 쓴다.
 * - 밖에서 언급되는 일(AI가 읽는 비교 글)을 사이트 수정보다 앞에 둔다: 답변에 나온 이름들은 그 글에서 왔다.
 * - 근거는 수집한 데이터에서 나온 숫자·원문만. 효과가 추론이면 inferred.
 *
 * 순서 규칙 (코드로 고정, 점수 예측 아님):
 *   1 읽는 걸 막는 설정 → 2 이름으로 못 찾음 → 3 AI가 읽는 글에 없음 → 4 AI가 찾는 말이 페이지에 없음
 *   → 5 옮겨 쓸 사실(가격 등)이 글자로 없음 → 6 AI가 틀리게 말함 → 7 참고
 */
export type ActionGroup = "read" | "name" | "outside" | "page" | "wrong";
export const GROUP_LABEL: Record<ActionGroup, string> = {
  read: "AI가 읽을 수 있게",
  name: "이름으로 찾히게",
  outside: "AI가 읽는 글에 들어가기",
  page: "우리 페이지에 덧붙이기",
  wrong: "틀린 정보 바로잡기",
};

export interface Action {
  id: string;
  group: ActionGroup;
  /** 할 일 한 줄 */
  title: string;
  /** 왜: 측정에서 나온 근거 한 줄 */
  why: string;
  /** 하는 법 (1~4줄) */
  steps: string[];
  /** 고친 뒤 무엇으로 확인되나 */
  check: string;
  /** 사이트를 다시 읽으면 바로 확인되는 기본기 항목 */
  now: boolean;
  inferred: boolean;
  /** 관련 글 (출처 갭) */
  pages?: GapEntry[];
  /** 우리가 쓰는 말과 AI가 찾는 말을 나란히 */
  pairs?: { ours: string; theirs: string[] };
  /** 원문 인용 */
  quote?: { text: string; cite: string };
  basis?: Basis;
  order: number;
}

const q = (s: string) => `‘${s}’`;

/**
 * 이름 검색 할 일의 순서. 구조화 데이터(JSON-LD)는 넣지 않는다:
 * Ahrefs가 JSON-LD를 새로 넣은 1,885쪽을 대조군과 비교했더니 AI 인용이 늘지 않았다 (docs/DECISIONS.md 2026-12-09).
 */
export const NAME_STEPS = [
  "먼저 검색 엔진에 사이트가 들어가 있는지 봐요. Brave Search에서 도메인을 그대로 검색해요. Claude 웹 검색이 Brave 결과를 쓴다는 보도가 있었어요 (지금도 그런지는 확인하지 못했어요).",
  "안 나오면 Brave 도움말의 URL 제출 양식으로 읽어 달라고 요청해요. Google 검색 봇이 못 읽는 페이지는 Brave도 안 읽어요.",
  "나오는데도 다른 이름과 섞이면 그때 탭 제목과 검색 설명에 이름과 하는 일을 같이 써요. 화면은 그대로예요.",
];
const FIELD: Record<string, string> = { price: "가격", target: "대상", feature: "기능" };

export function buildActions(r: Report, extra: Action[] = []): Action[] {
  const out: Action[] = [];
  const per = docsItemPoints().toFixed(1);
  const sc = r.screening;
  const page = sc?.page;
  const d = r.diagnosis ?? null;
  const b = r.brand ?? null;
  const fail = (id: string) => sc?.checks.find((c) => c.id === id && c.status === "fail");

  const robots = fail("robots_ai_bots");
  if (robots) out.push({ id: "robots", group: "read", order: 10, title: "robots.txt에서 AI 검색 봇을 막는 줄 지우기", why: robots.detail, steps: ["robots.txt에서 해당 봇의 Disallow: / 줄을 지워요."], check: `사이트를 다시 읽으면 바로 확인돼요 (+${per}점).`, now: true, inferred: false, basis: BASIS.crawl });
  const idx = fail("indexable");
  if (idx) out.push({ id: "indexable", group: "read", order: 11, title: "noindex·nosnippet 설정 지우기", why: idx.detail, steps: ["홈페이지 <head>의 robots 메타 태그나 X-Robots-Tag 헤더에서 noindex·nosnippet을 빼요."], check: `사이트를 다시 읽으면 바로 확인돼요 (+${per}점).`, now: true, inferred: false, basis: BASIS.crawl });

  // 이름으로 찾히게: 이름으로 물어도 우리 사이트가 결과에 없거나, 검색에 보이는 제목에 이름이 없을 때 (이름은 소유 확인 뒤에만 안다)
  const notFoundByName = !!b && b.traced > 0 && b.ownInResults === 0;
  const noNameInTitle = !!page && !page.nameInHeading;
  if (r.name && (notFoundByName || noNameInTitle)) {
    const why = [
      notFoundByName ? `이름으로 물은 ${b!.traced}번 모두 우리 사이트가 검색 결과에 없었어요.` : null,
      noNameInTitle ? `지금 제목 ${page!.title ? q(page!.title) : "없음"}에는 이름이 없어요.` : null,
    ].filter(Boolean).join(" ");
    out.push({
      id: "name-search", group: "name", order: 20,
      title: "이름으로 검색하면 우리 사이트가 나오게 하기",
      why,
      steps: NAME_STEPS,
      check: "다음 측정의 이름 질문에서 우리 사이트가 결과에 잡히는지로 확인해요.",
      now: false, inferred: true, basis: BASIS.braveSubmit,
    });
  }

  // AI가 읽은 글 중 경쟁사만 있는 곳
  const gaps = gapSummary(r)?.gaps ?? [];
  if (gaps.length > 0) {
    const brands = [...new Set(gaps.flatMap((g) => g.brands))].slice(0, 4);
    out.push({
      id: "outside-gap", group: "outside", order: 30,
      title: "AI가 읽는 비교 글과 같은 글을 우리 사이트에 쓰기",
      why: `답변을 쓸 때 AI가 읽은 비교 글 ${gaps.length}곳에 ${brands.join(", ")}${brands.length ? "는 있고 " : ""}우리 이름은 없어요.`,
      steps: [
        "아래 글을 열어 누가 썼는지 먼저 봐요. 서비스 회사가 자기 블로그에 쓴 글이면 부탁해서 들어갈 자리가 아니에요.",
        "같은 주제의 비교 글을 우리 사이트에 직접 써요. 다른 서비스도 같이 넣고, 우리가 맞는 경우와 안 맞는 경우를 같이 적어요.",
        "글 제목은 AI가 실제로 쓴 검색어에서 골라요 (근거 자료의 검색어 목록).",
      ],
      check: "다음 측정에서 우리 글이 검색 결과에 잡히는지 봐요.",
      now: false, inferred: true, pages: gaps, basis: BASIS.mentions,
    });
  } else if (d && d.stages.not_found > 0) {
    const hosts = (d.resultHosts ?? []).filter((h) => !h.ours).slice(0, 3);
    if (hosts.length > 0) out.push({
      id: "outside-hosts", group: "outside", order: 31,
      title: "AI 검색 결과에 잡히는 외부 글에 소개되기",
      why: `검색한 답변 ${d.searched}개 중 ${d.stages.not_found}개에서 우리 페이지가 결과에 없었어요. 자주 잡힌 곳: ${hosts.map((h) => h.host).join(", ")}.`,
      steps: ["이 사이트들이 같은 분야 서비스를 어떻게 소개하는지 보고, 등록·제보 경로로 서비스 정보를 보내요."],
      check: "다음 측정부터 확인돼요. 몇 주 걸릴 수 있어요.",
      now: false, inferred: true, basis: BASIS.mentions,
    });
  }

  // AI가 쓴 검색어의 낱말이 홈페이지에 없음
  const termGaps = (page?.queryTerms ?? []).filter((t) => t.missing.length > 0);
  if (termGaps.length > 0) {
    const missing = [...new Set(termGaps.flatMap((g) => g.missing))].slice(0, 5);
    out.push({
      id: "query-terms", group: "page", order: 40,
      title: "우리가 쓰는 말 옆에 AI가 찾는 말을 붙여 쓰기",
      why: `AI가 쓴 검색어 ${q(termGaps[0]!.query)}의 낱말 중 ${termGaps[0]!.missing.map(q).join(", ")}이 홈페이지 글자에 없어요.`,
      pairs: page?.title ? { ours: page.title, theirs: termGaps.slice(0, 3).map((t) => t.query) } : undefined,
      steps: [
        "첫 화면 문구를 바꾸라는 말이 아니에요. 지금 쓰는 말은 두고, 기능 소개나 자주 묻는 질문에서 한 번씩 찾는 말을 옆에 붙여요.",
        `붙일 말: ${missing.map(q).join(", ")}. 실제로 하는 일에 해당하는 것만 써요.`,
      ],
      check: "다음 측정에서 ‘검색 결과에 없음’이 줄어드는지 봐요. 낱말이 있다고 바로 잡히는 건 아니에요.",
      now: false, inferred: true,
    });
  }

  const tb = fail("text_basics");
  if (tb) out.push({
    id: "text-basics", group: "page", order: 50,
    title: "가격·대상·기능을 글자로 읽을 수 있게 하기",
    why: tb.detail,
    steps: ["요금표가 이미지나 스크립트 안에만 있으면 글자 표로도 둬요.", "누구를 위한 서비스인지 한 문장을 FAQ나 소개 아래에 더해요."],
    check: `사이트를 다시 읽으면 바로 확인돼요 (+${per}점).`,
    now: true, inferred: false, basis: BASIS.factPage,
  });

  for (const w of b?.claims.wrongQuotes ?? []) {
    out.push({
      id: `wrong-${w.field}`, group: "wrong", order: 60,
      title: `${FIELD[w.field] ?? w.field} 정답을 한 문장으로 분명히 쓰기`,
      why: "AI가 이 항목을 틀리게 말했어요.",
      quote: { text: w.quote, cite: "AI 답변 원문 그대로" },
      steps: ["요금·소개 페이지에 정답을 한 문장으로 써요."],
      check: "관리 화면의 ‘정확도 다시 묻기’로 확인해요.",
      now: false, inferred: false,
    });
  }

  for (const id of ["numbers", "sources"] as const) {
    const c = fail(id);
    if (c && !isScored(id)) out.push({ id, group: "page", order: 70, title: CHECK_LABEL[id].fix[0]!, why: c.detail, steps: ["점수에는 안 들어가는 참고 항목이에요. 검색 결과에 잡힌 뒤에 의미가 있어요."], check: "다음 측정에서 확인해요.", now: false, inferred: true, basis: BASIS.geoPaper });
  }

  const all = [...out, ...extra].sort((a, b2) => a.order - b2.order);
  // 같은 id는 먼저 온 것만 (미리보기에서 덧붙인 항목이 기본 항목을 대신할 수 있게 extra가 같은 id면 extra 우선)
  const seen = new Map<string, Action>();
  for (const a of all) {
    const prev = seen.get(a.id);
    if (!prev || extra.includes(a)) seen.set(a.id, a);
  }
  return [...seen.values()].sort((a, b2) => a.order - b2.order);
}
