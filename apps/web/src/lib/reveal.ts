/**
 * 직급 공개 연출은 한 번만: 판정 직후 들어온 첫 화면은 "○○는 인턴이에요"(도장 찍힘),
 * 그 뒤 다시 오면 "이번 주는 ○○이에요"(재방문 화면).
 */
const PENDING = "cg:reveal-pending:";
const SEEN = "cg:seen:";

function safe<T>(f: () => T, fallback: T): T {
  try { return f(); } catch { return fallback; }
}

export const revealStore = {
  mark: (domain: string) => safe(() => sessionStorage.setItem(PENDING + domain, "1"), undefined),
  /** 이번 방문이 공개 연출인지. 한 번 읽으면 지운다. */
  consume: (domain: string): boolean =>
    safe(() => {
      const pending = sessionStorage.getItem(PENDING + domain) === "1";
      sessionStorage.removeItem(PENDING + domain);
      const seenBefore = localStorage.getItem(SEEN + domain) !== null;
      if (!seenBefore) localStorage.setItem(SEEN + domain, new Date().toISOString().slice(0, 10));
      return pending || !seenBefore;
    }, true),
};
