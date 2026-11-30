import { useState } from "react";
import { api, explainError, type Screening } from "../api";
import { CheckRow, DocHead } from "../components/Paper";
import { manageStore } from "../lib/manage";
import { Link, navigate } from "../router";

export function Manage() {
  const domain = new URLSearchParams(window.location.search).get("domain") ?? "";
  const token = manageStore.get(domain);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [screening, setScreening] = useState<Screening | null>(null);
  const [facts, setFacts] = useState({ price: "", target: "", feature: "" });
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (!token) {
    return (
      <>
        <DocHead left="회사 관리" right={domain || "-"} />
        <p className="alert">이 브라우저에는 관리 권한이 없습니다.</p>
        <Link to={`/claim?domain=${encodeURIComponent(domain)}`} className="btn">소유 확인하기</Link>
      </>
    );
  }

  async function act(name: string, fn: () => Promise<string>) {
    setBusy(name);
    setError(null);
    setMsg(null);
    try {
      setMsg(await fn());
    } catch (e) {
      setError(explainError(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <DocHead left="회사 관리" right={domain} />
      <h1 className="t1">{domain}</h1>
      <p className="sub">이 브라우저에 관리 권한이 저장되어 있습니다. 공용 컴퓨터라면 다 쓴 뒤 삭제하세요.</p>

      <h2 className="t2">기본기 다시 확인</h2>
      <p className="small">사이트를 고친 뒤 누르면 바로 다시 읽습니다. AI 호출 없음, 1시간에 3번까지.</p>
      <button className="btn" type="button" disabled={busy !== null} onClick={() => act("recheck", async () => {
        const r = await api.recheckDocs(token);
        setScreening(r.screening);
        return `기본기 ${r.screening.passed}/6${r.total !== null ? ` · 총점 ${r.total.toFixed(1)}점` : ""}`;
      })}>{busy === "recheck" ? "사이트 읽는 중…" : "고쳤어요, 기본기 다시 확인"}</button>
      {screening && screening.checks.map((c) => <CheckRow key={c.id} check={c} />)}

      <h2 className="t2">정확도 정답 등록</h2>
      <p className="small">AI가 우리를 맞게 말하는지 판정할 기준입니다. 처음 등록하면 브랜드 질문 3개를 한 번 실행합니다.</p>
      <label className="field" htmlFor="f-price">가격</label>
      <input className="inp" id="f-price" value={facts.price} onChange={(e) => setFacts({ ...facts, price: e.target.value })} placeholder="예: 5명까지 무료, 이후 1인당 월 9,900원" maxLength={300} />
      <label className="field" htmlFor="f-target">대상</label>
      <input className="inp" id="f-target" value={facts.target} onChange={(e) => setFacts({ ...facts, target: e.target.value })} placeholder="예: 10명 이하 스타트업 팀" maxLength={300} />
      <label className="field" htmlFor="f-feature">핵심 기능</label>
      <input className="inp" id="f-feature" value={facts.feature} onChange={(e) => setFacts({ ...facts, feature: e.target.value })} placeholder="예: 회의 녹음 자동 요약, 슬랙 연동" maxLength={500} />
      <button className="btn line" type="button" disabled={busy !== null} onClick={() => act("facts", async () => {
        const body = Object.fromEntries(Object.entries(facts).filter(([, v]) => v.trim() !== ""));
        const r = await api.facts(token, body);
        return r.measurementStarted ? "저장했습니다. 브랜드 질문을 실행합니다." : "저장했습니다.";
      })}>정답 저장</button>
      <button className="btn line" type="button" disabled={busy !== null} onClick={() => act("acc", async () => {
        await api.askAccuracy(token);
        return "정확도 다시 묻기를 접수했습니다. 예산이 남아 있으면 곧 실행됩니다.";
      })}>정확도 다시 묻기 (주 1회)</button>

      {msg && <p className="delta" role="status">{msg}</p>}
      {error && <p className="alert" role="alert">{error}</p>}

      <h2 className="t2">삭제</h2>
      <p className="small">회사 정보, 이메일, 점수, 기본기 기록을 모두 지웁니다. 되돌릴 수 없습니다.</p>
      {!confirmDelete ? (
        <button className="btn danger" type="button" onClick={() => setConfirmDelete(true)}>내 회사 정보 전부 삭제</button>
      ) : (
        <button className="btn danger" type="button" disabled={busy !== null} onClick={() => act("del", async () => {
          await api.deleteAll(token);
          manageStore.clear(domain);
          navigate("/");
          return "삭제했습니다.";
        })}>정말 삭제</button>
      )}
      <p className="small" style={{ marginTop: 16 }}><Link to={`/c/${encodeURIComponent(domain)}`}>평가표 보기</Link> · <button type="button" className="small" style={{ background: "none", border: 0, textDecoration: "underline", cursor: "pointer", padding: 0 }} onClick={() => { manageStore.clear(domain); navigate("/"); }}>이 브라우저에서 권한 지우기</button></p>
    </>
  );
}
