import { useCallback, useState } from "react";
import { ENTRANCES, isStale, ROUTE_STATUS_LABEL, type RouteStatus } from "@geo/core/src/entrances";
import { api, explainError, type Readiness } from "../api";
import { Turnstile } from "../components/Turnstile";
import { explainFetchError, FACT_LABEL, fixes, headline, ITEM_TITLE, PAGE_FROM, signalNote } from "../lib/readiness";

const CHIP: Record<RouteStatus, string> = { open: "chip ok", business: "chip warn", partner: "chip", none: "chip", unknown: "chip" };

/**
 * AI 비서 점검. 휴대폰 한 화면에서 끝나야 한다 (12-25 사용자: 길면 내리다 안 읽는다):
 * 결론 한 문장 → 읽힌 값과 빈칸 → 지금 할 일 하나. 나머지는 전부 접는다. 총점·직급과 무관.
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
        <h1 className="t1">{"AI 비서가 우리 가게에서\n장을 볼 수 있을까?"}</h1>
        <p className="sub">AI 눈에 상품 정보가 보이는지 확인해요.</p>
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
      {result?.fetchError && <p className="alert" role="alert">{explainFetchError(result.fetchError)}</p>}
      <div className="more"><Entrances signals={null} /></div>
    </>
  );
}

function CopyLine({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState("done");
    } catch {
      setState("failed");
    }
  };
  return (
    <>
      <p className="copy-line" data-testid="copy-line">{text}</p>
      <button className="btn" type="button" onClick={copy}>{state === "done" ? "복사했어요" : state === "failed" ? "길게 눌러 복사해 주세요" : "문장 복사"}</button>
    </>
  );
}

function Result({ r, onReset }: { r: Readiness; onReset: () => void }) {
  const [first, ...rest] = fixes(r);
  const facts = r.items.filter((i) => FACT_LABEL[i.id]);
  return (
    <>
      <h1 className="t1" aria-live="polite">{headline(r)}</h1>
      <ul className="tag" aria-label={`AI가 읽은 ${r.kind === "shop" ? "상품" : "요금"} 정보`}>
        {facts.map((i) => (
          <li key={i.id} data-status={i.status}>
            <span>{i.id === "refund" && r.kind === "service" ? "해지" : FACT_LABEL[i.id]}</span>
            <b>{i.status === "pass" ? i.value ?? "읽혀요" : i.status === "fail" ? "안 보여요" : "확인 못 했어요"}</b>
          </li>
        ))}
      </ul>
      {first && (
        <section className="now">
          <h2 className="t2">{first.title}</h2>
          <p className="small">{first.how}</p>
          {first.copy && <CopyLine text={first.copy} />}
        </section>
      )}
      <div className="more">
        {rest.length > 0 && (
          <details>
            <summary><span className="door">다음에 할 일 {rest.length}개</span></summary>
            {rest.map((f) => <div className="next" key={f.id}><b>{f.title}</b><div className="small">{f.how}</div>{f.copy && <div className="found">{f.copy}</div>}</div>)}
          </details>
        )}
        <Entrances signals={r.signals} />
        <details>
          <summary><span className="door">근거 보기</span></summary>
          <p className="small">{PAGE_FROM[r.page.from](r.kind)} <span className="mono-host">{r.page.url}</span></p>
          {r.items.map((i) => (
            <div className="next" key={i.id}><b>{ITEM_TITLE[i.id]}</b><div className="small">{i.detail}</div>{i.evidence && <div className="found">“{i.evidence}”</div>}</div>
          ))}
          <p className="small">어떤 정보가 AI의 선택을 바꾸는지는 아직 시험 중이라, 할 일 순서는 우리 판단이에요. 이미지 속 글자와 화면이 열린 뒤에 채워지는 글자는 안 보이는 것으로 나와요. 화면을 보는 비서라면 읽을 수도 있어요.</p>
        </details>
      </div>
      <p className="basis">잘 읽힌다고 꼭 추천되는 건 아니에요. <button type="button" className="linkish" onClick={onReset}>다른 페이지 점검</button></p>
    </>
  );
}

/** 비서별 들어가는 길. 접힌 줄 하나 → 비서 네 줄 → 그 비서의 길. */
function Entrances({ signals }: { signals: Readiness["signals"] | null }) {
  const now = Date.now();
  return (
    <details>
      <summary><span className="door">비서마다 들어가는 길</span></summary>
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
                <div className="small">{route.checkedOn} 확인{isStale(route.checkedOn, now) ? " (30일이 지나 다시 확인이 필요해요)" : ""} · {route.sources.map((s, i) => (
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
