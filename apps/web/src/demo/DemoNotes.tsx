import { DEMO, demoView } from "./index";

const q = (s: string) => `‘${s}’`;

/**
 * 미리보기 전용: 서비스 자동 점검(홈페이지 / 하나만 읽음)이 아직 안 보는 곳을 같은 날 사이트에서 직접 읽어 정리.
 * 숫자·문장은 생성 스크립트가 코드로 뽑은 것. 효과는 모두 추론이라 그렇게 표시한다.
 */
export function DemoNotes() {
  const v = demoView.get();
  const n = v?.notes;
  if (!DEMO || !v || !n) return null;
  const name = DEMO.site.name;
  const missing = [...new Set(n.koTerms.flatMap((t) => t.missing))];
  const confused = n.brandAnswers.filter((a) => a.similar.length > 0);
  const similar = [...new Set(confused.flatMap((a) => a.similar))];
  const priceQs = (v.report.prompts ?? []).filter((p) => /가격|무료|요금|비용/.test(p.prompt)).length;
  const items: { where: string; what: string; evidence: React.ReactNode; effect: string }[] = [];

  if (missing.length > 0) {
    items.push({
      where: "한국어 첫 화면 (/ko)",
      what: `제목이나 첫 문단에 ${missing.map(q).join(", ")} 같은 말을 실제 문장으로 넣기`,
      evidence: <>Claude가 한국어로 검색한 말: {n.koTerms.slice(0, 3).map((t) => q(t.query)).join(", ")}. /ko 글자에는 {missing.map(q).join(", ")}이라는 말이 한 번도 없어요. 지금 제목은 {q(n.koTitle ?? "-")}.</>,
      effect: "같은 검색어로 찾을 때 우리 페이지가 결과에 잡힐 가능성이 커진다고 봐요. 낱말이 있다고 바로 잡히는 건 아니에요.",
    });
  }
  if (confused.length > 0) {
    items.push({
      where: "회사 소개 문장·첫 화면",
      what: `첫 화면 소개 문장에 이름·하는 일·도메인을 한 번에 쓰기 (예: “${name}(${DEMO.site.domain})는 …하는 서비스”)`,
      evidence: (
        <>
          이름으로 물은 {n.brandAnswers.length}번 중 {confused.length}번, Claude가 비슷한 이름({similar.join(", ")})을 대신 찾았어요.
          {confused.slice(0, 1).map((a) => <blockquote className="quote" key={a.prompt}><p>“{a.excerpt}…”</p><cite>Claude 답변 원문 앞부분 · 질문 ‘{a.prompt}’</cite></blockquote>)}
        </>
      ),
      effect: "이름 검색에서 다른 서비스와 섞이는 걸 줄이려는 것. 효과는 다음 측정의 '이름으로 물었을 때'에서 확인해요.",
    });
  }
  if (n.priceExampleOnly) {
    items.push({
      where: "요금 칸 (/ko)",
      what: "실제 요금을 글자로 쓰기 (플랜 이름, 월 금액, 크레딧 양)",
      evidence: <>요금 칸 문구: {q(n.pricingLine ?? "-")}. 서버가 주는 HTML에 원 단위 금액이 {n.koPriceNumbers.length === 0 ? "하나도 없어요" : `${n.koPriceNumbers.length}개뿐이에요`}.</>,
      effect: `가격을 묻는 질문에 AI가 옮겨 쓸 숫자가 생겨요.${priceQs > 0 ? ` 이번 측정 질문 ${(v.report.prompts ?? []).length}개 중 ${priceQs}개가 가격이나 무료를 물었어요.` : ""}`,
    });
  }
  if (!n.jsonLd.home && !n.jsonLd.ko) {
    items.push({
      where: "홈페이지 <head>",
      what: "구조화 데이터(JSON-LD) 넣기: 회사 이름·도메인·서비스 종류·요금",
      evidence: <>/ 와 /ko 모두 application/ld+json이 없어요.</>,
      effect: "검색 엔진이 이름과 서비스를 묶어 이해하는 데 쓰는 표준 형식이에요. AI 답변에 직접 얼마나 영향을 주는지는 공개 근거를 확인하지 못했어요.",
    });
  }
  if (items.length === 0) return null;
  return (
    <section className="stack" aria-labelledby="demo-notes">
      <div className="stack-sm">
        <h2 className="t2" id="demo-notes">자동 점검이 아직 안 보는 곳</h2>
        <p className="sub" style={{ margin: 0 }}>서비스는 지금 홈페이지 첫 장만 읽어요. {v.notes!.readAt.slice(5, 10).replace("-", "/")}에 /ko 페이지와 이름 질문 답변까지 직접 읽고 같이 정리했어요.</p>
      </div>
      {items.map((x) => (
        <div className="act" key={x.what}>
          <p className="rx-where">{x.where}</p>
          <h3 className="rx-what">{x.what}</h3>
          <dl>
            <dt>근거</dt><dd>{x.evidence}</dd>
            <dt>효과</dt><dd>{x.effect} <span className="chip warn">추론</span></dd>
          </dl>
        </div>
      ))}
    </section>
  );
}
