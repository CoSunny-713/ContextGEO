import { useState } from "react";

/**
 * 임시 화면 (백엔드 연결 확인용). 실제 화면은 mockup v2("AI 인사 평가표 + 발령장")로 다음 단계에서 만들고
 * impeccable 안티슬롭 검사를 수용 조건으로 건다.
 */
interface Check { id: string; status: "pass" | "fail" | "unknown"; detail: string }

export function App() {
  const [domain, setDomain] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ passed: number; checks: Check[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      // Turnstile 위젯은 H5(사이트 키 발급) 후 연결. 지금은 서버가 403을 돌려준다.
      const res = await fetch("/api/screen", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ domain, turnstileToken: "" }) });
      const data = await res.json();
      if (!res.ok) setError(String(data.error));
      else setResult(data);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <h1>서류 전형</h1>
      <form onSubmit={submit}>
        <label>
          회사 도메인
          <input value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="example.com" required />
        </label>
        <button disabled={busy}>{busy ? "검사 중…" : "검사"}</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {result && (
        <section>
          <p>서류 {result.passed}/6</p>
          <ul>
            {result.checks.map((c) => (
              <li key={c.id}>{c.status === "pass" ? "통과" : c.status === "fail" ? "미통과" : "확인 불가"} · {c.detail}</li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
