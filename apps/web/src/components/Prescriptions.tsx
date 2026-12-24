import { useCallback, useState } from "react";
import { api, explainError, type Report } from "../api";
import { docsItemPoints } from "../lib/advice";
import type { Rx } from "../lib/prescribe";
import { statusOf } from "../lib/progress";
import { ProgressChip } from "./Progress";
import { Turnstile } from "./Turnstile";

/**
 * "어디를 고치면 되나": 처방 목록 + 그 자리에서 다시 확인.
 * 사이트 점검 점수 항목은 고치고 누르면 바로 오른다. AI 답변 지표는 다음 측정에서만 바뀐다고 분명히 말한다.
 */
export function Prescriptions({ rx, domain, ownerToken, onRechecked, report }: { rx: Rx[]; domain: string; ownerToken: string | null; onRechecked: () => void; report?: Report }) {
  const now = rx.filter((x) => x.now);
  const later = rx.filter((x) => !x.now);
  const [token, setToken] = useState("");
  const [resetKey, setResetKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const onToken = useCallback((t: string) => setToken(t), []);
  if (rx.length === 0) return null;

  async function recheck() {
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const before = now.length;
      const sc = ownerToken ? (await api.recheckDocs(ownerToken)).screening : await api.screen(domain, token, true);
      const prev = sc.previousPassed;
      const gained = prev !== undefined && prev !== null ? sc.passed - prev : null;
      setMsg(gained !== null && gained > 0
        ? `기본기 ${prev}개 → ${sc.passed}개 통과. +${(gained * docsItemPoints()).toFixed(1)}점 올랐어요.`
        : `다시 읽었어요. 기본기 ${sc.passed}개 통과${before > 0 ? ", 아직 바뀐 곳은 없어요. 배포가 끝났는지 확인해 주세요" : ""}.`);
      onRechecked();
    } catch (e) {
      setError(explainError(e));
    } finally {
      setBusy(false);
      setToken("");
      setResetKey((k) => k + 1);
    }
  }

  return (
    <section className="stack" aria-labelledby="rx">
      <div className="stack-sm">
        <h2 className="t2" id="rx">어디를 고치면 되나</h2>
        <p className="sub" style={{ margin: 0 }}>위 진단과 사이트 점검에서 실제로 나온 것만 적었어요. 효과가 추론인 곳은 ‘추론’이라고 표시했어요.</p>
      </div>
      {now.length > 0 && (
        <div className="stack-sm">
          <b>지금 고치면 바로 오르는 것</b>
          {now.map((x) => <RxCard key={x.id} x={x} report={report} ownerToken={ownerToken} onChanged={onRechecked} />)}
          {!ownerToken && <Turnstile onToken={onToken} resetKey={resetKey} />}
          <button className="btn" type="button" onClick={recheck} disabled={busy}>{busy ? "사이트 다시 읽는 중…" : "고쳤어요, 다시 확인"}</button>
          {msg && <p className="delta" role="status" style={{ margin: 0 }}>{msg}</p>}
          {error && <p className="alert" role="alert" style={{ margin: 0 }}>{error}</p>}
          <p className="small" style={{ margin: 0 }}>사이트를 다시 읽기만 해요 (AI 호출 없음, 1시간에 3번). AI 답변에 나오는지는 다음 측정에서 바뀌어요.</p>
        </div>
      )}
      {later.length > 0 && (
        <div className="stack-sm">
          <b>다음 측정에서 확인되는 것</b>
          {later.map((x) => <RxCard key={x.id} x={x} report={report} ownerToken={ownerToken} onChanged={onRechecked} />)}
        </div>
      )}
    </section>
  );
}

function RxCard({ x, report, ownerToken, onChanged }: { x: Rx; report?: Report; ownerToken: string | null; onChanged: () => void }) {
  return (
    <div className="act">
      <p className="rx-where">{x.where}</p>
      <h3 className="rx-what">{x.what}</h3>
      <dl>
        <dt>근거</dt><dd>{x.evidence}</dd>
        <dt>효과</dt><dd>{x.effect}{x.inferred && <> <span className="chip warn">추론</span></>}</dd>
        {x.basis && (
          <>
            <dt>왜</dt>
            <dd><span className="grade" title="A 대규모 데이터·규칙 / B 업체 사례 / C 추론">근거 {x.basis.strength}</span>{x.basis.url ? <a href={x.basis.url} target="_blank" rel="noopener noreferrer nofollow">{x.basis.label}</a> : x.basis.label}</dd>
          </>
        )}
        {report && (ownerToken || statusOf(report, x.id).status !== "todo") && (
          <>
            <dt>진행</dt>
            <dd><ProgressChip progress={statusOf(report, x.id).status} rxKey={x.id} ownerToken={ownerToken} onChanged={onChanged} /> <span className="small">{x.now ? "다시 확인을 누르면 기계가 확인해요" : "다음 측정에서 확인돼요"}</span></dd>
          </>
        )}
      </dl>
    </div>
  );
}
