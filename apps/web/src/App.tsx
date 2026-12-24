import { Home } from "./pages/Home";
import { Report } from "./pages/Report";
import { Claim } from "./pages/Claim";
import { Verify } from "./pages/Verify";
import { Manage } from "./pages/Manage";
import { Method } from "./pages/Method";
import { Privacy } from "./pages/Privacy";
import { Ready } from "./pages/Ready";
import { Link, usePath } from "./router";

function route(path: string) {
  const c = /^\/c\/([^/]+)\/?$/.exec(path);
  if (c) return <Report domain={decodeURIComponent(c[1]!)} />;
  switch (path) {
    case "/ready": return <Ready />;
    case "/claim": return <Claim />;
    case "/verify": return <Verify />;
    case "/manage": return <Manage />;
    case "/method": return <Method />;
    case "/privacy": return <Privacy />;
    default: return <><h1 className="t1">없는 페이지입니다</h1><Link to="/">처음으로</Link></>;
  }
}

export function App() {
  const path = usePath();
  if (path === "/") return <Home />; // 어두운 오프닝은 자체 머리·꼬리를 씀
  return (
    <div className="sheet">
      <header className="masthead">
        <Link to="/" className="logo">Context GEO</Link>
        <nav aria-label="주요 메뉴">
          <Link to="/ready">AI 비서 점검</Link>
          <Link to="/method">측정 방법</Link>
          <Link to="/claim">회사 등록</Link>
        </nav>
      </header>
      <main>{route(path)}</main>
      <footer className="colophon">
        {path !== "/ready" && <span>AI 답변 분석은 Claude API 기준이며 AI 생성 결과입니다.</span>}
        <Link to="/privacy">개인정보 처리방침</Link>
      </footer>
    </div>
  );
}
