import { useEffect, useMemo, useState } from "react";
import { api, explainError, type Report as R } from "../api";
import { AnswerText } from "../AnswerText";
import { Bands, CheckRow, DocHead } from "../components/Paper";
import { ShareCard } from "../components/ShareCard";
import { docsItemPoints, immediateGain, tasks } from "../lib/advice";
import { ladderSteps } from "../lib/ladder";
import { manageStore } from "../lib/manage";
import { cardFor, headline } from "../lib/share";
import { Link } from "../router";

export function Report({ domain }: { domain: string }) {
  const [data, setData] = useState<R | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    api.report(domain).then((d) => alive && setData(d)).catch((e) => alive && setError(explainError(e)));
    return () => {
      alive = false;
    };
  }, [domain]);
  const who = data?.name ?? domain;
  const card = useMemo(() => (data ? cardFor(data, who) : null), [data, who]);

  if (error) return <><DocHead left="AI 인사 평가" right={domain} /><p className="alert" role="alert">{error}</p><Link to="/">서류 전형부터 받기</Link></>;
  if (!data) return <p className="small" aria-live="polite">불러오는 중…</p>;

  const s = data.score;
  const ins = data.insights ?? null;
  const per = docsItemPoints(s?.accuracyUnverified ?? true);
  const owner = manageStore.get(domain);
  const todo = tasks(s, data.screening, ins);
  const { steps, focus } = ladderSteps(data);
  const latestRuns = (data.prompts ?? []).flatMap((p) => p.runs);
  const ourReco = latestRuns.filter((r) => r.recommended).length;
  const gain = immediateGain(s, data.screening);

  return (
    <>
      <DocHead left={`AI 인사 평가 · ${data.category?.name ?? "카테고리 미정"}`} right={data.measuredAt ? `${data.measuredAt.slice(0, 10)} 측정` : domain} />

      {!data.registered && (
        <>
          <h1 className="t1">{domain}</h1>
          <p className="sub">아직 등록되지 않은 회사라 AI 평가는 없습니다. 등록하면 이 카테고리의 이번 주 AI 답변에서 회사를 찾아 점수를 매깁니다.</p>
          <Link to={`/claim?domain=${encodeURIComponent(domain)}`} className="btn">우리 회사로 등록하기</Link>
        </>
      )}
      {data.registered && !s && <p className="notice">이 카테고리의 첫 측정이 아직 없습니다. 매주 월요일 03시(KST)에 측정합니다.</p>}

      {s && (
        <section aria-labelledby="headline">
          <h1 className="t1 lead" id="headline">{headline(data, who)}</h1>
          <p className="sub">
            질문 예: ‘{data.prompts?.[0]?.prompt ?? "-"}’ 외 {Math.max(0, (data.prompts?.length ?? 1) - 1)}개, 같은 질문을 4번씩. 순서는 매번 바뀌어 순위는 매기지 않습니다.
          </p>
          {ins?.quote && (
            <blockquote className="quote">
              <p>“{ins.quote.sentence}”</p>
              <cite>AI 답변에서 그대로 · 질문 ‘{ins.quote.prompt}’</cite>
            </blockquote>
          )}
          <div className="rank">
            <div>
              <span className="rank-name">{s.title}</span>
              <span className="rank-score">{Math.round(s.total)}점{Math.round(s.range.low) !== Math.round(s.range.high) && <small>범위 {Math.round(s.range.low)}~{Math.round(s.range.high)}</small>}</span>
              {s.badge && <span className="edge">{s.badge}</span>}
            </div>
            {s.pointsToPromotion !== null && s.pointsToPromotion > 0 && <span className="small">승진까지 {s.pointsToPromotion.toFixed(1)}점</span>}
          </div>
          <Bands current={s.rankName} />
          {card && <ShareCard data={card} />}
        </section>
      )}

      {ins && s && (
        <section aria-labelledby="rivals">
          <h2 className="t2" id="rivals">AI가 이 질문들에 추천한 곳</h2>
          <p className="small">이번 주 답변 {ins.judged}개 중 추천 목록에 든 횟수. 우리 회사 줄을 함께 표시합니다.</p>
          <ul className="bars">
            {[...ins.alsoRecommended.map((x) => ({ ...x, us: false })), { name: who, count: ourReco, us: true }]
              .sort((a, b) => b.count - a.count)
              .map((x) => (
                <li key={`${x.us}-${x.name}`} className={x.us ? "us" : undefined}>
                  <span className="bn">{x.name}{x.us && " (우리)"}</span>
                  <span className="bv">{x.count}번</span>
                  <i style={{ width: `${ins.judged ? (x.count / ins.judged) * 100 : 0}%` }} aria-hidden="true" />
                </li>
              ))}
          </ul>
        </section>
      )}

      {ins && ins.citedSites.length > 0 && (
        <section aria-labelledby="sites">
          <h2 className="t2" id="sites">AI가 답하면서 읽은 사이트</h2>
          <p className="small">인용이 있는 답변 {ins.withCitations}개 중 그 사이트를 인용한 답변 수. AI는 이 페이지들을 읽고 위 추천을 만들었습니다.</p>
          <ul className="bars">
            {ins.citedSites.map((x) => (
              <li key={x.host} className={x.ours ? "us" : undefined}>
                <span className="bn mono-host">{x.host}{x.ours && " (우리 사이트)"}</span>
                <span className="bv">{x.count}개</span>
                <i style={{ width: `${ins.withCitations ? (x.count / ins.withCitations) * 100 : 0}%` }} aria-hidden="true" />
              </li>
            ))}
          </ul>
          <p className="small">여기에 우리 서비스가 소개되는 것이 가장 직접적인 경로라고 봅니다 (추론. 근거는 아래 할 일의 출처).</p>
        </section>
      )}

      {data.registered && (
        <section aria-labelledby="ladder">
          <h2 className="t2" id="ladder">AI에게 발견되는 단계</h2>
          <ol className="ladder">
            {steps.map((st) => (
              <li key={st.no} data-state={st.state} data-focus={st.no === focus || undefined}>
                <span className="lno">{st.no}</span>
                <div>
                  <b>{st.title}</b>
                  <span className="small"> · {st.how}</span>
                  <div className="lst">{st.status}</div>
                </div>
                {st.no === focus && <em>지금 여기</em>}
              </li>
            ))}
          </ol>
          <p className="small">단계 구분은 파일럿 측정 뒤 확정합니다. 점수는 지금 기준(판정기준 v3)으로 계산합니다.</p>
        </section>
      )}

      {todo.length > 0 && (
        <section aria-labelledby="todo-title">
          <h2 className="t2" id="todo-title">이번 주 할 일</h2>
          {gain > 0 && <p className="delta"><b>오늘 바로 올릴 수 있는 점수 +{gain.toFixed(1)}</b> · 서류 항목은 고치고 다시 검사하면 바로 반영됩니다.</p>}
          {todo.map((t, i) => (
            <div className="act" key={t.title}>
              <h3><span>{i + 1}. {t.title}</span><span>{t.when}</span></h3>
              <dl>
                <dt>근거</dt><dd>{t.evidence}</dd>
                <dt>할 일</dt><dd><ul className="tight">{t.todo.map((x) => <li key={x}>{x}</li>)}</ul></dd>
                <dt>확인</dt><dd>{t.verify}</dd>
                {t.basis && (
                  <>
                    <dt>왜</dt>
                    <dd><span className="grade" title="A 대규모 데이터·규칙 / B 업체 사례 / C 추론">근거 {t.basis.strength}</span> {t.basis.url ? <a href={t.basis.url} target="_blank" rel="noopener noreferrer nofollow">{t.basis.label}</a> : t.basis.label}</dd>
                  </>
                )}
              </dl>
            </div>
          ))}
          {owner ? <Link to={`/manage?domain=${encodeURIComponent(domain)}`} className="btn">고쳤어요, 서류 다시 검사</Link>
            : <Link to={`/claim?domain=${encodeURIComponent(domain)}`} className="btn line">소유 확인하고 다시 검사·정확도 받기</Link>}
        </section>
      )}

      <section aria-labelledby="detail">
        <h2 className="t2" id="detail">근거 자료</h2>
        {s && (
          <details>
            <summary>점수 계산 {s.total.toFixed(1)} / 100</summary>
            <table className="ev">
              <thead><tr><th>항목</th><th className="n">근거</th><th className="n">점수</th></tr></thead>
              <tbody>
                <tr><td>서류</td><td className="n">{s.metrics.docs.k}/6</td><td className="n"><b>{s.metrics.docs.points.toFixed(1)} / 10</b></td></tr>
                <tr><td>발견도</td><td className="n">{s.metrics.discovery.n}번 중 {s.metrics.discovery.k}번</td><td className="n"><b>{s.metrics.discovery.points.toFixed(1)} / 30</b></td></tr>
                <tr><td>추천도</td><td className="n">{s.metrics.recommendation.n}번 중 {s.metrics.recommendation.k}번</td><td className="n"><b>{s.metrics.recommendation.points.toFixed(1)} / 20</b></td></tr>
                <tr><td>정확도</td><td className="n">{s.metrics.accuracy.pending ? "미확인" : `${s.metrics.accuracy.n}건 중 ${s.metrics.accuracy.k}건`}</td><td className="n"><b>{s.metrics.accuracy.pending ? "환산 제외" : `${s.metrics.accuracy.points.toFixed(1)} / 25`}</b></td></tr>
                <tr><td>인용도</td><td className="n">{s.metrics.citation.n}건 중 {s.metrics.citation.k}건</td><td className="n"><b>{s.metrics.citation.points.toFixed(1)} / 15</b></td></tr>
                <tr><td><b>합계</b></td><td className="n">{s.accuracyUnverified ? "75점 → 100점 환산" : ""}</td><td className="n"><b>{s.total.toFixed(1)} / 100</b></td></tr>
              </tbody>
            </table>
            <p className="small">직급은 점수 범위가 기준을 확실히 넘을 때만 바뀝니다.{s.accuracyUnverified && " 정확도는 아직 미확인이라 나머지 항목으로 100점을 환산했습니다."}</p>
          </details>
        )}
        {data.prompts && data.prompts.length > 0 && (
          <details>
            <summary>질문별 등장·추천 (이번 주)</summary>
            <table className="ev">
              <thead><tr><th>질문</th><th className="n">등장</th><th className="n">추천</th></tr></thead>
              <tbody>
                {data.prompts.map((p) => (
                  <tr key={p.prompt}>
                    <td>{p.prompt}</td>
                    <td className="n runs" aria-label={`${p.runs.length}번 중 ${p.runs.filter((r) => r.mentioned).length}번 등장`}>{p.runs.map((r) => (r.mentioned ? "●" : "○")).join("")}</td>
                    <td className="n runs" aria-label={`${p.runs.length}번 중 ${p.runs.filter((r) => r.recommended).length}번 추천`}>{p.runs.map((r) => (r.recommended ? "●" : "○")).join("")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        )}
        {(data.answers ?? []).length > 0 && (
          <details>
            <summary>AI 답변 원문 {Math.min(5, data.answers!.length)}개</summary>
            {data.answers!.slice(0, 5).map((a, i) => (
              <div key={i}>
                <p className="small">질문: {a.prompt} · {a.mentioned ? "등장" : "미등장"}{a.recommended ? " · 추천" : ""}</p>
                <AnswerText text={a.text} citations={a.citations} />
              </div>
            ))}
          </details>
        )}
        {data.screening && (
          <details>
            <summary>서류 전형 {data.screening.passed}/6</summary>
            {data.screening.checks.map((c) => <CheckRow key={c.id} check={c} gain={c.id === "listed_on_cited_sites" ? undefined : `+${per.toFixed(1)}점`} />)}
          </details>
        )}
      </section>
      <p className="small" style={{ marginTop: 16 }}>{data.label} · 모델 {data.model ?? "-"} · <Link to="/method">측정 방법</Link></p>
    </>
  );
}
