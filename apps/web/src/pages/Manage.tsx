import { useEffect, useState } from "react";
import { api, explainError, type ChangeEntry, type ChangeKind, type Screening } from "../api";
import { CHANGE_LABEL } from "../lib/progress";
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
  const [ident, setIdent] = useState({ name: "", aliases: "" });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [changes, setChanges] = useState<ChangeEntry[] | null>(null);
  const [draft, setDraft] = useState<{ changedOn: string; kind: ChangeKind; note: string; url: string }>({ changedOn: new Date().toISOString().slice(0, 10), kind: "page", note: "", url: "" });
  useEffect(() => {
    if (!token) return;
    api.changes(token).then((r) => setChanges(r.changes)).catch(() => setChanges([]));
  }, [token]);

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
        return `기본기 ${r.screening.passed}/4${r.total !== null ? ` · 총점 ${r.total.toFixed(1)}점` : ""}`;
      })}>{busy === "recheck" ? "사이트 읽는 중…" : "고쳤어요, 기본기 다시 확인"}</button>
      {screening && screening.checks.map((c) => <CheckRow key={c.id} check={c} />)}

      <h2 className="t2">AI 답변에서 찾을 이름</h2>
      <p className="small">처음 등록할 때 넣은 이름을 바꿀 수 있어요. 별칭은 소유를 확인한 회사만 점수에 써요. 업종 이름이나 흔한 말(예: 회의록)은 다른 회사 답변까지 우리로 잡혀서 거절해요.</p>
      <label className="field" htmlFor="i-name">서비스 이름</label>
      <input className="inp" id="i-name" value={ident.name} onChange={(e) => setIdent({ ...ident, name: e.target.value })} maxLength={60} />
      <label className="field" htmlFor="i-alias">별칭 (쉼표로 구분, 최대 5개)</label>
      <input className="inp" id="i-alias" value={ident.aliases} onChange={(e) => setIdent({ ...ident, aliases: e.target.value })} placeholder="예: SampleNote, 샘플 노트" maxLength={200} />
      <button className="btn line" type="button" disabled={busy !== null || ident.name.trim() === ""} onClick={() => act("ident", async () => {
        const aliases = ident.aliases.split(",").map((a) => a.trim()).filter(Boolean).slice(0, 5);
        await api.identity(token, { name: ident.name.trim(), aliases });
        return "이름을 바꾸고 점수를 다시 계산했어요.";
      })}>이름 저장</button>

      <h2 className="t2">정확도 정답 등록</h2>
      <p className="small">AI가 우리를 맞게 말하는지 판정할 기준이에요. 처음 저장하면 이름으로 묻는 질문 3개를 한 번 더 실행해 틀린 말을 찾아요.</p>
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

      <h2 className="t2">바꾼 기록</h2>
      <p className="small">사이트·가격·외부 글을 바꾼 날을 남겨 두세요. 다음 측정과 비교해 무엇이 움직였는지 볼 때 기준이 돼요. 공개 평가표에는 날짜와 종류만 보이고 메모는 여기서만 보여요.</p>
      <label className="field" htmlFor="c-date">바꾼 날</label>
      <input className="inp" id="c-date" type="date" value={draft.changedOn} onChange={(e) => setDraft({ ...draft, changedOn: e.target.value })} />
      <label className="field" htmlFor="c-kind">종류</label>
      <select className="inp" id="c-kind" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as ChangeKind })}>
        {(Object.keys(CHANGE_LABEL) as ChangeKind[]).map((k) => <option key={k} value={k}>{CHANGE_LABEL[k]}</option>)}
      </select>
      <label className="field" htmlFor="c-note">무엇을 바꿨나</label>
      <input className="inp" id="c-note" value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} placeholder="예: 첫 화면에 월 요금 숫자를 글자로 넣음" maxLength={300} />
      <label className="field" htmlFor="c-url">바꾼 페이지 주소 (선택, https)</label>
      <input className="inp" id="c-url" value={draft.url} onChange={(e) => setDraft({ ...draft, url: e.target.value })} placeholder="https://" maxLength={500} />
      <button className="btn line" type="button" disabled={busy !== null || draft.note.trim() === ""} onClick={() => act("change", async () => {
        await api.addChange(token, { changedOn: draft.changedOn, kind: draft.kind, note: draft.note.trim(), url: draft.url.trim() || null });
        setChanges((await api.changes(token)).changes);
        setDraft({ ...draft, note: "", url: "" });
        return "기록했어요.";
      })}>기록 남기기</button>
      {changes && changes.length > 0 && (
        <div className="line-list">
          {changes.map((c) => (
            <div className="line-item" key={c.id}>
              <span className="small" style={{ width: 44, flex: "none" }}>{c.changedOn.slice(5).replace("-", "/")}</span>
              <div><span className="ti">{CHANGE_LABEL[c.kind]}</span> <span className="de">{c.note}</span></div>
              <button className="chip chip-btn" type="button" disabled={busy !== null} onClick={() => act("change-del", async () => {
                await api.deleteChange(token, c.id!);
                setChanges((await api.changes(token)).changes);
                return "지웠어요.";
              })}>지우기</button>
            </div>
          ))}
        </div>
      )}

      <h2 className="t2">결과 메일</h2>
      <p className="small">소유 확인에 쓴 회사 메일로 매주 측정 결과 링크를 보내요. 메일 발송은 서비스 주소가 정해진 뒤 시작해요.</p>
      <div className="btns">
        <button className="btn line" type="button" disabled={busy !== null} onClick={() => act("mail-on", async () => {
          const r = await api.mailPref(token, true);
          return r.hasEmail ? "매주 결과 메일을 켰어요." : "켰어요. 다만 메일로 확인한 주소가 없어 받을 곳이 없어요. 회사 메일로 다시 확인해 주세요.";
        })}>매주 받기</button>
        <button className="btn line" type="button" disabled={busy !== null} onClick={() => act("mail-off", async () => {
          await api.mailPref(token, false);
          return "결과 메일을 껐어요.";
        })}>그만 받기</button>
      </div>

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
