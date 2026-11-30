import { useCallback, useEffect, useState } from "react";
import { api, ApiError, explainError } from "../api";
import { manageStore } from "../lib/manage";
import { Link } from "../router";
import { Turnstile } from "./Turnstile";

type Step = "form" | "mail" | "site";
type Challenge = { token: string; meta: string; file: { url: string; content: string } };
const CH_KEY = (d: string) => `cg:challenge:${d}`;
function loadChallenge(d: string): Challenge | null {
  try {
    const raw = localStorage.getItem(CH_KEY(d));
    return raw ? (JSON.parse(raw) as Challenge) : null;
  } catch {
    return null;
  }
}

/**
 * 결과 화면 안에서 바로 소유 확인 → 이름 진단 시작.
 * 이름 질문(유료 호출)은 소유 확인을 마친 회사만 돈다: 익명 방문자가 남의 회사 이름으로 비용을 쓰지 못하게.
 * 회사 메일이 있으면 링크 한 번(메일 발송 설정 후), 없으면 사이트에 태그 한 줄.
 */
export function InlineVerify({ domain, category: shown, onVerified }: { domain: string; category?: string | null; onVerified: () => void }) {
  const [name, setName] = useState("");
  // 업종도 확인하는 사람이 고른 값으로 정해진다 (먼저 등록한 사람이 고른 업종은 남지 않음). 지금 보이는 업종을 기본으로
  const [category, setCategory] = useState(shown ?? "");
  const [categories, setCategories] = useState<{ slug: string; name: string }[]>([]);
  useEffect(() => {
    api.categories().then((r) => setCategories(Array.isArray(r.categories) ? r.categories : [])).catch(() => setCategories([]));
  }, []);
  const [email, setEmail] = useState("");
  const [useMail, setUseMail] = useState(true);
  const [consent, setConsent] = useState(false);
  const [weekly, setWeekly] = useState(false); // 선택 동의는 미리 체크하지 않는다
  const [token, setToken] = useState("");
  const [resetKey, setResetKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 태그 배포가 늦어 화면을 떠났다 돌아와도 같은 코드로 확인할 수 있게 이 브라우저에 둔다 (공개 값, 7일 유효)
  const [challenge, setChallengeState] = useState<Challenge | null>(() => loadChallenge(domain));
  const [step, setStep] = useState<Step>(() => (loadChallenge(domain) ? "site" : "form"));
  const setChallenge = (c: Challenge | null) => {
    setChallengeState(c);
    if (c) localStorage.setItem(CH_KEY(domain), JSON.stringify(c));
    else localStorage.removeItem(CH_KEY(domain));
  };
  const [copied, setCopied] = useState(false);
  const onToken = useCallback((t: string) => setToken(t), []);

  async function start(e: React.FormEvent) {
    e.preventDefault();
    if (!consent) return setError("필수 동의에 체크해 주세요.");
    setBusy(true);
    setError(null);
    try {
      if (useMail) {
        await api.registerByEmail({ domain, name, categorySlug: category || undefined, email, consentRequired: true, consentMarketing: weekly, turnstileToken: token });
        setStep("mail");
      } else {
        setChallenge(await api.siteStart({ domain, name, categorySlug: category || undefined, consentRequired: true, turnstileToken: token }));
        setStep("site");
      }
    } catch (err) {
      // 메일 발송이 아직 준비 안 됐으면 사이트 방법으로 바로 넘긴다
      if (err instanceof ApiError && (err.code === "mail_not_configured" || err.code === "email_domain_mismatch")) setUseMail(false);
      setError(explainError(err));
    } finally {
      setBusy(false);
      setToken("");
      setResetKey((k) => k + 1);
    }
  }

  async function check() {
    if (!challenge) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.siteCheck(domain, challenge.token);
      manageStore.set(r.domain, r.manageToken);
      setChallenge(null);
      onVerified();
    } catch (err) {
      setError(explainError(err));
    } finally {
      setBusy(false);
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch { /* 복사 실패 시 직접 선택 */ }
  }

  return (
    <section className="panel" aria-labelledby="verify">
      <h2 className="t2" id="verify" style={{ margin: 0 }}>이름으로도 물어볼까요?</h2>
      <p className="small" style={{ margin: 0 }}>
        Claude에게 회사 이름으로 직접 묻고, 우리 사이트를 찾아 읽는지 봐 드려요. 비용이 드는 질문이라 사이트 주인인지만 먼저 확인해요.
      </p>

      {step === "form" && (
        <form onSubmit={start} className="stack-sm">
          <label className="field" htmlFor="iv-name">서비스 이름</label>
          <input className="inp" id="iv-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required />
          {categories.length > 0 && (
            <>
              <label className="field" htmlFor="iv-cat">업종</label>
              <select className="inp" id="iv-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">업종 없이 (이름으로 묻는 진단만)</option>
                {categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
              </select>
            </>
          )}
          <div role="radiogroup" aria-label="확인 방법" className="stack-sm">
            <label className="chk"><input type="radio" name="iv-m" checked={useMail} onChange={() => setUseMail(true)} /> <span>회사 메일로 링크 받기 (@{domain})</span></label>
            <label className="chk"><input type="radio" name="iv-m" checked={!useMail} onChange={() => setUseMail(false)} /> <span>사이트에 태그 한 줄 넣기</span></label>
          </div>
          {useMail && (
            <>
              <label className="field" htmlFor="iv-mail">회사 메일</label>
              <input className="inp" id="iv-mail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={`me@${domain}`} autoComplete="email" required />
            </>
          )}
          <label className="chk"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> <span>[필수] {useMail ? "이메일 등 " : ""}개인정보 수집·이용 동의 <Link to="/privacy">보기</Link></span></label>
          {useMail && <label className="chk"><input type="checkbox" checked={weekly} onChange={(e) => setWeekly(e.target.checked)} /> <span>[선택] 매주 측정 결과를 이 메일로 받기 (언제든 끄기 가능)</span></label>}
          <Turnstile onToken={onToken} resetKey={resetKey} />
          <button className="btn" disabled={busy}>{busy ? "처리 중…" : useMail ? "확인 링크 받기" : "태그 받기"}</button>
        </form>
      )}

      {step === "mail" && (
        <p style={{ margin: 0 }}>{email}로 링크를 보냈어요. 메일에서 링크를 열면 이 화면으로 돌아와 이름 진단이 시작돼요. 링크는 30분 동안 쓸 수 있어요. 따로 비밀번호는 없어요. 나중에 다시 들어올 때도 같은 방법으로 메일 링크를 받으면 돼요.</p>
      )}

      {step === "site" && challenge && (
        <div className="stack-sm">
          <p style={{ margin: 0 }}>홈페이지 &lt;head&gt; 안에 아래 한 줄을 넣고 배포한 뒤 눌러 주세요.</p>
          <code className="snippet">{challenge.meta}</code>
          <button className="btn line" type="button" onClick={() => copy(challenge.meta)}>{copied ? "복사했어요" : "태그 복사"}</button>
          <details>
            <summary className="small">태그를 못 넣으면: 파일 올리기</summary>
            <p className="small">주소 <code>{challenge.file.url}</code> 에 내용 <code>{challenge.file.content}</code></p>
          </details>
          <button className="btn" type="button" onClick={check} disabled={busy}>{busy ? "사이트 확인 중…" : "넣었어요, 확인하기"}</button>
          <p className="small" style={{ margin: 0 }}>코드는 7일 동안 쓸 수 있어요. 배포가 늦으면 나중에 이 화면에서 다시 눌러도 돼요. <button type="button" className="linkish" onClick={() => { setChallenge(null); setStep("form"); }}>처음부터 다시</button></p>
        </div>
      )}

      {error && <p className="alert" role="alert" style={{ margin: 0 }}>{error}</p>}
    </section>
  );
}
