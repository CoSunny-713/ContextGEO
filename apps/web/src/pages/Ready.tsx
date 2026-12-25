import { useCallback, useState } from "react";
import { ENTRANCES, isStale, ROUTE_STATUS_LABEL, type RouteStatus } from "@geo/core/src/entrances";
import { api, explainError, type Readiness } from "../api";
import { Turnstile } from "../components/Turnstile";
import { compare, dayLabel, handoff, parseLink, readyHistory, type ReadyRecord } from "../lib/readyHistory";
import { copyText, explainFetchError, factLabel, factQuestion, factValue, headline, ITEM_TITLE, PAGE_FROM, signalNote, todo, type TodoRow } from "../lib/readiness";

const CHIP: Record<RouteStatus, string> = { open: "chip ok", business: "chip warn", partner: "chip", none: "chip", unknown: "chip" };

/**
 * AI 비서 점검. 휴대폰 한 화면에서 끝나야 한다 (12-25 사용자: 길면 내리다 안 읽는다):
 * 흐름 (12-25 사용자): AI 비서가 대신 찾는 장면 → 내 페이지에서 답할 수 없는 질문 → 적을 문구 → 고친 뒤 다시 점검해 전후 비교.
 * 못 찾은 항목 이름 → 찾은 값 → 고칠 내용 한 묶음. 나머지는 전부 접는다. 총점·직급과 무관.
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
  const [records, setRecords] = useState<{ now: ReadyRecord; prev: ReadyRecord | null } | null>(null);
  const [saved, setSaved] = useState<ReadyRecord | null>(() => parseLink(window.location.hash) ?? readyHistory.latest());
  const onToken = useCallback((t: string) => setToken(t), []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const target = saved ?? { url, kind };
    setBusy(true);
    setError(null);
    try {
      const r = await api.readiness(target.url, target.kind, token);
      if (!r.fetchError) setRecords(readyHistory.save(r, Date.now(), saved));
      setResult(r);
    } catch (err) {
      setResult(null);
      setError(explainError(err));
    } finally {
      setBusy(false);
      setToken("");
      setResetKey((x) => x + 1);
    }
  }

  if (result && !result.fetchError && records) {
    const back = (record: ReadyRecord | null) => { setSaved(record); setResult(null); };
    return <Result r={result} now={records.now} prev={records.prev} onRecheck={() => back(records.now)} onOther={() => back(null)} />;
  }

  const problem = error ?? (result?.fetchError ? explainFetchError(result.fetchError) : null);
  const action = (label: string) => (
    <>
      <Turnstile onToken={onToken} resetKey={resetKey} />
      <button className="btn" type="submit" disabled={busy}>{busy ? "확인하는 중" : label}</button>
      {problem && <p className="alert" role="alert">{problem}</p>}
    </>
  );

  if (saved) {
    const missing = saved.items.filter((i) => i.status === "fail" && factLabel(i.id, saved.kind));
    return (
      <>
        <h1 className="t1">{"페이지를 고쳤다면\n다시 점검해 보세요"}</h1>
        <section className="tag last" aria-label="지난 점검">
          <p className="small mono-host">{saved.url.replace(/^https?:\/\/(www\.)?/, "")}</p>
          <p><b>{dayLabel(saved.at)}에 {missing.length > 0 ? `${missing.length}가지를 못 찾았어요` : "모두 찾았어요"}</b></p>
          <TodoRows rows={todo(saved)} />
        </section>
        <form onSubmit={submit}>{action("다시 점검하기")}</form>
        <p className="basis">
          <button type="button" className="linkish" onClick={() => { setSaved(null); setResult(null); setError(null); }}>다른 페이지 점검</button>
          {" · "}
          <button type="button" className="linkish" onClick={() => { readyHistory.clear(); setSaved(null); setResult(null); setError(null); }}>기록 지우기</button>
        </p>
        <p className="basis">점검 기록은 이 브라우저에만 저장돼요.</p>
      </>
    );
  }

  const scene = SCENE[kind];
  return (
    <>
      <fieldset className="seg">
        <legend className="visually-hidden">판매 종류</legend>
        {([["shop", "쇼핑몰"], ["service", "서비스, 앱"]] as const).map(([v, label]) => (
          <label key={v}><input type="radio" name="kind" value={v} checked={kind === v} onChange={() => setKind(v)} /><span>{label}</span></label>
        ))}
      </fieldset>
      <div className="stack-sm">
        <h1 className="t1">{`AI 비서가 손님 대신\n${kind === "shop" ? "상품을" : "서비스를"} 찾아 비교해요`}</h1>
        <p className="sub">{scene.who}</p>
      </div>
      <figure className="ask" aria-label="AI 비서가 비교하는 예시">
        <p className="bubble">{scene.ask}</p>
        <table>
          <tbody>
            {scene.rows.map(([name, price, term]) => (
              <tr key={name}><th scope="row">{name}</th><td>{price}</td><td data-missing={term === null || undefined}>{term ?? scene.missing}</td></tr>
            ))}
          </tbody>
        </table>
        <figcaption>예시예요. 실제 AI 답변이 아니에요.</figcaption>
      </figure>
      <form onSubmit={submit}>
        <label className="field" htmlFor="page-url">{kind === "shop" ? "상품 페이지 주소" : "요금 페이지 주소"}</label>
        <input className="inp" id="page-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={kind === "shop" ? "예: myshop.com/product/12" : "예: myapp.com/pricing"} inputMode="url" autoCapitalize="none" spellCheck={false} required />
        {action("내 페이지 점검하기")}
      </form>
      <div className="more"><Entrances signals={null} /></div>
    </>
  );
}

/** 지어낸 예시. 어느 쪽이 추천되는지는 말하지 않는다 (시험 전). */
const SCENE = {
  shop: { who: "Meta Muse는 조건에 맞는 상품을 찾고 가격을 비교해요.", ask: "2만 원 안쪽 수제비누 찾아서 배송비까지 비교해 줘", missing: "배송비 못 찾음", rows: [["A 가게", "18,000원", "배송비 3,000원"], ["B 가게", "17,000원", null]] },
  service: { who: "Claude는 웹을 검색해서 앱을 찾고 추천해요.", ask: "우리 팀이 쓸 회의록 앱 찾아서 해지 조건까지 비교해 줘", missing: "해지 조건 못 찾음", rows: [["A 앱", "월 9,900원", "언제든 해지"], ["B 앱", "월 8,900원", null]] },
} satisfies Record<Readiness["kind"], { who: string; ask: string; missing: string; rows: [string, string, string | null][] }>;

