import { useCallback, useEffect, useRef, useState } from "react";
import { api, explainError, type Screening } from "../api";
import { Breakable, Character, initialOf } from "../components/Character";
import { Turnstile } from "../components/Turnstile";
import { openingSeen, pickOpening, type Opening } from "../lib/openings";
import { DEMO, demoOpening } from "../demo";
import { DemoBar } from "../demo/DemoBar";
import { revealStore } from "../lib/reveal";
import { Link, navigate } from "../router";

/**
 * 첫 화면 = 어두운 오프닝 장면 (예상도 오프닝 1·2·3).
 * 누가 AI한테 추천을 묻고, 답에 다른 회사 이름만 하나씩 뜬 뒤, 빈 줄이 우리 회사 입력칸이 된다.
 * 장면은 첫 방문에만 재생(건너뛰기 항상 있음), 다시 오면 입력칸부터.
 */
const reduced = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export function Home() {
  // 미리보기: 지어낸 이름 대신 실제 측정 질문과 실제로 가장 많이 나온 이름. 매번 처음부터 재생
  const [demo] = useState(() => (DEMO ? demoOpening() : null));
  const [opening] = useState<Opening>(() => (demo ? { slug: "demo", question: demo.question, names: demo.names } : pickOpening(window.location.search)));
  const Q = opening.question;
  const skipScene = (!demo && openingSeen.get()) || reduced();
  const [n, setN] = useState(skipScene ? Q.length : 0);
  const [k, setK] = useState(skipScene ? 4 : 0);
  const timer = useRef<number | undefined>(undefined);

  const play = useCallback(() => {
    window.clearTimeout(timer.current);
    if (reduced()) { setN(Q.length); setK(4); return; }
    setN(0);
    setK(0);
    let i = 0;
    const step = (s: number) => {
      setK(s);
      if (s < 4) timer.current = window.setTimeout(() => step(s + 1), s === 3 ? 700 : 450);
      else openingSeen.set();
    };
    const type = () => {
      i += 1;
      setN(i);
      timer.current = i < Q.length ? window.setTimeout(type, 80) : window.setTimeout(() => step(1), 500);
    };
    timer.current = window.setTimeout(type, 400);
  }, [Q]);

  useEffect(() => {
    if (!skipScene) play();
    return () => window.clearTimeout(timer.current);
  }, [play, skipScene]);

  const skip = () => {
    window.clearTimeout(timer.current);
    setN(Q.length);
    setK(4);
    openingSeen.set();
  };

  // 입력·판정
  const [domain, setDomain] = useState(DEMO ? DEMO.site.domain : "");
  const [token, setToken] = useState("");
  const [resetKey, setResetKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [judging, setJudging] = useState<{ domain: string; started: number; result: Screening | null } | null>(null);
  const onToken = useCallback((t: string) => setToken(t), []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const shown = domain.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
    setJudging({ domain: shown, started: Date.now(), result: null });
    try {
      const result = await api.screen(domain, token);
      setJudging({ domain: result.domain, started: Date.now(), result });
    } catch (err) {
      setError(explainError(err));
      setJudging(null);
    } finally {
      setToken("");
      setResetKey((x) => x + 1); // Turnstile 토큰은 1회용
    }
  }

  if (judging) return <Judging domain={judging.domain} result={judging.result} />;

  return (
    <div className="night">
      <DemoBar dark />
      <div className="wrap">
        <header>
          <span className="logo">Context GEO</span>
          {k < 4 ? <button type="button" className="skip" onClick={skip}>건너뛰기</button> : <button type="button" className="ghost" onClick={play}>다시 보기</button>}
        </header>
        <div className="scene">
          <div className="lbl">{demo ? "AI한테 이렇게 물었어요" : "누가 AI한테 물었어요"}</div>
          <div className="q" aria-live="off">{Q.slice(0, n)}{k < 4 && <span className="caret" aria-hidden="true" />}</div>
          <div className="answers">
            {k >= 1 && <div className="lbl">{demo ? "답변에 가장 자주 나온 이름" : "AI의 대답"}</div>}
            {opening.names.map((name, i) => (k >= i + 1 ? <div className="name" key={name}>{name}</div> : null))}
          </div>
          {k >= 4 && (
            <form className="ask" onSubmit={submit}>
              <label className="visually-hidden" htmlFor="domain">우리 회사 링크</label>
              <input className="big-inp" id="domain" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="우리 회사는요?" inputMode="url" autoComplete="url" autoCapitalize="none" spellCheck={false} required />
              <Turnstile onToken={onToken} resetKey={resetKey} theme="dark" />
              <button className="pill" type="submit">내 직급 보기</button>
              {error && <p className="alert" role="alert">{error}</p>}
              <p className="hint">인턴일까, 사장일까. 링크만 넣으면 AI가 읽기 좋은 사이트인지와 최근 Claude 답변에 나오는지 확인해요. 무료.</p>
            </form>
          )}
        </div>
        <div className="foot">
          <span>{demo ? demo.caption : "화면 속 회사는 지어낸 예시예요 · Claude API로 측정"}</span>
          <Link to="/method">측정 방법</Link>
          <Link to="/privacy">개인정보 처리방침</Link>
        </div>
      </div>
    </div>
  );
}

/** 예상도 "링크 직후: 직급 판정 중". 결과를 바로 주지 않고 한 박자 쉰다. 단계는 실제 요청 하나가 끝나야 모두 '끝'. */
function Judging({ domain, result }: { domain: string; result: Screening | null }) {
  const [t, setT] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const id = window.setInterval(() => setT(Date.now() - start), 200);
    return () => window.clearInterval(id);
  }, []);
  const done = result !== null;
  const steps = [
    { label: "사이트 훑어보기", at: 0 },
    { label: "사이트 기본기 확인", at: 700 },
    { label: "최근 AI 답변에서 찾기", at: 1400 },
  ];
  const ready = done && t >= 2100;
  const current = ready ? 3 : steps.filter((s) => t >= s.at).length - 1;
  const reveal = () => {
    revealStore.mark(domain);
    navigate(`/c/${encodeURIComponent(domain)}`);
  };
  return (
    <div className="sheet">
      <DemoBar />
      <header className="masthead"><Link to="/" className="logo">Context GEO</Link></header>
      <main>
        <div className="card-box">
          <div className="avatar"><Character rank="intern" initial={initialOf(domain)} hidden label={`아직 직급이 가려진 ${domain}`} /></div>
          <div className="kv">
            <div><span className="k">이름</span><span className="v"><Breakable text={domain} /></span></div>
            <div><span className="k">직급</span><span className="v brand">?</span></div>
          </div>
        </div>
        <div className="stack-sm">
          <h1 className="t1">{`${domain}의\n직급은…`}</h1>
          <p className="sub" aria-live="polite">{ready ? "판정이 끝났어요." : "사이트와 최근 AI 답변을 확인하고 있어요."}</p>
        </div>
        <div className="line-list">
          {steps.map((s, i) => (
            <div className="step" key={s.label} data-state={i < current || ready ? "done" : i === current ? "current" : "next"}>
              <span>{s.label}</span>
              <em>{i < current || ready ? "끝" : i === current ? "하는 중" : ""}</em>
            </div>
          ))}
          <div className="step" data-state={ready ? "current" : "next"}><span>직급 공개</span><em>{ready ? "준비됨" : ""}</em></div>
        </div>
        <button className="btn brand" type="button" disabled={!ready} onClick={reveal}>직급 보기</button>
      </main>
    </div>
  );
}
