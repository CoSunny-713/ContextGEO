/** 관리 토큰은 이 브라우저에만 저장 (서버엔 해시만 있음). 분석·로그로 보내지 않는다. */
const key = (domain: string) => `cg:manage:${domain}`;
export const manageStore = {
  get: (domain: string) => window.localStorage.getItem(key(domain)),
  set: (domain: string, token: string) => window.localStorage.setItem(key(domain), token),
  clear: (domain: string) => window.localStorage.removeItem(key(domain)),
};
