import { useEffect, useState } from "react";
import { api, explainError, type Report as R } from "../api";
import { AnswerText } from "../AnswerText";
import { OrderCard, type OrderData } from "../components/OrderCard";
import { Bands, CheckRow, DocHead, RangeBar } from "../components/Paper";
import { causes, docsItemPoints, immediateGain, pct, tasks } from "../lib/advice";
import { manageStore } from "../lib/manage";
import { Link } from "../router";

const NICK: Record<string, string> = { discovery: "인맥 넓은", recommendation: "에이스", citation: "자료 잘 챙기는", accuracy: "꼼꼼한" };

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

  if (error) return <><DocHead left="인사 평가표" right={domain} /><p className="alert" role="alert">{error}</p><Link to="/">서류 전형부터 받기</Link></>;
  if (!data) return <p className="small" aria-live="polite">불러오는 중…</p>;

  const s = data.score;
  const who = data.name ?? domain;
  const per = docsItemPoints(s?.accuracyUnverified ?? true);
  const owner = manageStore.get(domain);

  return (
    <>
      <DocHead left="인사 평가표" right={data.measuredAt ? `${data.measuredAt.slice(0, 10)} · 응답 ${s?.sampleSize ?? 0}개 기준` : domain} />
      {!data.registered && (
        <>
          <h1 className="t1">{domain}</h1>
          <p className="sub">아직 등록되지 않은 회사라 AI 평가는 없습니다. 등록하면 이 카테고리의 이번 주 AI 답변에서 회사를 찾아 점수를 매깁니다.</p>
          <Link to={`/claim?domain=${encodeURIComponent(domain)}`} className="btn" >우리 회사로 등록하기</Link>
        </>
      )}

      {s && (
        <section aria-labelledby="score-title">
          <h1 className="t1" id="score-title">
            {Math.round(s.total)}점 · {s.title}
            {s.badge && <span className="edge">{s.badge}</span>}
          </h1>
          <p className="sub">
            {Math.round(s.range.low) === Math.round(s.range.high) ? "" : `총점 범위 ${Math.round(s.range.low)}~${Math.round(s.range.high)}. `}직급은 범위가 기준을 확실히 넘을 때만 바뀝니다.
            {s.accuracyUnverified && " 정확도는 아직 미확인이라 나머지 항목으로 100점을 환산했습니다."}
          </p>
          <RangeBar low={s.range.low} high={s.range.high} value={s.total} label={`${Math.round(s.total)}점, 범위 ${Math.round(s.range.low)}에서 ${Math.round(s.range.high)}`} />
          <Bands current={s.rankName} />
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
          {immediateGain(s, data.screening) > 0 && (
            <div className="delta">
              <b>오늘 바로 올릴 수 있는 점수 +{immediateGain(s, data.screening).toFixed(1)}</b>
              <br />서류 항목을 고치고 다시 검사하면 바로 반영됩니다. 나머지 항목은 다음 월요일 측정에서 바뀝니다.
            </div>
          )}
        </section>
      )}

      {data.prompts && data.prompts.length > 0 && s && (
        <section aria-labelledby="rec-title">
          <h2 className="t2" id="rec-title">AI가 우리를 추천했나</h2>
          <div className="hero">
            <span className="big">{s.metrics.discovery.k}<small>/{s.metrics.discovery.n}</small></span>
            <span className="small">AI 답변 {s.metrics.discovery.n}개 중 {s.metrics.discovery.k}개에 등장 ({pct(s.metrics.discovery.rate)})<br />범위 약 {pct(s.metrics.discovery.interval.low)}~{pct(s.metrics.discovery.interval.high)} · 응답이 쌓이면 좁아집니다</span>
          </div>
          <RangeBar low={s.metrics.discovery.interval.low * 100} high={s.metrics.discovery.interval.high * 100} value={s.metrics.discovery.rate * 100} label="등장 비율과 범위" />
          <table className="ev">
            <thead><tr><th>질문 (이번 주)</th><th className="n">등장</th><th className="n">추천</th></tr></thead>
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
          <p className="small">등장 = 이름이 나옴 · 추천 = 추천 목록 안에 들어감. 순서는 매번 바뀌어 순위는 매기지 않습니다.</p>
          {(data.answers ?? []).slice(0, 5).map((a, i) => (
            <details key={i}>
              <summary>AI 답변 원문 {i + 1} · {a.mentioned ? "등장" : "미등장"}{a.recommended ? " · 추천" : ""}</summary>
              <p className="small">질문: {a.prompt}</p>
              <AnswerText text={a.text} citations={a.citations} />
            </details>
          ))}
        </section>
      )}

      {data.registered && !s && <p className="notice">이 카테고리의 첫 측정이 아직 없습니다. 매주 월요일 03시(KST)에 측정합니다.</p>}

      <section aria-labelledby="why-title">
        <h2 className="t2" id="why-title">사유서</h2>
        {causes(s, data.screening).map((c) => (
          <div className="cz" key={c.title}>
            <b>{c.title}</b>
            <em className={c.bad ? "bad" : undefined}>{c.status}</em>
            <span className="small" style={{ gridColumn: "1 / -1" }}>{c.evidence}</span>
          </div>
        ))}
      </section>

      {tasks(s, data.screening).length > 0 && (
        <section aria-labelledby="todo-title">
          <h2 className="t2" id="todo-title">이번 주 할 일</h2>
          <p className="small">근거 → 할 일 → 언제 무엇으로 확인하는지. 효과는 약속이 아니라 확인 방법입니다.</p>
          {tasks(s, data.screening).map((t, i) => (
            <div className="act" key={t.title}>
              <h3><span>{i + 1}. {t.title}</span><span>{t.when}</span></h3>
              <dl>
                <dt>근거</dt><dd>{t.evidence}</dd>
                <dt>할 일</dt><dd><ul style={{ margin: 0, paddingLeft: 18 }}>{t.todo.map((x) => <li key={x}>{x}</li>)}</ul></dd>
                <dt>확인</dt><dd>{t.verify}</dd>
              </dl>
            </div>
          ))}
          {owner ? <Link to={`/manage?domain=${encodeURIComponent(domain)}`} className="btn">고쳤어요, 서류 다시 검사</Link>
            : <Link to={`/claim?domain=${encodeURIComponent(domain)}`} className="btn line">소유 확인하고 다시 검사·정확도 받기</Link>}
        </section>
      )}

      {data.screening && (
        <details>
          <summary>서류 전형 {data.screening.passed}/6 자세히</summary>
          {data.screening.checks.map((c) => <CheckRow key={c.id} check={c} gain={c.id === "listed_on_cited_sites" ? undefined : `+${per.toFixed(1)}점`} />)}
        </details>
      )}

      {data.registered && (
        <section aria-labelledby="card-title">
          <h2 className="t2" id="card-title">발령장</h2>
          <OrderCard data={orderFor(data, who)} />
        </section>
      )}
      <p className="small" style={{ marginTop: 16 }}>{data.label} · 모델 {data.model ?? "-"} · <Link to="/method">측정 방법</Link></p>
    </>
  );
}

