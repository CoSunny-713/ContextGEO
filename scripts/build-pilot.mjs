// 파일럿 도구(tools/pilot)가 쓰는 계산 함수를 저장소 packages/core에서 한 파일로 묶는다.
// 본인 PC에는 저장소 없이 pilot 폴더만 있으므로, 점수·범위·출처 갭 계산이 서비스와 똑같은 코드로 돌게 하려는 것.
// 실행: node scripts/build-pilot.mjs  → tools/pilot/geo-core.mjs (생성 파일, 직접 고치지 않는다)
import { build } from "esbuild";
import { execSync } from "node:child_process";

let rev = "unknown";
try {
  rev = execSync("git rev-parse --short HEAD").toString().trim();
} catch { /* git 없음 */ }

await build({
  entryPoints: ["packages/core/src/index.ts"],
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node18",
  outfile: "tools/pilot/geo-core.mjs",
  banner: { js: `// 생성 파일: packages/core (저장소 ${rev} 기준)를 scripts/build-pilot.mjs로 묶은 것. 직접 고치지 마세요.` },
  // zod는 pilot 폴더의 npm install로 받는다 (묶으면 800KB)
  external: ["zod"],
  logLevel: "warning",
});
console.log("tools/pilot/geo-core.mjs ok");

// 사이트 읽기 시험(tools/sitecheck): AI 호출이 없어 zod도 필요 없다. npm install 없이 node만으로 돈다.
await build({
  entryPoints: ["tools/sitecheck/entry.ts"],
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node18",
  outfile: "tools/sitecheck/site-core.mjs",
  banner: { js: `// 생성 파일: packages/core (저장소 ${rev} 기준)를 scripts/build-pilot.mjs로 묶은 것. 직접 고치지 마세요.` },
  logLevel: "warning",
});
console.log("tools/sitecheck/site-core.mjs ok");
