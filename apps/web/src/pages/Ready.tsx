import { useCallback, useState } from "react";
import { ENTRANCES, isStale, ROUTE_STATUS_LABEL, type RouteStatus } from "@geo/core/src/entrances";
import { api, explainError, type Readiness } from "../api";
import { Turnstile } from "../components/Turnstile";
import { addition, explainFetchError, ITEM_TITLE, PAGE_FROM, signalNote } from "../lib/readiness";

const CHIP: Record<RouteStatus, string> = { open: "chip ok", business: "chip warn", partner: "chip", none: "chip", unknown: "chip" };

/** AI 비서 점검: 위는 상품 페이지 읽히기(서버 규칙), 아래는 비서별 입구 지도(사람이 확인한 표). 총점·직급과 무관. */
export function Ready() {
  const [url, setUrl] = useState("");
  const [kind, setKind] = useState<Readiness["kind"]>("shop");
  const [token, setToken] = useState("");
  const [resetKey, setResetKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Readiness | null>(null);
  const onToken = useCallback((t: string) => setToken(t), []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setResult(await api.readiness(url, kind, token));
    } catch (err) {
      setResult(null);
      setError(explainError(err));
    } finally {
      setBusy(false);
      setToken("");
      setResetKey((x) => x + 1);
    }
  }

  return (
    <>
      <div className="stack-sm">
        <h1 className="t1">{"AI 비서가 우리 가게에서\n장을 볼 수 있을까?"}</h1>
        <p className="sub">가격, 배송, 반품이 글자로 읽히는지 확인해요.</p>
      </div>
      <form onSubmit={submit}>
        <fieldset className="seg">
          <legend className="visually-hidden">무엇을 파나요</legend>
          {([["shop", "물건을 팔아요"], ["service", "서비스나 앱이에요"]] as const).map(([v, label]) => (
            <label key={v}><input type="radio" name="kind" value={v} checked={kind === v} onChange={() => setKind(v)} /><span>{label}</span></label>
          ))}
        </fieldset>
        <label className="field" htmlFor="page-url">{kind === "shop" ? "상품 페이지 주소" : "요금 페이지 주소"}</label>
        <input className="inp" id="page-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={kind === "shop" ? "예: myshop.com/product/12" : "예: myapp.com/pricing"} inputMode="url" autoCapitalize="none" spellCheck={false} required />
        <Turnstile onToken={onToken} resetKey={resetKey} />
        <button className="btn" type="submit" disabled={busy}>{busy ? "읽고 있어요" : "점검하기"}</button>
      </form>
      {error && <p className="alert" role="alert">{error}</p>}
      {result && <Result r={result} />}
      <Entrances signals={result && !result.fetchError ? result.signals : null} />
    </>
  );
}

function Result({ r }: { r: Readiness }) {
  const todo = r.items.flatMap((i) => { const a = addition(i, r.kind); return a ? [{ id: i.id, ...a }] : []; });
  return (
    <section className="stack" aria-live="polite">
      <div className="stack-sm">
        <h2 className="t2">이렇게 읽혔어요</h2>
        <p className="small">{r.fetchError ? "" : `${PAGE_FROM[r.page.from](r.kind)} `}<span className="mono-host">{r.page.url}</span></p>
      </div>
      {r.fetchError ? <p className="alert" role="alert">{explainFetchError(r.fetchError)}</p> : (
        <>
          <div>
            {r.items.map((i) => (
              <div className="ck" key={i.id}>
                <span className={i.status === "pass" ? "o" : "u"} aria-label={i.status === "pass" ? "찾음" : i.status === "fail" ? "못 찾음" : "모름"}>{i.status === "pass" ? "○" : i.status === "fail" ? "–" : "?"}</span>
                <div>
                  <b>{ITEM_TITLE[i.id]}</b>
                  <div className="small">{i.detail}</div>
                  {i.evidence && <div className="found">“{i.evidence}”</div>}
                </div>
              </div>
            ))}
          </div>
          {todo.length > 0 && (
            <div className="panel">
              <h2 className="t2">글로 보태면 좋은 것 {todo.length}개</h2>
              {todo.map((t) => (
                <div key={t.id}><p className="rx-where">{ITEM_TITLE[t.id]} · {t.where}</p><div>{t.text}</div></div>
              ))}
            </div>
          )}
          <p className="basis">글자로 읽힌다고 AI가 꼭 고른다는 뜻은 아니에요. 어떤 정보가 선택을 바꾸는지는 아직 시험 중이에요. 이미지 속 글자와 화면이 열린 뒤에 채워지는 글자는 못 찾은 것으로 나와요. 화면을 보는 비서라면 읽을 수도 있어요.</p>
        </>
      )}
    </section>
  );
}

function Entrances({ signals }: { signals: Readiness["signals"] | null }) {
  const now = Date.now();
  return (
    <section className="stack">
      <div className="stack-sm">
        <h2 className="t2">비서마다 들어가는 문이 달라요</h2>
        <p className="small">공식 안내와 기사를 직접 읽고 정리했어요. 들어가는 길이 있다는 뜻이고, 추천해 준다는 뜻은 아니에요.</p>
      </div>
      {ENTRANCES.map((a) => (
        <div className="act" key={a.id}>
          <h3 className="rx-what">{a.name}</h3>
          <p className="small door-note">{a.note}</p>
          {a.routes.map((r) => {
            const note = signals && r.signal ? signalNote(r.signal, signals) : null;
            return (
              <details key={r.id} open={note !== null}>
                <summary><span className="door">{r.name}</span><span className={CHIP[r.status]}>{ROUTE_STATUS_LABEL[r.status]}</span></summary>
                <div className="stack-sm">
                  {note && <b>{note}</b>}
                  <span>{r.what}</span>
                  {r.unverified && <span className="small">미확인: {r.unverified}</span>}
                  <span className="small">{r.checkedOn} 확인{isStale(r.checkedOn, now) ? " (30일이 지나 다시 확인이 필요해요)" : ""} · {r.sources.map((s, i) => (
                    <span key={s.url}>{i > 0 && ", "}<a href={s.url} target="_blank" rel="noopener noreferrer">{s.label}</a>{s.kind === "official" ? "" : s.kind === "press" ? " (기사)" : " (비공식)"}</span>
                  ))}</span>
                </div>
              </details>
            );
          })}
        </div>
      ))}
    </section>
  );
}
