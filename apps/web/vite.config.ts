import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * 회사 전용 미리보기 빌드(VITE_DEMO=1)는 서버 없이 정적 파일로 공유한다 (파일 수 상한이 있는 곳에 올림).
 * 그래서 글꼴 파일 수만 줄인다: Pretendard는 조각 92개 대신 가변 글꼴 1개, 도장 글꼴은 woff2만.
 * 보이는 모양은 같다. 일반 빌드는 그대로.
 */
const demo = process.env.VITE_DEMO === "1";

/** 도장 글꼴 CSS에서 woff 줄을 뺀 사본을 만든다 (woff2만 남김). node_modules 안 캐시 폴더에 둔다 */
function notoWoff2Only(): string {
  const src = fileURLToPath(new URL("./node_modules/@fontsource/noto-serif-kr/900.css", import.meta.url));
  const dir = fileURLToPath(new URL("./node_modules/.demo-fonts/", import.meta.url));
  mkdirSync(dir, { recursive: true });
  const css = readFileSync(src, "utf8")
    .replace(/,\s*url\([^)]+\.woff\)\s*format\(['"]woff['"]\)/g, "")
    .replace(/url\(\.\/files\//g, "url(../@fontsource/noto-serif-kr/files/");
  const out = `${dir}noto-serif-kr-900-woff2.css`;
  writeFileSync(out, css);
  return out;
}

/** 미리보기 페이지 제목·설명 (공유 링크 목록에서 보이는 글). 회사 이름은 넣지 않는다 (화면 띠에 있음) */
function demoHead(): Plugin {
  return {
    name: "demo-head",
    transformIndexHtml(html) {
      return html
        .replace(/<title>[^<]*<\/title>/, "<title>AI 검색 진단 미리보기 · Context GEO</title>\n    <meta name=\"claude:search\" content=\"한 회사의 AI 검색 노출을 실제 측정 답변으로 보여주는 결과 화면 미리보기. AI에게 물은 질문과 답에 나온 경쟁사 이름으로 시작해 직급 카드, 막힌 단계, 경쟁사만 실린 비교 글, 고칠 곳 목록까지 이어진다. 모바일 앱 화면처럼 생긴 진단 리포트.\" />")
        .replace(/<meta name="description"[^>]*>/, "");
    },
  };
}

export default defineConfig({
  plugins: [react(), ...(demo ? [demoHead()] : [])],
  resolve: demo
    ? {
        alias: {
          "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css": "pretendard/dist/web/variable/pretendardvariable.css",
          "@fontsource/noto-serif-kr/900.css": notoWoff2Only(),
        },
      }
    : undefined,
  test: { environment: "jsdom" },
} as never);
