import { safeFetch } from "./fetcher";

/**
 * 사이트 소유 확인: 발급한 토큰을 홈페이지 meta 태그 또는 /.well-known 파일에 올리면 확인.
 *   <meta name="contextgeo-verification" content="TOKEN">
 *   https://도메인/.well-known/contextgeo-verification.txt  (본문에 TOKEN)
 * Google Search Console의 HTML 태그·파일 확인과 같은 방식.
 */
export const VERIFY_META_NAME = "contextgeo-verification";
export const VERIFY_FILE_PATH = "/.well-known/contextgeo-verification.txt";

export function metaHasToken(html: string, token: string): boolean {
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const name = /name\s*=\s*["']?([^"'\s>]+)/i.exec(tag)?.[1]?.toLowerCase();
    const content = /content\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1]?.trim();
    if (name === VERIFY_META_NAME && content === token) return true;
  }
  return false;
}

export async function siteHasToken(domain: string, token: string, fetcher: typeof fetch): Promise<"meta" | "file" | null> {
  const [file, home] = await Promise.all([safeFetch(domain, VERIFY_FILE_PATH, fetcher), safeFetch(domain, "/", fetcher)]);
  if (file.ok && file.page.status === 200 && file.page.body.split(/\s+/).includes(token)) return "file";
  if (home.ok && home.page.status === 200 && metaHasToken(home.page.body, token)) return "meta";
  return null;
}
