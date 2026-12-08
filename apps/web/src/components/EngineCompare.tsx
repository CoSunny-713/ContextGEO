import { MEASUREMENT_SPEC } from "@geo/core/src/spec";
import type { EngineRate } from "../api";
import { pctRange } from "../lib/progress";

/**
 * 같은 질문을 다른 AI(API)로도 물어본 결과. 점수에는 들어가지 않는다.
 * 순위 숫자 없이 "몇 개 중 몇 개" + 범위 + 측정일만 (절대 규칙 7).
 */
export function EngineCompare({ engines, who, searchMax }: { engines: EngineRate[]; who: string; searchMax?: number | null }) {
  if (engines.length < 2) return null;
  const zeroHere = engines.find((e) => e.engine === "claude" && e.mentioned.k === 0);
  const seenElsewhere = engines.filter((e) => e.engine !== "claude" && e.mentioned.k > 0);
  return (
    <div className="stack-sm">
      <b>다른 AI에도 같은 질문을 했어요</b>
      {zeroHere && seenElsewhere.length > 0 && (
        <p className="small" style={{ margin: 0 }}>
          {who}, Claude 답변에는 안 나왔는데 {seenElsewhere.map((e) => e.label.replace(" API", "")).join(", ")}에는 나왔어요. AI마다 찾아보는 곳이 달라요. 아래 진단과 처방은 Claude 기준이에요.
        </p>
      )}
      <table className="ev">
        <thead><tr><th>AI (API 기준)</th><th className="n">이름이 나온 답변</th><th className="n">범위</th><th className="n">추천에 든 답변</th><th className="n">우리 사이트 인용</th></tr></thead>
        <tbody>
          {engines.map((e) => (
            <tr key={e.engine}>
              <td>{e.label}<br /><span className="small">{e.measuredAt.slice(5, 10).replace("-", "/")} · {e.model}</span></td>
              <td className="n">{e.mentioned.n}개 중 {e.mentioned.k}개</td>
              <td className="n">{pctRange(e.mentioned.low, e.mentioned.high)}</td>
              <td className="n">{e.recommended.k}개</td>
              <td className="n">{e.cited}개</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small" style={{ margin: 0 }}>질문 문구와 판정 규칙은 같고, 각 AI가 웹 검색을 답변당 최대 {searchMax ?? MEASUREMENT_SPEC.webSearchMaxUses}번까지 해요. 앱에서 직접 물을 때와는 다를 수 있어요. 직급 점수는 Claude 답변으로만 매겨요.</p>
    </div>
  );
}
