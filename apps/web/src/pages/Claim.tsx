import { useCallback, useEffect, useState } from "react";
import { api, explainError } from "../api";
import { DocHead } from "../components/Paper";
import { Turnstile } from "../components/Turnstile";
import { manageStore } from "../lib/manage";
import { Link, navigate } from "../router";

type Method = "email" | "site";

/** 회사 등록 + 소유 확인. 같은 도메인 이메일 또는 사이트에 확인 코드 올리기. */
export function Claim() {
  const params = new URLSearchParams(window.location.search);
  const [domain, setDomain] = useState(params.get("domain") ?? "");
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [categories, setCategories] = useState<{ slug: string; name: string }[]>([]);
  const [consent, setConsent] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [method, setMethod] = useState<Method>("email");
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [resetKey, setResetKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [challenge, setChallenge] = useState<{ token: string; meta: string; file: { url: string; content: string } } | null>(null);
  const onToken = useCallback((t: string) => setToken(t), []);

  useEffect(() => {
    api.categories().then((r) => setCategories(r.categories)).catch(() => setCategories([]));
  }, []);

  async function run<T>(fn: () => Promise<T>): Promise<T | null> {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(explainError(e));
      return null;
    } finally {
      setBusy(false);
      setToken("");
      setResetKey((k) => k + 1);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!consent) return setError("필수 동의에 체크해 주세요.");
    if (method === "email") {
      const r = await run(() => api.registerByEmail({ domain, name, categorySlug: category || undefined, email, consentRequired: true, consentMarketing: marketing, turnstileToken: token }));
      if (r) setSent(true);
    } else {
      const r = await run(() => api.siteStart({ domain, name, categorySlug: category || undefined, consentRequired: true, turnstileToken: token }));
      if (r) setChallenge(r);
    }
  }

  async function checkSite() {
    if (!challenge) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.siteCheck(domain, challenge.token);
      manageStore.set(r.domain, r.manageToken);
      navigate(`/manage?domain=${encodeURIComponent(r.domain)}`);
    } catch (e) {
      setError(explainError(e));
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <>
        <DocHead left="소유 확인" right={domain} />
        <h1 className="t1">메일을 보냈습니다</h1>
        <p className="sub">{email}로 보낸 링크를 30분 안에 열어 주세요. 링크는 한 번만 쓸 수 있습니다.</p>
      </>
    );
  }

  if (challenge) {
    return (
      <>
        <DocHead left="소유 확인" right={domain} />
        <h1 className="t1">사이트에 확인 코드를 올려 주세요</h1>
        <p className="sub">둘 중 하나만 하면 됩니다. 코드는 7일 동안 유효합니다.</p>
        <h2 className="t2">방법 1. 홈페이지 &lt;head&gt;에 태그 넣기</h2>
        <p><code>{challenge.meta}</code></p>
        <h2 className="t2">방법 2. 파일 올리기</h2>
        <p className="small">주소: <code>{challenge.file.url}</code></p>
        <p className="small">내용: <code>{challenge.file.content}</code></p>
        <button className="btn" type="button" onClick={checkSite} disabled={busy}>{busy ? "사이트 확인 중…" : "올렸어요, 확인하기"}</button>
        {error && <p className="alert" role="alert">{error}</p>}
      </>
    );
  }

  return (
    <>
      <DocHead left="회사 등록" right="소유 확인" />
      <h1 className="t1">우리 회사로 등록</h1>
      <p className="sub">소유를 확인하면 바로 Claude에게 회사 이름으로 물어 우리 사이트를 찾는지 봐 드려요. 업종을 고르면 매주 업종 질문에서도 찾아요.</p>
      <form onSubmit={submit}>
        <label className="field" htmlFor="c-domain">회사 도메인</label>
        <input className="inp" id="c-domain" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="example.com" required />
        <label className="field" htmlFor="c-name">서비스 이름 (AI 답변에서 찾을 이름)</label>
        <input className="inp" id="c-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required />
        <label className="field" htmlFor="c-cat">업종 (없으면 비워 두세요)</label>
        <select className="inp" id="c-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">해당 업종 없음</option>
          {categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
        </select>
        {categories.length === 0 && <p className="small">측정 중인 업종이 아직 없어요. 이름으로 묻는 진단은 업종 없이도 해요.</p>}

        <fieldset style={{ border: 0, padding: 0, margin: "16px 0 0" }}>
          <legend className="field" style={{ margin: 0 }}>소유 확인 방법</legend>
          <label className="chk"><input type="radio" name="m" checked={method === "email"} onChange={() => setMethod("email")} /> <span>회사 도메인 이메일로 링크 받기</span></label>
          <label className="chk"><input type="radio" name="m" checked={method === "site"} onChange={() => setMethod("site")} /> <span>사이트에 확인 코드 올리기 (회사 메일이 없을 때)</span></label>
        </fieldset>
        {method === "email" && (
          <>
            <label className="field" htmlFor="c-email">이메일 (도메인이 회사와 같아야 함)</label>
            <input className="inp" id="c-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={domain ? `me@${domain}` : "me@example.com"} autoComplete="email" required />
          </>
        )}
        <label className="chk"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> <span>[필수] {method === "email" ? "이메일 등 " : ""}개인정보 수집·이용 동의 <Link to="/privacy">보기</Link></span></label>
        {method === "email" && <label className="chk"><input type="checkbox" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} /> <span>[선택] 매주 측정 결과 메일 받기</span></label>}
        <Turnstile onToken={onToken} resetKey={resetKey} />
        <button className="btn" disabled={busy}>{busy ? "처리 중…" : method === "email" ? "확인 메일 받기" : "확인 코드 받기"}</button>
      </form>
      {error && <p className="alert" role="alert">{error}</p>}
    </>
  );
}
