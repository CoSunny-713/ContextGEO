import { NAME_STEPS, type Action } from "../lib/actions";
import { BASIS } from "../lib/advice";
import { gapSummary } from "../lib/progress";
import { DEMO, demoView } from "./index";

const q = (s: string) => `‘${s}’`;
/** 2026-12-09에 글을 직접 열어 확인한 글쓴이 종류. vendor = 자기 제품을 파는 회사의 글, affiliate = 링크 수수료를 밝힌 글 */
const WRITER: Record<string, "vendor" | "affiliate"> = {
  "wizcommerce.com": "vendor",
  "app.tutujin.com": "vendor",
  "flickthru.com": "affiliate",
  "frankx.ai": "affiliate",
};

/**
 * 미리보기 전용 할 일: 서비스 자동 점검(홈페이지 / 하나만 읽음)이 아직 안 보는 곳을 같은 날 사이트에서 직접 읽어 덧붙인다.
 * 숫자·문장은 생성 스크립트가 코드로 뽑은 것. 효과는 모두 추론. 같은 id면 기본 항목을 대신한다.
 */
export function demoActions(): Action[] {
  const v = demoView.get();
  const n = v?.notes;
  if (!DEMO || !v || !n) return [];
  const out: Action[] = [];
  const missing = [...new Set(n.koTerms.flatMap((t) => t.missing))];
  const confused = n.brandAnswers.filter((a) => a.similar.length > 0);
  const similar = [...new Set(confused.flatMap((a) => a.similar))];
  const prompts = v.report.prompts ?? [];
  const priceQs = prompts.filter((p) => /가격|무료|요금|비용/.test(p.prompt)).length;

  if (confused.length > 0) {
    out.push({
      id: "name-search", group: "name", order: 20,
      title: "이름으로 검색하면 우리 사이트가 나오게 하기",
      why: `이름으로 물은 ${n.brandAnswers.length}번 모두 우리 사이트가 검색 결과에 없었고, ${confused.length}번은 비슷한 이름(${similar.join(", ")})을 대신 찾았어요.`,
      quote: confused[0] ? { text: `${confused[0].excerpt}…`, cite: `Claude 답변 원문 앞부분 · 질문 ‘${confused[0].prompt}’` } : undefined,
      steps: NAME_STEPS,
      check: "다음 측정의 이름 질문에서 우리 사이트가 결과에 잡히고, 다른 이름과 섞이지 않는지로 확인해요.",
      now: false, inferred: true, basis: BASIS.braveSubmit,
    });
  }
  // 비교 글 4곳은 2026-12-09에 직접 열어 누가 썼는지 확인했다 (docs/DECISIONS.md). 주소가 그대로일 때만 이 설명을 쓴다
  const gaps = gapSummary(v.report)?.gaps ?? [];
  const known = gaps.filter((g) => WRITER[g.host]);
  if (gaps.length > 0 && known.length === gaps.length) {
    const own = known.filter((g) => WRITER[g.host] === "vendor");
    const aff = known.filter((g) => WRITER[g.host] === "affiliate");
    const answers = v.report.sourceGap?.answers ?? 0;
    const topQ = (v.report.diagnosis?.queries ?? []).filter((x) => /[가-힣]/.test(x.query)).slice(0, 2);
    out.push({
      id: "outside-gap", group: "outside", order: 30,
      title: "비교 글을 우리 사이트에 직접 쓰기",
      why: `AI가 읽은 비교 글 ${gaps.length}곳을 열어 보니 ${own.length}곳(${own.map((g) => g.host).join(", ")})은 서비스 회사가 자기 블로그에 쓰고 자기 제품을 맨 앞에 둔 글이었어요. ${aff.length}곳(${aff.map((g) => g.host).join(", ")})은 링크 수수료를 받는 글이에요.`,
      steps: [
        "넣어 달라고 부탁해서 들어갈 자리가 아니에요. 같은 방법을 우리가 쓰는 쪽이 현실적이에요.",
        `회사가 직접 쓴 글도 AI가 읽었어요: ${own.map((g) => `${g.host} 답변 ${answers}개 중 ${Math.max(g.retrieved, g.cited)}개`).join(", ")}.`,
        ...(topQ.length > 0 ? [`글 제목 후보는 Claude가 실제로 쓴 검색어예요: ${topQ.map((x) => `${q(x.query)} ${x.count}번`).join(", ")}.`] : []),
        "다른 서비스도 같이 넣고, 우리가 맞는 경우와 안 맞는 경우를 같이 적어요. 우리만 좋다고 쓴 글은 권하지 않아요.",
      ],
      check: "다음 측정에서 우리 글이 검색 결과에 잡히는지 봐요. 글을 쓴다고 바로 잡히는 건 아니에요.",
      now: false, inferred: true, pages: gaps,
    });
  }
  if (missing.length > 0) {
    out.push({
      id: "query-terms", group: "page", order: 40,
      title: "우리가 쓰는 말 옆에 AI가 찾는 말을 붙여 쓰기",
      why: `/ko 글자에 ${missing.map(q).join(", ")}이라는 말이 한 번도 없어요. 같은 것을 우리는 다르게 부르고 있어요.`,
      pairs: n.koTitle ? { ours: n.koTitle, theirs: n.koTerms.slice(0, 3).map((t) => t.query) } : undefined,
      steps: [
        "지금 쓰는 말은 그대로 둬요. 기능 소개나 자주 묻는 질문에서 한 번씩, 찾는 말을 옆에 붙여요.",
        `붙일 말: ${missing.map(q).join(", ")}. 실제로 하는 일에 해당하는 것만 써요.`,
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
