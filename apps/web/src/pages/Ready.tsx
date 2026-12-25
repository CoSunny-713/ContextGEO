import { useCallback, useState } from "react";
import { ENTRANCES, isStale, ROUTE_STATUS_LABEL, type RouteStatus } from "@geo/core/src/entrances";
import { api, explainError, type Readiness } from "../api";
import { Turnstile } from "../components/Turnstile";
import { explainFetchError, factLabel, factValue, headline, ITEM_TITLE, PAGE_FROM, signalNote, todo } from "../lib/readiness";

const CHIP: Record<RouteStatus, string> = { open: "chip ok", business: "chip warn", partner: "chip", none: "chip", unknown: "chip" };

/**
 * AI 비서 점검. 휴대폰 한 화면에서 끝나야 한다 (12-25 사용자: 길면 내리다 안 읽는다):
 * 못 찾은 항목 이름 → 찾은 값 → 적을 문구 한 묶음. 나머지는 전부 접는다. 총점·직급과 무관.
 * 문구는 비유 없이, 가게 관리자 화면에서 쓰는 말로 (배송비, 출고, 상세페이지, 후기).
 */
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

  if (result && !result.fetchError) return <Result r={result} onReset={() => setResult(null)} />;

  return (
    <>
      <div className="stack-sm">
        <h1 className="t1">{kind === "shop" ? "상품 페이지에 가격, 배송, 반품이\n글자로 적혀 있나요?" : "요금 페이지에 가격과 해지 조건이\n글자로 적혀 있나요?"}</h1>
        <p className="sub">이미지에만 적혀 있으면 AI 비서가 못 읽을 수 있어요. 주소를 넣으면 확인해 드려요.</p>
      </div>
      <form onSubmit={submit}>
        <fieldset className="seg">
          <legend className="visually-hidden">판매 종류</legend>
          {([["shop", "쇼핑몰"], ["service", "서비스, 앱"]] as const).map(([v, label]) => (
            <label key={v}><input type="radio" name="kind" value={v} checked={kind === v} onChange={() => setKind(v)} /><span>{label}</span></label>
          ))}
        </fieldset>
        <label className="field" htmlFor="page-url">{kind === "shop" ? "상품 페이지 주소" : "요금 페이지 주소"}</label>
        <input className="inp" id="page-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={kind === "shop" ? "예: myshop.com/product/12" : "예: myapp.com/pricing"} inputMode="url" autoCapitalize="none" spellCheck={false} required />
        <Turnstile onToken={onToken} resetKey={resetKey} />
        <button className="btn" type="submit" disabled={busy}>{busy ? "확인하는 중" : "점검하기"}</button>
      </form>
      {error && <p className="alert" role="alert">{error}</p>}
      {result?.fetchError && <p className="alert" role="alert">{explainFetchError(result.fetchError)}</p>}
      <div className="more"><Entrances signals={null} /></div>
    </>
  );
}

function CopyLines({ lines }: { lines: string[] }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setState("done");
    } catch {
      setState("failed");
    }
  };
  return (
    <>
      <ul className="copy-line" data-testid="copy-lines">{lines.map((l) => <li key={l}>{l}</li>)}</ul>
      <button className="btn" type="button" onClick={copy}>{state === "done" ? "복사했어요" : state === "failed" ? "길게 눌러 복사해 주세요" : "문구 복사"}</button>
    </>
  );
}

function Result({ r, onReset }: { r: Readiness; onReset: () => void }) {
  const next = todo(r);
  const facts = r.items.filter((i) => factLabel(i.id, r.kind));
  return (
    <>
      <h1 className="t1" aria-live="polite">{headline(r)}</h1>
      <div className="tag">
        <ul aria-label={`페이지에서 찾은 ${r.kind === "shop" ? "상품" : "요금"} 정보`}>
          {facts.map((i) => (
            <li key={i.id} data-status={i.status}>
              <span>{factLabel(i.id, r.kind)}</span>
              <b>{factValue(i, r.kind)}</b>
            </li>
          ))}
        </ul>
        {facts.some((i) => i.status === "fail") && <p className="small">이미지에만 적힌 내용도 못 찾음으로 나와요.</p>}
      </div>
      {next && (
        <section className="now">
          <h2 className="t2">{next.title}</h2>
          {next.lines.length > 0 && <CopyLines lines={next.lines} />}
          {next.notes.map((n) => <p className="small" key={n}>{n}</p>)}
        </section>
      )}
      <div className="more">
        <Entrances signals={r.signals} />
        <details>
          <summary><span className="door">페이지에서 찾은 내용</span></summary>
          <p className="small">{PAGE_FROM[r.page.from](r.kind)} <span className="mono-host">{r.page.url}</span></p>
          {r.items.map((i) => (
            <div className="next" key={i.id}><b>{ITEM_TITLE[i.id]}</b><div className="small">{i.detail}</div>{i.evidence && <div className="found">“{i.evidence}”</div>}</div>
          ))}
          <p className="small">항목은 표에 나온 순서대로 적었고, 중요한 순서가 아니에요. 이미지 속 글자와, 페이지가 열린 뒤에 불러오는 글자는 읽지 못해서 못 찾음으로 나와요. 화면을 직접 보는 AI 비서는 이런 글자나 이미지를 읽을 수도 있어요.</p>
        </details>
      </div>
      <p className="basis">글자로 적으면 AI가 더 추천하는지는 아직 확인되지 않았어요. <button type="button" className="linkish" onClick={onReset}>다른 페이지 점검</button></p>
    </>
  );
}

/** 비서별 등록 방법. 접힌 줄 하나 → 비서 네 줄 → 그 비서의 방법. */
function Entrances({ signals }: { signals: Readiness["signals"] | null }) {
  const now = Date.now();
  return (
    <details>
      <summary><span className="door">AI 비서별 등록 방법</span></summary>
      {ENTRANCES.map((a) => (
        <details className="inner" key={a.id}>
          <summary><span className="door">{a.name}</span><span className={CHIP[a.headline]}>{ROUTE_STATUS_LABEL[a.headline]}</span></summary>
          <p className="small">{a.note}</p>
          {a.routes.map((route) => {
            const note = signals && route.signal ? signalNote(route.signal, signals) : null;
            return (
              <div className="next" key={route.id}>
                <b>{route.name} · {ROUTE_STATUS_LABEL[route.status]}</b>
                {note && <div className="found">{note}</div>}
                <div className="small">{route.what}{route.unverified && ` 미확인: ${route.unverified}`}</div>
                <div className="small">{route.checkedOn} 확인{isStale(route.checkedOn, now) ? " (30일이 지나 달라졌을 수 있어요)" : ""} · {route.sources.map((s, i) => (
                  <span key={s.url}>{i > 0 && ", "}<a href={s.url} target="_blank" rel="noopener noreferrer">{s.label}</a>{s.kind === "official" ? "" : s.kind === "press" ? " (기사)" : " (비공식)"}</span>
                ))}</div>
              </div>
            );
          })}
        </details>
      ))}
    </details>
  );
}
