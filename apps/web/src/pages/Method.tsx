import { DOCS_SCORED_COUNT, MEASUREMENT_SPEC } from "@geo/core/src/spec";
import { DEFAULT_SCORING } from "@geo/core/src/scoring-config";
import { RANKS } from "@geo/core/src/rank";
import { EXTRA_ENGINES } from "@geo/core/src/engines";
import { DocHead } from "../components/Paper";

/** 방법론 (P3-9). 값은 코드의 측정 사양에서 직접 읽는다 → 문서와 코드가 어긋나지 않음. */
export function Method() {
  const m = DEFAULT_SCORING.metrics;
  return (
    <>
      <DocHead left="측정 방법" right={`측정 사양 ${MEASUREMENT_SPEC.version} · 배점 ${DEFAULT_SCORING.version}`} />
      <h1 className="t1">점수는 이렇게 계산합니다</h1>
      <table className="m">
        <tbody>
          <tr><th>엔진</th><td>Claude API + 웹 검색 최대 {MEASUREMENT_SPEC.webSearchMaxUses}회. 모델 <code>{MEASUREMENT_SPEC.model}</code> 고정, 한국 위치 기준. 바꾸면 이 페이지에 날짜와 기록합니다.</td></tr>
          <tr><th>다른 AI</th><td>같은 질문을 ChatGPT API(모델 <code>{EXTRA_ENGINES.openai.model}</code>, 웹 검색 최대 {EXTRA_ENGINES.openai.maxToolCalls}회)로도 {EXTRA_ENGINES.openai.everyWeeks}주에 한 번 묻고, 결과 화면에 따로 보여줍니다. 판정 규칙은 같고, 직급 점수에는 넣지 않습니다.</td></tr>
          <tr><th>질문</th><td>업종당 질문 {MEASUREMENT_SPEC.category.prompts}개 × {MEASUREMENT_SPEC.category.runs}번 = 답변 {MEASUREMENT_SPEC.category.prompts * MEASUREMENT_SPEC.category.runs}개. 매주 월요일 03시(KST)부터 {MEASUREMENT_SPEC.spreadDays}일에 나눠 묻고, 같은 질문의 두 번째는 다른 날에 묻습니다. 같은 업종 회사는 같은 답변을 씁니다. 답변 길이 상한 {MEASUREMENT_SPEC.maxTokens.toLocaleString()} 토큰.</td></tr>
          <tr><th>이름 진단</th><td>회사 이름으로 묻는 질문 {MEASUREMENT_SPEC.brand.prompts}개. 업종과 상관없이 소유 확인 직후와 정답을 처음 저장할 때 실행합니다. 우리 도메인이 검색 결과에 있었는지, 답변에 인용됐는지, 틀리게 말한 것이 있는지를 봅니다. 점수에는 넣지 않습니다.</td></tr>
          <tr><th>제외하는 답변</th><td>길이 상한에 걸려 잘린 답변과 검색 오류가 난 답변은 점수와 진단에서 뺍니다. 검색 없이 답한 답변은 사용자가 실제로 보는 답이라 점수에 넣고, 진단에서 따로 셉니다.</td></tr>
          <tr><th>진단</th><td>답변마다 어디서 막혔는지 코드로 나눕니다: 검색 없이 답함 → 검색했지만 우리 페이지가 결과에 없음 → 결과엔 있었지만 답변에 안 씀 → 이름은 나왔지만 추천 목록엔 없음 → 추천됨. AI가 실제로 쓴 검색어와 검색 결과 사이트를 그대로 보여줍니다.</td></tr>
          <tr><th>범위</th><td>최근 {MEASUREMENT_SPEC.rollingRuns}회 측정을 합칩니다. 같은 질문을 반복한 답변은 서로 비슷하게 나와서, 그만큼 표본을 적게 쳐서(질문 단위 묶음 보정, 상관 하한 {MEASUREMENT_SPEC.iccFloor} 임시값) Wilson 95% 범위를 넓힙니다. 총점 범위는 질문 단위 부트스트랩입니다. 지난주와의 차이가 범위 안이면 "비슷해요"로 표시합니다.</td></tr>
          <tr><th>기본기</th><td>점수 항목 {DOCS_SCORED_COUNT}개(AI 검색 봇 허용, 색인 허용, 가격·대상·기능 글자, AI가 인용한 외부 사이트 등장) × {(m.docs.weight / DOCS_SCORED_COUNT).toFixed(2)}점. 수치·외부 출처 2개는 근거가 약해 참고로만 보여줍니다.</td></tr>
          <tr><th>AI 비서 점검</th><td>상품이나 요금 페이지 하나를 AI 없이 규칙으로 읽습니다. 가격, 배송, 반품 조건, 후기 수가 글자로 있는지와 사이트에 비서용 파일이 있는지를 봅니다. 총점과 직급에는 넣지 않습니다. 각 항목이 AI의 선택을 바꾸는지는 아직 시험 전입니다. 입구 표는 사람이 출처를 읽고 채우며 확인한 날짜를 함께 적습니다.</td></tr>
          <tr><th>이름 대조</th><td>한글 이름은 앞뒤가 다른 한글 글자로 이어지면 다른 단어로 봅니다 (조사는 허용). 업종 이름이나 질문에 나오는 흔한 말은 이름·별칭으로 쓸 수 없고, 별칭은 소유를 확인한 회사만 씁니다.</td></tr>
          <tr><th>배점</th><td>기본기 {m.docs.weight} · 발견도 {m.discovery.weight} · 추천도 {m.recommendation.weight} · 인용도 {m.citation.weight} = 100. 정확도는 총점에 넣지 않습니다.</td></tr>
          <tr><th>만점 기준</th><td>발견도 {Math.round(m.discovery.fullAt * 100)}% · 추천도 {Math.round(m.recommendation.fullAt * 100)}% · 인용도 {Math.round(m.citation.fullAt * 100)}%에서 만점. 임시값이며, 카테고리 선두 서비스의 실측값으로 보정한 뒤 분기 동안 고정합니다.</td></tr>
          <tr><th>발견도</th><td>이름이 나온 답변 ÷ 전체 답변 (코드로 문자열 대조)</td></tr>
          <tr><th>추천도</th><td>추천 목록에 들어간 답변 ÷ 전체 답변. 순위는 쓰지 않습니다. 같은 질문에도 답변 순서가 매번 다르기 때문입니다.</td></tr>
          <tr><th>정확도</th><td>점수가 아니라 "AI가 틀리게 말한 것 N건"으로 따로 보여줍니다. 정답은 회사가 직접 등록한 정보라, 점수에 넣으면 답을 보고 맞춰 넣는 것만으로 올라가기 때문입니다. 판정할 주장이 {MEASUREMENT_SPEC.minAccuracyClaims}개 미만이거나 소유 확인 전이면 "판정 전"입니다.</td></tr>
          <tr><th>인용도</th><td>우리 도메인이 인용된 답변 ÷ 인용이 있는 답변</td></tr>
          <tr><th>판정</th><td>추천 목록은 AI가 뽑고, 원문에 그대로 없는 이름은 코드가 버립니다. 점수는 코드로만 계산합니다.</td></tr>
          <tr><th>직급</th><td>{RANKS.map((r, i) => `${r.name} ${r.min}${RANKS[i + 1] ? `~${RANKS[i + 1]!.min - 1}` : "+"}`).join(" · ")} (임시). 점수가 다음 기준 이상이고 범위 하한이 현재 기준 이상일 때만 승진합니다. 걸쳐 있으면 "문턱"으로 표시합니다.</td></tr>
          <tr><th>한계</th><td>점수는 Claude API 기준 측정이라 Claude 앱, ChatGPT 앱, 네이버 등에서 실제로 보이는 답변과 다를 수 있습니다. 보여드리는 답변은 AI가 생성한 글입니다.</td></tr>
        </tbody>
      </table>
    </>
  );
}
