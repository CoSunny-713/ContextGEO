import { Home } from "./pages/Home";
import { Report } from "./pages/Report";
import { Claim } from "./pages/Claim";
import { Verify } from "./pages/Verify";
import { Manage } from "./pages/Manage";
import { Method } from "./pages/Method";
import { Privacy } from "./pages/Privacy";
import { Link, usePath } from "./router";
import { DEMO } from "./demo";
import { DemoSwitch, useDemoIndex } from "./demo/DemoSwitch";

function route(path: string) {
  const c = /^\/c\/([^/]+)(\/detail)?\/?$/.exec(path);
  if (c) return <Report domain={decodeURIComponent(c[1]!)} detail={!!c[2]} />;
  switch (path) {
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
  const run = useDemoIndex(); // 미리보기에서 측정을 바꾸면 화면을 새로 그린다
  if (path === "/") return <Home key={run} />; // 어두운 오프닝은 자체 머리·꼬리를 씀
  return (
    <div className="sheet" key={run}>
      <header className="masthead">
        <Link to="/" className="logo">Context GEO</Link>
        <nav aria-label="주요 메뉴">
          <Link to="/method">측정 방법</Link>
          {!DEMO && <Link to="/claim">회사 등록</Link>}
        </nav>
      </header>
      <main>{route(path)}</main>
      <footer className="colophon">
        <DemoSwitch />
        <span>AI 답변 분석은 Claude API 기준이며 AI 생성 결과입니다.</span>
        <Link to="/privacy">개인정보 처리방침</Link>
      </footer>
    </div>
  );
}
