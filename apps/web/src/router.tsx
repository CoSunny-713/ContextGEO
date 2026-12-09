import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { DEMO } from "./demo";

/**
 * 작은 경로 라우터 (의존성 없이). Worker assets가 SPA fallback을 처리한다.
 * 미리보기 빌드는 정적 파일 하나로 열리므로(주소 경로를 못 씀) 경로를 메모리에만 둔다.
 */
let memoryPath = "/";
const currentPath = () => (DEMO ? memoryPath : window.location.pathname);

export function navigate(to: string) {
  if (DEMO) memoryPath = to;
  else window.history.pushState(null, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo(0, 0);
}

export function usePath(): string {
  const [path, setPath] = useState(currentPath());
  useEffect(() => {
    const on = () => setPath(currentPath());
    window.addEventListener("popstate", on);
    return () => window.removeEventListener("popstate", on);
  }, []);
  return path;
}

export function Link({ to, children, className }: { to: string; children: ReactNode; className?: string }) {
  return (
    <a
      href={to}
      className={className}
      onClick={(e: MouseEvent) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}
