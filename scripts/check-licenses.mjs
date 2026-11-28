// P0-4: 런타임 의존성 라이선스 허용목록. 새 라이선스가 나오면 실패 → DECISIONS.md에 근거를 적고 추가.
import { execSync } from "node:child_process";
const ALLOWED = new Set(["MIT", "ISC", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "MPL-2.0", "OFL-1.1", "0BSD", "Unlicense"]);
const out = JSON.parse(execSync("pnpm licenses list --json --prod", { encoding: "utf8" }));
const bad = Object.entries(out).filter(([lic]) => !ALLOWED.has(lic)).flatMap(([lic, pkgs]) => pkgs.map((p) => `${p.name}: ${lic}`));
if (bad.length) {
  console.error("허용되지 않은 라이선스:\n" + bad.join("\n"));
  process.exit(1);
}
console.log("licenses: ok (" + Object.keys(out).join(", ") + ")");
