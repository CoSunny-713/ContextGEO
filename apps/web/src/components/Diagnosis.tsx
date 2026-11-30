import type { BrandDiagnosis, Diagnosis as D } from "../api";
import { BOTTLENECK, FUNNEL, brandLine, topStage } from "../lib/diagnose";

/** "어디서 막혔나": 답변마다 막힌 단계를 세어 가장 많이 막힌 곳과 할 일을 먼저 보여준다. */
export function DiagnosisSection({ d }: { d: D }) {
  const top = topStage(d);
  const fix = top ? BOTTLENECK[top.stage] : undefined;
  const excluded = d.stages.excluded + d.stages.unknown;
  return (
    <section className="stack" aria-labelledby="diag">
      <div className="stack-sm">
        <h2 className="t2" id="diag">어디서 막혔나</h2>
        <p className="sub" style={{ margin: 0 }}>
          {d.runs && d.runs > 1 ? `최근 ${d.runs}주 ` : ""}Claude 답변 {d.judged}개를 하나씩 따라가 봤어요{excluded > 0 ? ` (잘리거나 검색 오류인 ${excluded}개는 뺐어요)` : ""}.
        </p>
      </div>
      {fix && top && (
        <div className="act">
          <h3><span>{fix.title}</span><span>답변 {top.n}개</span></h3>
          <p className="small" style={{ margin: "0 0 8px" }}>{fix.why}</p>
          <ul className="tight">{fix.todo.map((x) => <li key={x}>{x}</li>)}</ul>
        </div>
      )}
      <ol className="funnel">
        {FUNNEL.map((f) => {
          const n = d.stages[f.stage];
          return (
            <li key={f.stage} data-top={f.stage === top?.stage || undefined} data-ok={f.stage === "recommended" || undefined}>
              <span>{f.label}</span>
              <span className="bv">{n}개</span>
              <i style={{ width: `${d.judged ? (n / d.judged) * 100 : 0}%` }} aria-hidden="true" />
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** "Claude는 이렇게 검색했어요": 실제 검색어와 결과에 잡힌 사이트 */
export function SearchSection({ d }: { d: D }) {
  if (d.searched === 0) return null;
  return (
    <section className="stack-sm" aria-labelledby="searched">
      <h2 className="t2" id="searched">Claude는 이렇게 검색했어요</h2>
      <p className="sub" style={{ margin: 0 }}>답변 {d.judged}개 중 {d.searched}개가 웹을 검색했어요. 이 말들이 우리 페이지 제목과 첫 문단에 있어야 결과에 잡혀요(추론).</p>
      <ul className="queries">
        {d.queries.map((q) => <li key={q.query}><span>“{q.query}”</span><span className="small">{q.count}번</span></li>)}
      </ul>
      {d.resultHosts.length > 0 && (
        <>
          <b style={{ marginTop: 8 }}>검색 결과에 자주 잡힌 사이트</b>
          <ul className="bars">
            {d.resultHosts.map((h) => (
              <li key={h.host} className={h.ours ? "us" : undefined}>
                <span className="mono-host">{h.host}{h.ours && " (우리 사이트)"}</span>
                <span className="bv">{h.count}번</span>
                <i style={{ width: `${(h.count / d.searched) * 100}%` }} aria-hidden="true" />
              </li>
            ))}
          </ul>
          {!d.resultHosts.some((h) => h.ours) && <p className="small" style={{ margin: 0 }}>우리 사이트는 검색 결과에 한 번도 없었어요.</p>}
        </>
      )}
    </section>
  );
}

/** "이름으로 물었을 때": 우리 사이트를 찾아 읽는지, 틀리게 말한 것은 무엇인지 */
export function BrandSection({ b, name }: { b: BrandDiagnosis; name: string }) {
  return (
    <section className="stack-sm" aria-labelledby="brand">
      <h2 className="t2" id="brand">이름으로 물었을 때</h2>
      <p style={{ margin: 0, fontWeight: 600 }}>{brandLine(b)}</p>
      <p className="small" style={{ margin: 0 }}>‘{name}’라는 이름으로 직접 물어 우리 사이트가 검색에 잡히는지 봤어요. 결과에 없으면 색인이나 이름 문제일 가능성이 커요(추론).</p>
      <ul className="line-list" style={{ listStyle: "none", padding: 0, margin: 0 }}>
        {b.answers.map((a) => (
          <li className="line-item" key={a.prompt}>
            <div>
              <div className="ti" style={{ fontSize: 15 }}>{a.prompt}</div>
              <div className="de">{a.truncated ? "답변이 잘려서 판단에서 뺐어요" : !a.searched ? "검색 없이 답함" : `검색어 ${a.queries.map((q) => `“${q}”`).join(", ")}`}</div>
            </div>
            <span className={a.ownInResults ? "pt" : "chip"}>{a.ownCited ? "인용됨" : a.ownInResults ? "결과에 있음" : "결과에 없음"}</span>
          </li>
        ))}
      </ul>
      {b.claims.total > 0 && (
        b.claims.wrong === 0
          ? <p style={{ margin: 0 }}>등록한 사실 {b.claims.total}개를 모두 맞게 말했어요.</p>
          : (
            <div className="stack-sm">
              <b>AI가 틀리게 말한 것 {b.claims.wrong}건 (사실 {b.claims.total}개 중)</b>
              {b.claims.wrongQuotes.map((w, i) => <blockquote className="quote" key={i}><p>“{w.quote}”</p><cite>{FIELD[w.field] ?? w.field} · 답변 원문 그대로</cite></blockquote>)}
            </div>
          )
      )}
    </section>
  );
}

const FIELD: Record<string, string> = { price: "가격", target: "대상", feature: "기능" };
