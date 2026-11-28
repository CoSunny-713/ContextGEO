// P3-10: SQL은 바인딩(?)만. prepare()에 템플릿 보간(${})이나 문자열 연결(+)이 있으면 실패.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const roots = ["apps/worker/src"];
const bad = [];
function walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith(".ts")) {
      const src = readFileSync(p, "utf8");
      for (const m of src.matchAll(/\.prepare\(\s*(`[^`]*`|"[^"]*"|'[^']*')\s*([+,)])/g)) {
        if (m[1].startsWith("`") && m[1].includes("${")) bad.push(`${p}: template interpolation in SQL`);
        if (m[2] === "+") bad.push(`${p}: string concatenation in SQL`);
      }
      for (const m of src.matchAll(/\.prepare\(\s*([a-zA-Z_][\w.]*)\s*\)/g)) bad.push(`${p}: non-literal SQL (${m[1]})`);
    }
  }
}
roots.forEach(walk);
if (bad.length) {
  console.error(bad.join("\n"));
  process.exit(1);
}
console.log("lint-sql: ok");
