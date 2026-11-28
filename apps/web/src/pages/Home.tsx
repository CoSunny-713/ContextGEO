import { useCallback, useState } from "react";
import { api, explainError, type Screening } from "../api";
import { CheckRow, DocHead } from "../components/Paper";
import { Turnstile } from "../components/Turnstile";
import { docsItemPoints } from "../lib/advice";
import { Link, navigate } from "../router";

type Phase = "idle" | "reading" | "done";

export function Home() {
  const [domain, setDomain] = useState("");
  const [token, setToken] = useState("");
  const [resetKey, setResetKey] = useState(0);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Screening | null>(null);
  const onToken = useCallback((t: string) => setToken(t), []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPhase("reading");
    try {
      setResult(await api.screen(domain, token));
      setPhase("done");
    } catch (err) {
      setError(explainError(err));
      setPhase("idle");
    } finally {
      setToken("");
      setResetKey((k) => k + 1); // Turnstile 토큰은 1회용
    }
  }

  return (
    <>
      <DocHead left="신규 평가 신청" right="무료" />
      <h1 className="t1">AI는 우리 회사를<br />몇 번이나 추천할까</h1>
      <p className="sub">도메인을 넣으면 서류 전형(사이트 점검 6항목)을 바로 합니다. AI 호출은 하지 않습니다.</p>
      <form onSubmit={submit}>
        <label className="field" htmlFor="domain">회사 도메인</label>
        <input className="inp" id="domain" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="example.com" inputMode="url" autoComplete="url" required />
        <Turnstile onToken={onToken} resetKey={resetKey} />
        <button className="btn" disabled={phase === "reading"}>{phase === "reading" ? "사이트 읽는 중…" : "서류 전형 받기"}</button>
      </form>
      {phase === "reading" && (
        <ol className="steps" aria-live="polite">
          <li data-state="current">사이트 읽기 (최대 5초)</li>
          <li>서류 전형 6항목</li>
        </ol>
      )}
      {error && <p className="alert" role="alert">{error}</p>}
      {result && <PaperResult result={result} />}
      <p className="small" style={{ marginTop: 16 }}>
        AI 평가는 Claude API 기준 측정이라 실제 앱 화면과 다를 수 있습니다. <Link to="/method">측정 방법</Link>
      </p>
    </>
  );
}

function PaperResult({ result }: { result: Screening }) {
  const per = docsItemPoints(true);
  return (
    <section aria-labelledby="paper-title">
      <h2 className="t2" id="paper-title">서류 {result.passed}/6 통과</h2>
      <p className="sub">
        {result.domain} · AI 호출 없이 사이트만 읽었습니다{result.cached ? " (오늘 검사한 결과)" : ""}. 못 넘은 항목은 고치고 다시 검사하면 바로 반영됩니다.
      </p>
      {result.checks.map((c) => <CheckRow key={c.id} check={c} gain={c.id === "listed_on_cited_sites" ? undefined : `+${per.toFixed(1)}점`} />)}
      <p className="small" style={{ marginTop: 12 }}>
        llms.txt 같은 별도 파일은 필요 없습니다. Google은 AI 기능 노출에 추가 요건이 없다고 밝혔습니다.
      </p>
      <button className="btn" type="button" onClick={() => navigate(`/c/${encodeURIComponent(result.domain)}`)}>AI 평가 결과 보기</button>
      <button className="btn line" type="button" onClick={() => navigate(`/claim?domain=${encodeURIComponent(result.domain)}`)}>우리 회사로 등록하고 매주 평가 받기</button>
    </section>
  );
}
