import { useEffect, useRef } from "react";
import { DEMO } from "../demo";

/**
 * Cloudflare Turnstile 위젯. 사이트 키(VITE_TURNSTILE_SITE_KEY)가 없으면 안내만 보여준다 (H5 대기).
 * https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/
 */
declare global {
  interface Window {
    turnstile?: { render: (el: HTMLElement, opts: Record<string, unknown>) => string; reset: (id?: string) => void; remove: (id: string) => void };
  }
}

const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined;
let scriptPromise: Promise<void> | null = null;
function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  scriptPromise ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("turnstile_load_failed"));
    document.head.appendChild(s);
  });
  return scriptPromise;
}

export function Turnstile({ onToken, resetKey, theme = "light" }: { onToken: (t: string) => void; resetKey?: number; theme?: "light" | "dark" }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (DEMO) onToken("demo"); // 미리보기는 서버에 아무것도 보내지 않아 봇 확인이 필요 없다
  }, [onToken, resetKey]);
  useEffect(() => {
    if (DEMO || !SITE_KEY || !ref.current) return;
    let id: string | undefined;
    let alive = true;
    loadScript().then(() => {
      if (!alive || !ref.current || !window.turnstile) return;
      id = window.turnstile.render(ref.current, { sitekey: SITE_KEY, language: "ko", theme, callback: onToken, "expired-callback": () => onToken("") });
    }).catch(() => onToken(""));
    return () => {
      alive = false;
      if (id && window.turnstile) window.turnstile.remove(id);
    };
  }, [onToken, resetKey, theme]);
  if (DEMO) return null;
  if (!SITE_KEY) return <p className="notice">봇 확인(Turnstile) 준비 중이에요. 사이트 키를 등록하면 이 자리에 확인 상자가 나와요.</p>;
  return <div ref={ref} style={{ minHeight: 65 }} />;
}
