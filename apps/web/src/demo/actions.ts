import type { Action } from "../lib/actions";
import { DEMO, demoView } from "./index";

const q = (s: string) => `‘${s}’`;

/**
 * 미리보기 전용 할 일: 서비스 자동 점검(홈페이지 / 하나만 읽음)이 아직 안 보는 곳을 같은 날 사이트에서 직접 읽어 덧붙인다.
 * 숫자·문장은 생성 스크립트가 코드로 뽑은 것. 효과는 모두 추론. 같은 id면 기본 항목을 대신한다.
 */
export function demoActions(): Action[] {
  const v = demoView.get();
  const n = v?.notes;
  if (!DEMO || !v || !n) return [];
  const name = DEMO.site.name;
  const out: Action[] = [];
  const missing = [...new Set(n.koTerms.flatMap((t) => t.missing))];
  const confused = n.brandAnswers.filter((a) => a.similar.length > 0);
  const similar = [...new Set(confused.flatMap((a) => a.similar))];
  const prompts = v.report.prompts ?? [];
  const priceQs = prompts.filter((p) => /가격|무료|요금|비용/.test(p.prompt)).length;

  if (confused.length > 0) {
    out.push({
      id: "name-search", group: "name", order: 20,
      title: "검색에 보이는 제목·설명에 이름과 하는 일을 같이 쓰기",
      why: `이름으로 물은 ${n.brandAnswers.length}번 모두 우리 사이트가 검색 결과에 없었고, ${confused.length}번은 비슷한 이름(${similar.join(", ")})을 대신 찾았어요.`,
      quote: confused[0] ? { text: `${confused[0].excerpt}…`, cite: `Claude 답변 원문 앞부분 · 질문 ‘${confused[0].prompt}’` } : undefined,
      steps: [
        "화면 디자인과 첫 화면 문구는 그대로 둬요. 브라우저 탭 제목(<title>)과 검색 설명(meta description)만 손봐요.",
        `형식: “${name} · 무엇을 해 주는 서비스인지 한 구절”. 지금 한국어 페이지 제목은 ${q(n.koTitle ?? "-")}이에요.`,
        ...(!n.jsonLd.home && !n.jsonLd.ko ? ["같은 내용을 구조화 데이터(JSON-LD, 화면에 안 보이는 코드)로도 넣어요: 이름·도메인·서비스 종류. / 와 /ko 모두 지금은 없어요. AI 답변에 얼마나 영향을 주는지는 공개 근거를 확인하지 못했어요."] : []),
      ],
      check: "다음 측정의 이름 질문에서 우리 사이트가 결과에 잡히고, 다른 이름과 섞이지 않는지로 확인해요.",
      now: false, inferred: true,
    });
  }
  if (missing.length > 0) {
    out.push({
      id: "query-terms", group: "page", order: 40,
      title: `고객이 쓰는 말(${missing.slice(0, 3).map(q).join(", ")})을 페이지에 덧붙이기`,
      why: `Claude가 한국어로 검색한 말은 ${n.koTerms.slice(0, 2).map((t) => q(t.query)).join(", ")} 같은 것이었는데, /ko 글자에는 ${missing.map(q).join(", ")}이라는 말이 한 번도 없어요.`,
      steps: [
        "첫 화면 문구를 바꾸라는 말이 아니에요. 브랜드 문구는 두고, 아래 자리에 고객이 쓰는 말로 한두 문장을 더해요.",
        "자리: 검색 설명(meta description), 자주 묻는 질문의 답, 기능 소개 아래 한 줄. 또는 쓰임새별 안내 글을 따로 한 장.",
        "해당되는 말만 써요. 하지 않는 일을 쓰면 AI가 틀리게 소개해요.",
      ],
      check: "다음 측정에서 ‘검색 결과에 없음’이 줄어드는지 봐요. 낱말이 있다고 바로 잡히는 건 아니에요.",
      now: false, inferred: true,
    });
  }
  if (n.priceExampleOnly) {
    out.push({
      id: "price-text", group: "page", order: 45,
      title: "요금 칸에 실제 금액을 글자로 쓰기",
      why: `요금 칸 문구가 ${q(n.pricingLine ?? "-")}이고, 서버가 주는 /ko HTML에 원 단위 금액이 ${n.koPriceNumbers.length === 0 ? "하나도 없어요" : `${n.koPriceNumbers.length}개뿐이에요`}.${priceQs > 0 ? ` 이번 질문 ${prompts.length}개 중 ${priceQs}개가 가격이나 무료를 물었어요.` : ""}`,
      steps: ["이미 있는 요금 칸에 플랜 이름, 월 금액, 크레딧 양을 글자로 넣어요. 칸 모양은 그대로예요."],
      check: "가격을 묻는 질문의 답변에 우리 금액이 옮겨지는지 다음 측정에서 봐요.",
      now: false, inferred: true,
    });
  }
  return out;
}
