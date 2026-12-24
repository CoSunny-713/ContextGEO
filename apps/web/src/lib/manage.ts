/** 관리 토큰은 이 브라우저에만 저장 (서버엔 해시만 있음). 분석·로그로 보내지 않는다. 저장소를 못 쓰는 곳(샌드박스 iframe 등)에서는 없음으로 본다. */
const key = (domain: string) => `cg:manage:${domain}`;
const safe = <T,>(f: () => T, fallback: T): T => {
  try { return f(); } catch { return fallback; }
};
export const manageStore = {
  get: (domain: string): string | null => safe(() => window.localStorage.getItem(key(domain)), null),
  set: (domain: string, token: string) => safe(() => window.localStorage.setItem(key(domain), token), undefined),
  clear: (domain: string) => safe(() => window.localStorage.removeItem(key(domain)), undefined),
};
