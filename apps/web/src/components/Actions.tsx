import { useCallback, useState } from "react";
import { api, explainError, type GapEntry, type Report } from "../api";
import { DEMO } from "../demo";
import { docsItemPoints } from "../lib/advice";
import { GROUP_LABEL, type Action } from "../lib/actions";
import { gapKey, gapProgress, KIND_LABEL, statusOf } from "../lib/progress";
import { ProgressChip } from "./Progress";
import { Turnstile } from "./Turnstile";

const TOP = 3;

/**
 * "먼저 할 일": 할 일을 한 목록으로, 먼저 할 순서대로. 위 3개만 보이고 나머지는 접는다.
 * 줄 하나 = 할 일 한 줄 + 왜(측정 근거). 눌러 열면 하는 법·확인 방법.
 * 사이트 점검 점수 항목은 고치고 '다시 확인'을 누르면 바로 오른다. AI 답변 지표는 다음 측정에서만 바뀐다.
 */
export function Actions({ actions, domain, ownerToken, onChanged, report }: { actions: Action[]; domain: string; ownerToken: string | null; onChanged: () => void; report: Report }) {
  const [token, setToken] = useState("");
  const [resetKey, setResetKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const onToken = useCallback((t: string) => setToken(t), []);
  if (actions.length === 0) return null;
  const top = actions.slice(0, TOP);
  const rest = actions.slice(TOP);
  const hasNow = actions.some((a) => a.now);

  async function recheck() {
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const sc = ownerToken ? (await api.recheckDocs(ownerToken)).screening : await api.screen(domain, token, true);
      const prev = sc.previousPassed;
      const gained = prev !== undefined && prev !== null ? sc.passed - prev : null;
      setMsg(gained !== null && gained > 0
        ? `기본기 ${prev}개 → ${sc.passed}개 통과. +${(gained * docsItemPoints()).toFixed(1)}점 올랐어요.`
        : `다시 읽었어요. 기본기 ${sc.passed}개 통과, 아직 바뀐 곳은 없어요. 배포가 끝났는지 확인해 주세요.`);
      onChanged();
    } catch (e) {
      setError(explainError(e));
    } finally {
      setBusy(false);
      setToken("");
      setResetKey((k) => k + 1);
    }
  }

  const row = (a: Action, i: number) => <ActionRow key={a.id} a={a} no={i + 1} report={report} ownerToken={ownerToken} onChanged={onChanged} />;
  return (
    <section className="stack" aria-labelledby="todo">
      <div className="stack-sm">
        <h2 className="t2" id="todo">먼저 할 일</h2>
        <p className="sub" style={{ margin: 0 }}>화면을 다시 만들라는 얘기가 아니에요. 디자인은 두고, AI가 읽는 자리에 덧붙이는 일만 먼저 할 순서로 적었어요.</p>
      </div>
      <ol className="todo">{top.map((a, i) => row(a, i))}</ol>
      {rest.length > 0 && (
        <details className="more">
          <summary>그다음 할 일 {rest.length}개</summary>
          <ol className="todo" start={TOP + 1}>{rest.map((a, i) => row(a, TOP + i))}</ol>
        </details>
      )}
      {hasNow && !DEMO && (
        <div className="stack-sm">
          {!ownerToken && <Turnstile onToken={onToken} resetKey={resetKey} />}
          <button className="btn" type="button" onClick={recheck} disabled={busy}>{busy ? "사이트 다시 읽는 중…" : "고쳤어요, 다시 확인"}</button>
          {msg && <p className="delta" role="status" style={{ margin: 0 }}>{msg}</p>}
          {error && <p className="alert" role="alert" style={{ margin: 0 }}>{error}</p>}
          <p className="small" style={{ margin: 0 }}>‘바로 확인’ 표시가 붙은 일은 사이트를 다시 읽기만 하면 반영돼요 (AI 호출 없음, 1시간에 3번). 나머지는 다음 측정에서 바뀌어요.</p>
        </div>
      )}
      <p className="small" style={{ margin: 0 }}>이름이 이미 알려진 서비스는 남이 쓴 글이 대신 설명해 줘요. 그런 글이 아직 적을 때는 우리 페이지의 글자가 그 일을 해야 한다고 봐요(추론).</p>
    </section>
  );
}

function ActionRow({ a, no, report, ownerToken, onChanged }: { a: Action; no: number; report: Report; ownerToken: string | null; onChanged: () => void }) {
  const st = statusOf(report, a.id).status;
  return (
    <li>
      <details className="todo-item">
        <summary>
          <span className="todo-no" aria-hidden="true">{no}</span>
          <span className="todo-head">
            <span className="todo-group">{GROUP_LABEL[a.group]}{a.now && " · 바로 확인"}</span>
            <b>{a.title}</b>
            <span className="todo-why">{a.why}</span>
            <span className="todo-open" aria-hidden="true">하는 법</span>
          </span>
        </summary>
        <div className="todo-body">
          {a.quote && <blockquote className="quote"><p>“{a.quote.text}”</p><cite>{a.quote.cite}</cite></blockquote>}
          <ul className="tight">{a.steps.map((s) => <li key={s}>{s}</li>)}</ul>
          {a.pages && a.pages.length > 0 && (
            <ul className="todo-pages">
              {a.pages.map((e) => <GapLine key={e.url} e={e} report={report} ownerToken={ownerToken} onChanged={onChanged} />)}
            </ul>
          )}
          <p className="small" style={{ margin: 0 }}>
            <b>확인</b> {a.check}{a.inferred && <> <span className="chip warn">효과는 추론</span></>}
          </p>
          {a.basis && (
            <p className="small" style={{ margin: 0 }}>
              <span className="grade" title="A 대규모 데이터·규칙 / B 업체 사례 / C 추론">근거 {a.basis.strength}</span>
              {a.basis.url ? <a href={a.basis.url} target="_blank" rel="noopener noreferrer nofollow">{a.basis.label}</a> : a.basis.label}
            </p>
          )}
          {!a.pages && (ownerToken || st !== "todo") && (
            <p className="small" style={{ margin: 0 }}><ProgressChip progress={st} rxKey={a.id} ownerToken={ownerToken} onChanged={onChanged} /></p>
          )}
        </div>
      </details>
    </li>
  );
}

/** 출처 글 한 줄: 어떤 글인지, 몇 번 읽혔는지, 누가 있는지, 진행 상태 */
function GapLine({ e, report, ownerToken, onChanged }: { e: GapEntry; report: Report; ownerToken: string | null; onChanged: () => void }) {
  const seen = Math.max(e.retrieved, e.cited);
  const answers = report.sourceGap?.answers ?? 0;
  return (
    <li>
      <a href={e.url} target="_blank" rel="noopener noreferrer nofollow">{e.title ?? e.host}</a>
      <span className="small">
        {KIND_LABEL[e.kind]} · {e.host} · 답변 {answers}개 중 {seen}개에서 읽음{e.cited > 0 ? ` (인용 ${e.cited}번)` : ""}
        {e.brands.length > 0 && ` · 여기 있는 곳: ${e.brands.join(", ")}`}
      </span>
      <ProgressChip progress={gapProgress(report, e)} rxKey={gapKey(e.url)} ownerToken={ownerToken} onChanged={onChanged} />
    </li>
  );
}
