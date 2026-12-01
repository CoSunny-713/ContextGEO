import { useEffect, useRef, useState } from "react";
import { api, explainError } from "../api";
import { DocHead } from "../components/Paper";
import { manageStore } from "../lib/manage";
import { navigate } from "../router";

/** 매직 링크 착지. 토큰은 URL fragment(#)에 있어 서버 로그·Referer에 남지 않는다. 버튼을 눌러야 소모된다. */
export function Verify() {
  const token = useRef(window.location.hash.slice(1));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    // 주소창에서 토큰 제거
    window.history.replaceState(null, "", "/verify");
  }, []);
  async function confirm() {
    setBusy(true);
    try {
      const r = await api.verifyEmail(token.current);
      manageStore.set(r.domain, r.manageToken);
      // 결과 화면으로 돌아가 이름 진단이 도는 걸 바로 보게 한다
      navigate(`/c/${encodeURIComponent(r.domain)}`);
    } catch (e) {
      setError(explainError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <DocHead left="소유 확인" right="이메일" />
      <h1 className="t1">소유 확인을 마칩니다</h1>
      <p className="sub">아래 버튼을 누르면 이 브라우저가 회사 관리 권한을 받습니다.</p>
      <button className="btn" type="button" onClick={confirm} disabled={busy || !token.current}>{busy ? "확인 중…" : "확인"}</button>
      {!token.current && <p className="alert" role="alert">링크에 확인 코드가 없습니다. 메일의 링크를 그대로 열어 주세요.</p>}
      {error && <p className="alert" role="alert">{error}</p>}
    </>
  );
}
