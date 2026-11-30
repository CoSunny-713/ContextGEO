import { useCallback, useEffect, useMemo, useState } from "react";
import { api, explainError, type HistoryPoint, type Report as R } from "../api";
import { AnswerText } from "../AnswerText";
import { Breakable, Character, initialOf } from "../components/Character";
import { BrandSection, DiagnosisSection, SearchSection } from "../components/Diagnosis";
import { CheckRow, Seal } from "../components/Paper";
import { InlineVerify } from "../components/InlineVerify";
import { ShareCard, type CardExtra } from "../components/ShareCard";
import { CHECK_LABEL, docsItemPoints, immediateFails, immediateGain, isScored, tasks } from "../lib/advice";
import { changeLine, weekCounts } from "../lib/diagnose";
import { ladderSteps } from "../lib/ladder";
import { manageStore } from "../lib/manage";
import { revealStore } from "../lib/reveal";
import { RANK_ORDER, viewOf } from "../lib/view";
import { Link } from "../router";

/**
 * 결과 화면 (예상도 "직급 공개" + "재방문: 이번 주 직급").
 * 처음 보는 결과면 도장이 찍히며 "○○는 인턴이에요", 다시 오면 "이번 주는 ○○이에요" + 지난주 대비 + 기록.
 */
export function Report({ domain }: { domain: string }) {
  const [data, setData] = useState<R | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reveal] = useState(() => revealStore.consume(domain));
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    let alive = true;
    api.report(domain).then((d) => alive && setData(d)).catch((e) => alive && setError(explainError(e)));
    return () => {
      alive = false;
    };
  }, [domain, tick]);
  // 소유 확인 직후: 이름 진단(질문 3개 + 판정)이 끝날 때까지 5초마다 다시 읽는다. 최대 3분.
  const waitingBrand = !!data?.verified && !data.brand && !!manageStore.get(domain);
  const [polls, setPolls] = useState(0);
  useEffect(() => {
    if (!waitingBrand || polls >= 36) return;
    const id = window.setTimeout(() => { setPolls((n) => n + 1); reload(); }, 5000);
    return () => window.clearTimeout(id);
  }, [waitingBrand, polls, reload]);
  const who = data?.name ?? domain;
  const view = useMemo(() => (data ? viewOf(data, who) : null), [data, who]);
  const extra = useMemo<CardExtra>(() => ({
    dept: data?.category?.name ?? null,
    date: (data?.measuredAt ?? data?.score?.computedAt ?? new Date().toISOString()).slice(0, 10),
    quote: data?.insights?.quote?.sentence ?? null,
    prompts: data?.basis?.prompts,
    answers: data?.basis?.answers,
  }), [data]);

  if (error) {
    return (
      <>
        <h1 className="t1">{domain}</h1>
        <p className="alert" role="alert">{error}</p>
        <Link to="/" className="btn">첫 화면에서 기본기 점검 받기</Link>
      </>
    );
  }
  if (!data) return <p className="small" aria-live="polite">불러오는 중…</p>;
  const basisLine = basisText(data);
  if (!view) {
    // 카테고리 측정이 아직 없는 회사: 이름 진단(브랜드 질문)과 기본기만으로 먼저 보여준다.
    return (
      <>
        <h1 className="t1">{data.brand ? `${who}\n이름으로 물어봤어요` : waitingBrand ? `${who}\n이름으로 묻는 중이에요` : `${who}\n첫 측정을 기다리고 있어요`}</h1>
        <p className="basis">{basisLine}</p>
        {data.brand && <BrandSection b={data.brand} name={who} />}
        {waitingBrand && <BrandWaiting gaveUp={polls >= 36} />}
        {!data.verified && !manageStore.get(domain) && <InlineVerify domain={domain} onVerified={reload} />}
        {immediateFails(data.screening).length > 0 && (
          <section className="stack-sm" aria-labelledby="fix-first">
            <h2 className="t2" id="fix-first">사이트에서 먼저 고칠 것</h2>
            <div className="line-list">
              {immediateFails(data.screening).map((c) => (
                <div className="line-item" key={c.id}>
                  <div><div className="ti">{CHECK_LABEL[c.id].fail}</div><div className="de">{c.detail} · 할 일: {CHECK_LABEL[c.id].fix[0]}</div></div>
                </div>
              ))}
            </div>
          </section>
        )}
        <p className="sub">{data.category ? "업종 공통 질문은 매주 월요일부터 일주일에 나눠 묻고, 끝나면 직급을 매겨요." : "업종을 고르면 업종 공통 질문으로 AI가 우리를 추천하는지도 매주 재요."}</p>
      </>
    );
  }

  const s = data.score;
  const ins = data.insights ?? null;
  const per = docsItemPoints();
  const owner = manageStore.get(domain);
  const todo = tasks(s, data.screening, ins);
  const nowTasks = todo.filter((t) => t.when === "즉시 반영");
  const laterTasks = todo.filter((t) => t.when !== "즉시 반영");
  const fails = immediateFails(data.screening);
  const gain = immediateGain(data.screening);
  const scoredCount = (data.screening?.checks ?? []).filter((c) => isScored(c.id)).length;
  const { steps, focus } = ladderSteps(data);
  const returning = !reveal && data.registered && !!s;
  const latestRuns = (data.prompts ?? []).flatMap((p) => p.runs);
  const ourReco = latestRuns.filter((r) => r.recommended).length;
  const history = data.history ?? [];
  const initial = initialOf(who);
  const fixHref = owner ? `/manage?domain=${encodeURIComponent(domain)}` : `/claim?domain=${encodeURIComponent(domain)}`;

  return (
    <>
      {returning && (
        <div className="card-box" style={{ padding: 20 }}>
          <div className="stack-sm" style={{ flex: 1 }}>
            <p className="small" style={{ margin: 0 }}>{extra.date} 측정 결과</p>
            <h1 className="t1">{view.returnTitle}</h1>
            <p className="small" style={{ margin: 0 }}>{view.delta ?? `${view.total.toFixed(1)}점. 지난주 기록이 쌓이면 비교해 드려요.`}</p>
          </div>
          <Seal top={view.delta?.includes("올랐") ? "승진" : view.rankName} inline anim />
        </div>
      )}

      <div className="card-box">
        <div className="avatar"><Character rank={view.rank} initial={initial} label={`${view.rankName} ${who}`} /></div>
        <dl className="kv" style={{ margin: 0 }}>
          <div><dt>이름</dt><dd><Breakable text={who} />{!data.registered && <> <span className="chip">등록 전</span></>}</dd></div>
          <div><dt>직급</dt><dd>{view.rankName}</dd></div>
          <div><dt>점수</dt><dd>{view.total.toFixed(1)}점</dd></div>
          {returning && history.length > 1 && <div><dt>시작</dt><dd>{history[0]!.date}</dd></div>}
        </dl>
        {!returning && <Seal top={view.rankName} anim={reveal} />}
      </div>

      {!returning && (
        <div className="stack-sm">
          <h1 className="t1">{view.title}</h1>
          <p className="sub">{view.line}</p>
        </div>
      )}
      <p className="basis">{basisLine}</p>

      {data.diagnosis && <DiagnosisSection d={data.diagnosis} />}
      {data.diagnosis && <SearchSection d={data.diagnosis} />}
      {data.brand && <BrandSection b={data.brand} name={who} />}
      {waitingBrand && <BrandWaiting gaveUp={polls >= 36} />}
      {!data.verified && !owner && <InlineVerify domain={domain} onVerified={reload} />}

      <div className="panel">
        <div className="row">
          <b style={{ fontSize: 17 }}>{view.next ? `${view.next.name}까지 ${view.next.points.toFixed(1)}점` : "가장 높은 직급이에요"}</b>
          <span className="small">{view.total.toFixed(1)} / 100</span>
        </div>
        <div className="bar" role="img" aria-label={`100점 중 ${view.total.toFixed(1)}점`}><i style={{ width: `${Math.min(100, view.total)}%` }} /></div>
        <div className="ranks">{RANK_ORDER.map((r) => (r.id === view.rank ? <b key={r.id}>{r.name}</b> : <span key={r.id}>{r.name}</span>))}</div>
      </div>

      {ins?.quote && (
        <blockquote className="quote">
          <p>“{ins.quote.sentence}”</p>
          <cite>AI 답변에서 그대로 · 질문 ‘{ins.quote.prompt}’</cite>
        </blockquote>
      )}

      <div className="btns">
        <ShareCard view={view} initial={initial} extra={extra} />
      </div>

      {data.weekly?.thisWeek && (
        <section className="stack-sm" aria-labelledby="week">
          <h2 className="t2" id="week">지난주와 비교</h2>
          <p className="sub" style={{ margin: 0 }}>
            {changeLine(data.weekly.change, data.weekly.lastWeek)}
            {s && s.metrics.docs.k >= s.metrics.docs.n ? " 기본기는 다 채워서 이제 매주 측정에서만 올라요." : ""}
          </p>
        </section>
      )}

      {history.length > 1 && <History points={history} />}

      {(fails.length > 0 || !data.screening) && (
        <section className="stack-sm" aria-labelledby="today">
          <div className="row">
            <h2 className="t2" id="today">오늘 올릴 수 있는 점수</h2>
            {gain > 0 && <b className="brand" style={{ fontSize: 17 }}>+{gain.toFixed(1)}</b>}
          </div>
          <p className="sub" style={{ margin: 0 }}>{fails.length > 0 ? `사이트 ${fails.length}군데만 고치면 바로 올라요.` : "기본기 점검 기록이 없어요. 첫 화면에서 받아 주세요."}</p>
          <div className="line-list">
            {fails.map((c) => (
              <div className="line-item" key={c.id}>
                <div>
                  <div className="ti">{CHECK_LABEL[c.id].fail}</div>
                  <div className="de">{c.detail} · 할 일: {CHECK_LABEL[c.id].fix[0]}</div>
                </div>
                <span className="pt">+{per.toFixed(1)}</span>
              </div>
            ))}
          </div>
          {fails.length > 0 && <Link to={fixHref} className="btn" >{data.registered ? "고쳤어요, 다시 봐주세요" : "등록하고 고친 뒤 다시 보기"}</Link>}
          {nowTasks.some((t) => t.basis) && <p className="small" style={{ margin: 0 }}>근거: {[...new Set(nowTasks.map((t) => t.basis?.label).filter(Boolean))].join(" / ")}</p>}
        </section>
      )}

      <section className="stack" aria-labelledby="monday">
        <div className="stack-sm">
          <h2 className="t2" id="monday">다음 측정에서 오르는 점수</h2>
          <p className="sub" style={{ margin: 0 }}>AI 답변에 이름이 나오기 시작하면 올라요. 매주 일주일에 나눠 다시 물어요.</p>
        </div>
        {laterTasks.map((t) => (
          <div className="act" key={t.title}>
            <h3><span>{t.title}</span><span>{t.when}</span></h3>
            <dl>
              <dt>근거</dt><dd>{t.evidence}</dd>
              <dt>할 일</dt><dd><ul className="tight">{t.todo.map((x) => <li key={x}>{x}</li>)}</ul></dd>
              <dt>확인</dt><dd>{t.verify}</dd>
              {t.basis && (
                <>
                  <dt>왜</dt>
                  <dd><span className="grade" title="A 대규모 데이터·규칙 / B 업체 사례 / C 추론">근거 {t.basis.strength}</span>{t.basis.url ? <a href={t.basis.url} target="_blank" rel="noopener noreferrer nofollow">{t.basis.label}</a> : t.basis.label}</dd>
                </>
              )}
            </dl>
          </div>
        ))}
        {ins && s && (
          <div className="stack-sm">
            <b>AI가 이 질문들에 추천한 곳</b>
            <span className="small">이번 주 답변 {ins.judged}개 중 추천 목록에 든 횟수. 순위가 아니에요.</span>
            <ul className="bars">
              {[...ins.alsoRecommended.map((x) => ({ ...x, us: false })), { name: who, count: ourReco, us: true }]
                .sort((a, b) => b.count - a.count)
                .map((x) => (
                  <li key={`${x.us}-${x.name}`} className={x.us ? "us" : undefined}>
                    <span>{x.name}{x.us && " (우리)"}</span>
                    <span className="bv">{x.count}번</span>
                    <i style={{ width: `${ins.judged ? (x.count / ins.judged) * 100 : 0}%` }} aria-hidden="true" />
                  </li>
                ))}
            </ul>
          </div>
        )}
        {ins && ins.citedSites.length > 0 && (
          <div className="stack-sm">
            <b>AI가 답하면서 읽은 사이트</b>
            <span className="small">인용이 있는 답변 {ins.withCitations}개 중 그 사이트를 인용한 답변 수. 여기에 소개되는 게 가장 직접적인 길이라고 봐요(추론).</span>
            <ul className="bars">
              {ins.citedSites.map((x) => (
                <li key={x.host} className={x.ours ? "us" : undefined}>
                  <span className="mono-host">{x.host}{x.ours && " (우리 사이트)"}</span>
                  <span className="bv">{x.count}개</span>
                  <i style={{ width: `${ins.withCitations ? (x.count / ins.withCitations) * 100 : 0}%` }} aria-hidden="true" />
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <div className="panel" aria-labelledby="promo">
        <div className="row">
          <h2 className="t2" id="promo" style={{ margin: 0 }}>승진하려면</h2>
          <span className="chip warn">기준 만드는 중</span>
        </div>
        <ol className="ladder">
          {steps.map((st) => (
            <li key={st.no} data-state={st.state} data-focus={st.no === focus || undefined}>
              <span className="lno">{st.no}</span>
              <span><b>{st.title}</b><span className="lst">{st.status}</span></span>
            </li>
          ))}
        </ol>
      </div>

      <section aria-labelledby="detail">
        <h2 className="t2" id="detail">근거 자료</h2>
        {s && (
          <details>
            <summary>점수 계산 {s.total.toFixed(1)} / 100</summary>
            <table className="ev">
              <thead><tr><th>항목</th><th className="n">근거</th><th className="n">점수</th></tr></thead>
              <tbody>
                <tr><td>기본기</td><td className="n">{s.metrics.docs.k}/{s.metrics.docs.n}</td><td className="n"><b>{s.metrics.docs.points.toFixed(1)} / {s.metrics.docs.maxPoints}</b></td></tr>
                <tr><td>발견도</td><td className="n">{s.metrics.discovery.n}번 중 {s.metrics.discovery.k}번</td><td className="n"><b>{s.metrics.discovery.points.toFixed(1)} / {s.metrics.discovery.maxPoints}</b></td></tr>
                <tr><td>추천도</td><td className="n">{s.metrics.recommendation.n}번 중 {s.metrics.recommendation.k}번</td><td className="n"><b>{s.metrics.recommendation.points.toFixed(1)} / {s.metrics.recommendation.maxPoints}</b></td></tr>
                <tr><td>인용도</td><td className="n">{s.metrics.citation.n}건 중 {s.metrics.citation.k}건</td><td className="n"><b>{s.metrics.citation.points.toFixed(1)} / {s.metrics.citation.maxPoints}</b></td></tr>
                <tr><td><b>합계</b></td><td className="n" /><td className="n"><b>{s.total.toFixed(1)} / 100</b></td></tr>
              </tbody>
            </table>
            <p className="small">점수 범위 {Math.round(s.range.low)}~{Math.round(s.range.high)}. 같은 질문을 반복한 답변끼리 비슷하게 나오는 정도까지 넣어 넓게 잡았어요. 직급은 범위가 기준을 확실히 넘을 때만 바뀌어요. 정확도는 총점에 넣지 않고 따로 보여줘요{s.accuracyUnverified ? " (아직 판정 전)" : `: AI가 틀리게 말한 것 ${s.metrics.accuracy.n - s.metrics.accuracy.k}건, 사실 ${s.metrics.accuracy.n}개 중`}.</p>
          </details>
        )}
        {data.prompts && data.prompts.length > 0 && (
          <details>
            <summary>질문별 등장·추천 (이번 주)</summary>
            {weekCounts(data.weekly?.thisWeek ?? null, data.weekly?.lastWeek ?? null) && <p className="small">주별 등장: {weekCounts(data.weekly?.thisWeek ?? null, data.weekly?.lastWeek ?? null)}. 점수와 진단은 최근 측정을 합친 답변으로 매겨요.</p>}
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
                <p className="small">질문: {a.prompt} · {a.usable === false ? "판단에서 뺌(잘림·검색 오류)" : a.mentioned ? "등장" : "미등장"}{a.recommended ? " · 추천" : ""}{a.queries && a.queries.length > 0 ? ` · 검색어 ${a.queries.map((q) => `“${q}”`).join(", ")}` : ""}</p>
                <AnswerText text={a.text} citations={a.citations} />
              </div>
            ))}
          </details>
        )}
        {data.screening && (
          <details>
            <summary>기본기 {data.screening.passed}/{scoredCount || 4} · 참고 {(data.screening.checks.length - scoredCount) || 2}개</summary>
            {data.screening.checks.map((c) => <CheckRow key={c.id} check={c} gain={!isScored(c.id) ? "참고" : c.id === "listed_on_cited_sites" ? undefined : `+${per.toFixed(1)}점`} />)}
            <p className="small">수치·외부 출처 두 항목은 근거가 약해 점수에 넣지 않고 참고로만 보여줘요.</p>
          </details>
        )}
        <p className="small">{data.basis?.text ?? data.label ?? "Claude API 기준 · AI 생성 답변 분석 · Claude 앱이나 다른 AI의 답변과 다를 수 있음"}{data.model ? ` · 모델 ${data.model}` : ""} · <Link to="/method">측정 방법</Link></p>
      </section>
    </>
  );
}

/** 이름 진단이 도는 동안. 시간은 실측 전이라 말하지 않는다. */
function BrandWaiting({ gaveUp }: { gaveUp: boolean }) {
  return (
    <section className="panel" aria-live="polite">
      <b>{gaveUp ? "이름 진단이 아직 안 끝났어요" : "Claude에게 회사 이름으로 묻는 중이에요"}</b>
      <p className="small" style={{ margin: 0 }}>{gaveUp ? "예산 한도에 걸렸거나 늦어지고 있어요. 잠시 뒤 새로고침해 주세요." : "질문 3개를 묻고 답을 읽는 중이에요. 끝나면 이 화면에 바로 나와요."}</p>
    </section>
  );
}

/**
 * 화면 위쪽 기준 줄 (레드팀 2-7): 어떤 AI로, 몇 개를 물어 나온 결과인지.
 * 숫자 기준은 하나: 점수와 같은 창(최근 N주). 진단·직급·문장 모두 이 답변 수를 쓴다.
 */
function basisText(d: R): string {
  const b = d.basis;
  const parts = ["Claude API 기준"];
  if (b?.prompts) parts.push(`질문 ${b.prompts}개`);
  if (b?.answers) parts.push(`${b.runs && b.runs > 1 ? `최근 ${b.runs}주 ` : ""}답변 ${b.answers}개${b.excluded ? ` (잘린 답변 등 ${b.excluded}개 제외)` : ""}`);
  parts.push("앱 답변과 다를 수 있음");
  return parts.join(" · ");
}

/** 예상도 "처음부터 지금까지": 점수 선 그래프 + 기록 줄 */
function History({ points }: { points: HistoryPoint[] }) {
  const W = 342;
  const H = 150;
  const max = Math.max(20, ...points.map((p) => p.total)) * 1.15;
  const x = (i: number) => (points.length === 1 ? W / 2 : 30 + (i * (W - 60)) / (points.length - 1));
  const y = (v: number) => 118 - (v / max) * 100;
  const nextLine = RANK_ORDER.find((r) => r.min > points.at(-1)!.total && r.min <= max);
  return (
    <section className="stack" aria-labelledby="hist">
      <h2 className="t2" id="hist">처음부터 지금까지</h2>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`점수 변화: ${points[0]!.total.toFixed(1)}점에서 ${points.at(-1)!.total.toFixed(1)}점`}>
        {nextLine && (
          <>
            <path d={`M8 ${y(nextLine.min)} H${W - 8}`} stroke="#8F959E" strokeWidth="1.5" strokeDasharray="4 4" fill="none" />
            <text x="8" y={y(nextLine.min) - 7} style={{ font: "600 12px 'Pretendard Variable', sans-serif", fill: "#676C75" }}>{nextLine.name} {nextLine.min}점</text>
          </>
        )}
        <path d={points.map((p, i) => `${i ? "L" : "M"}${x(i)} ${y(p.total)}`).join(" ")} stroke="#1C1F25" strokeWidth="3" fill="none" strokeLinejoin="round" strokeLinecap="round" />
        {points.map((p, i) => {
          const last = i === points.length - 1;
          return (
            <g key={p.date}>
              <circle cx={x(i)} cy={y(p.total)} r={last ? 7 : 5} fill={last ? "#B02A17" : "#1C1F25"} stroke="#fff" strokeWidth="2.5" />
              <text x={x(i)} y={y(p.total) - 13} textAnchor="middle" style={{ font: "700 13px 'Pretendard Variable', sans-serif", fill: last ? "#B02A17" : "#1C1F25" }}>{p.total.toFixed(1)}</text>
              <text x={x(i)} y="142" textAnchor="middle" style={{ font: "400 12px 'Pretendard Variable', sans-serif", fill: "#676C75" }}>{p.date.slice(5).replace("-", "/")}</text>
            </g>
          );
        })}
      </svg>
      <div className="line-list">
        {points.map((p, i) => (
          <div className="line-item" key={p.date}>
            <span className="small" style={{ width: 44, flex: "none" }}>{p.date.slice(5).replace("-", "/")}</span>
            <span style={{ flex: 1, fontWeight: i === points.length - 1 ? 700 : 400 }}>{i === 0 ? "첫 판정 · " : ""}답변 {p.discovery.n}개 중 {p.discovery.k}번 · 기본기 {p.docs}개</span>
            <span style={{ fontWeight: 600, color: i === points.length - 1 ? "#B02A17" : undefined }}>{p.total.toFixed(1)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
