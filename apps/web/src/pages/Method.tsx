import { MEASUREMENT_SPEC } from "@geo/core/src/spec";
import { DEFAULT_SCORING } from "@geo/core/src/scoring-config";
import { RANKS } from "@geo/core/src/rank";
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
          <tr><th>엔진</th><td>Claude API + 웹 검색 1회. 모델 <code>{MEASUREMENT_SPEC.model}</code> 고정, 한국 위치 기준. 바꾸면 이 페이지에 날짜와 기록합니다.</td></tr>
          <tr><th>질문</th><td>카테고리당 질문 {MEASUREMENT_SPEC.category.prompts}개 × {MEASUREMENT_SPEC.category.runs}번 = 답변 {MEASUREMENT_SPEC.category.prompts * MEASUREMENT_SPEC.category.runs}개, 매주 월요일 03시(KST). 같은 카테고리 회사는 같은 답변을 씁니다. 회사별 브랜드 질문 {MEASUREMENT_SPEC.brand.prompts}개는 정답 등록 시와 요청 시(주 1회)에만 실행합니다.</td></tr>
          <tr><th>표본</th><td>최근 {MEASUREMENT_SPEC.rollingRuns}회 측정을 합칩니다 (최대 {MEASUREMENT_SPEC.rollingRuns * 20}개). 비율 범위는 Wilson 95% 구간, 총점 범위는 질문 단위 부트스트랩입니다.</td></tr>
          <tr><th>배점</th><td>기본기 {m.docs.weight} · 발견도 {m.discovery.weight} · 추천도 {m.recommendation.weight} · 인용도 {m.citation.weight} = 100. 정확도는 총점에 넣지 않습니다.</td></tr>
          <tr><th>만점 기준</th><td>발견도 {Math.round(m.discovery.fullAt * 100)}% · 추천도 {Math.round(m.recommendation.fullAt * 100)}% · 인용도 {Math.round(m.citation.fullAt * 100)}%에서 만점. 임시값이며, 카테고리 선두 서비스의 실측값으로 보정한 뒤 분기 동안 고정합니다.</td></tr>
          <tr><th>발견도</th><td>이름이 나온 답변 ÷ 전체 답변 (코드로 문자열 대조)</td></tr>
          <tr><th>추천도</th><td>추천 목록에 들어간 답변 ÷ 전체 답변. 순위는 쓰지 않습니다. 같은 질문에도 답변 순서가 매번 다르기 때문입니다.</td></tr>
          <tr><th>정확도</th><td>점수가 아니라 "AI가 틀리게 말한 것 N건"으로 따로 보여줍니다. 정답은 회사가 직접 등록한 정보라, 점수에 넣으면 답을 보고 맞춰 넣는 것만으로 올라가기 때문입니다. 판정할 주장이 {MEASUREMENT_SPEC.minAccuracyClaims}개 미만이거나 소유 확인 전이면 "판정 전"입니다.</td></tr>
          <tr><th>인용도</th><td>우리 도메인이 인용된 답변 ÷ 인용이 있는 답변</td></tr>
          <tr><th>판정</th><td>추천 목록은 AI가 뽑고, 원문에 그대로 없는 이름은 코드가 버립니다. 점수는 코드로만 계산합니다.</td></tr>
          <tr><th>직급</th><td>{RANKS.map((r, i) => `${r.name} ${r.min}${RANKS[i + 1] ? `~${RANKS[i + 1]!.min - 1}` : "+"}`).join(" · ")} (임시). 점수가 다음 기준 이상이고 범위 하한이 현재 기준 이상일 때만 승진합니다. 걸쳐 있으면 "문턱"으로 표시합니다.</td></tr>
          <tr><th>한계</th><td>API 기준 측정이라 ChatGPT·Claude 앱, 네이버 등에서 실제로 보이는 답변과 다를 수 있습니다. 보여드리는 답변은 AI가 생성한 글입니다.</td></tr>
        </tbody>
      </table>
    </>
  );
}