function TodoRows({ rows }: { rows: TodoRow[] }) {
  if (rows.length === 0) return null;
  return <dl className="todo" data-testid="todo">{rows.map((t) => <div key={t.label}><dt>{t.label}</dt><dd>{t.text}</dd></div>)}</dl>;
}

function CopyButton({ text, label, className }: { text: string; label: string; className: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState("done");
    } catch {
      setState("failed");
    }
  };
  return <button className={className} type="button" onClick={copy}>{state === "done" ? "복사했어요" : state === "failed" ? "복사하지 못했어요" : label}</button>;
}

/** 할 일과 다시 점검할 링크를 보낸다. 휴대폰은 공유 창(카카오톡 등), 공유 창이 없으면 복사. */
function SendButton({ text }: { text: string }) {
  if (typeof navigator.share !== "function") return <CopyButton className="btn" label="고칠 내용과 링크 복사" text={text} />;
  return <button className="btn" type="button" onClick={() => { navigator.share({ text }).catch(() => { /* 보내지 않고 닫음 */ }); }}>고칠 내용 보내기</button>;
}

function Result({ r, now, prev, onRecheck, onOther }: { r: Readiness; now: ReadyRecord; prev: ReadyRecord | null; onRecheck: () => void; onOther: () => void }) {
  const change = prev && compare(prev, r);
  const rows = todo(r);
  const fixOf = new Map(rows.map((t) => [t.id, t.text]));
  // 본문·봇은 문제가 있을 때만 줄을 만든다
  const shown = [...r.items.filter((i) => i.id === "bots" && fixOf.has(i.id)), ...r.items.filter((i) => factLabel(i.id, r.kind)), ...r.items.filter((i) => i.id === "body" && fixOf.has(i.id))];
  return (
    <>
      <h1 className="t1" aria-live="polite">{headline(r, change)}</h1>
      {change && change.found.length + change.lost.length === 0 && <p className="small">{dayLabel(prev!.at)} 점검과 같아요. 고친 내용을 저장하고 게시했는지 확인해 주세요.</p>}
      <div className="tag">
        <p className="small cap">손님이 AI 비서에게 이렇게 물으면</p>
        <ul aria-label={`페이지에서 찾은 ${r.kind === "shop" ? "상품" : "요금"} 정보`}>
          {shown.map((i) => (
            <li key={i.id} data-status={i.status}>
              <span>{factQuestion(i.id, r.kind)}{change?.found.includes(i.id) && <em className="chip ok">새로 찾음</em>}</span>
              <b>{factValue(i, r.kind)}</b>
            {fixOf.has(i.id) && <p className="found" data-testid="fix">{fixOf.get(i.id)}</p>}
            </li>
          ))}
        </ul>
        {shown.some((i) => i.status === "fail") && <p className="small">이미지 속 글자는 읽지 않아 못 찾음으로 나와요.</p>}
      </div>
      {rows.length > 0 ? (
        <section className="send" aria-label="고칠 내용">
          {copyText(rows) && <p className="small">○에 실제 금액과 날짜를 넣어 {r.kind === "shop" ? "상세페이지" : "요금 페이지"}에 글자로 적으세요. <CopyButton className="linkish" label="문구만 복사" text={copyText(rows)} /></p>}
          <SendButton text={handoff(now, r, window.location.origin)} />
          <p className="small">고친 뒤 링크를 열면 다시 점검할 수 있어요. PC에서도 돼요.</p>
        </section>
      ) : (
        <button className="btn" type="button" onClick={onOther}>다른 {r.kind === "shop" ? "상품" : "요금"} 페이지 점검</button>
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
      <p className="basis">글자로 적으면 AI가 더 추천하는지는 아직 확인되지 않았어요.{rows.length > 0 && <><br /><button type="button" className="linkish" onClick={onRecheck}>지금 다시 점검</button>{" · "}<button type="button" className="linkish" onClick={onOther}>다른 페이지 점검</button></>}</p>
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