/** 별명: 원래 기준은 "카테고리 안 백분위"(판정기준 v2). 카테고리 비교 데이터가 쌓이기 전까지는 지표 달성률로 대신한다. */
function orderFor(d: R, who: string): OrderData {
  const s = d.score;
  const date = (d.measuredAt ?? s?.computedAt ?? "").slice(0, 10);
  const dept = d.category?.name ?? "-";
  if (!s || s.metrics.discovery.k === 0) {
    const passed = d.screening?.passed ?? s?.metrics.docs.k ?? 0;
    return { heading: "서류 전형", company: who, dept, rank: `서류 ${passed}/6`, sealTop: "심사중",
      rows: [["결과", `서류 ${passed}/6`], ["상태", "AI 답변에서 아직 안 보임"], ["다음", passed >= 6 ? "인턴 발령 대기" : `${6 - passed}개 더 통과하면 인턴 발령 대기`]],
      footer: `Claude 웹 검색 API 기준 · ${date}` };
  }
  const m = s.metrics;
  const pctl: [string, number][] = [["discovery", m.discovery.points / m.discovery.maxPoints], ["recommendation", m.recommendation.points / m.recommendation.maxPoints], ["citation", m.citation.points / m.citation.maxPoints]];
  if (!m.accuracy.pending) pctl.push(["accuracy", m.accuracy.points / m.accuracy.maxPoints]);
  pctl.sort((a, b) => b[1] - a[1]);
  const nick = NICK[pctl[0]![0]] ?? "";
  const weakest = { discovery: "발견도", recommendation: "추천도", citation: "인용도", accuracy: "정확도" }[pctl[pctl.length - 1]![0]] ?? "";
  return { heading: "발 령", company: who, dept, rank: `${nick} ${s.rankName}`, sealTop: s.rankName ?? "",
    rows: [["직급", `${nick} ${s.rankName}`], ["점수", `${Math.round(s.total)}점 (${Math.round(s.range.low)}~${Math.round(s.range.high)})${s.badge ? ` · ${s.badge}` : ""}`], ["승진 과제", weakest]],
    footer: `AI 답변 ${s.sampleSize}개 기준 · Claude 웹 검색 API · ${date}` };
}
