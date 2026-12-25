// 사이트에서 읽어 가기 시험. 공개 사이트 여러 곳에 서비스와 같은 규칙을 돌려 다섯 가지가 얼마나 읽히는지 본다.
// AI를 부르지 않는다. 돈이 들지 않고 키도 필요 없다. npm install 없이 node 18 이상이면 된다.
//   node sitecheck.mjs --dry            읽을 주소만 보여 준다 (요청 0)
//   node sitecheck.mjs                  sites.txt를 읽어 돌린다
//   node sitecheck.mjs --sites my.txt   다른 목록
// 읽는 규칙: https 공개 주소만, robots.txt가 막은 쪽과 robots.txt를 못 읽은 사이트는 읽지 않는다(우회 없음),
// 사이트당 최대 6번 요청, 요청 사이 1.5초, 본문은 저장하지 않고 찾은 글자 80자까지만 남긴다.
import { readFileSync, writeFileSync } from "node:fs";
import { checkReadability, FACT_IDS, findDetailPath, findFactPages, guessKind, readFacts, robotsDisallows, siteSignals } from "./site-core.mjs";

const UA = "ContextGEO-Checker";
const GAP_MS = 1500;
const TIMEOUT_MS = 8000;
const MAX_BYTES = 600_000;
const EXTRA_BYTES = 300_000;
const EXTRA_PAGES = 3;
const FACT_NAME = { what: "하는 일", price: "가격", trial: "무료 체험·샘플", where: "연동·파는 곳", cancel: "해지·환불" };

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const sitesFile = opt("--sites", new URL("./sites.txt", import.meta.url));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bare = (h) => h.toLowerCase().replace(/^www\./, "");

export function parseSites(text) {
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    if (!line) continue;
    try {
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(line) && !/^https:\/\//i.test(line)) throw new Error("https만");
      const u = new URL(/^https:\/\//i.test(line) ? line : `https://${line}`);
      if (u.protocol !== "https:" || u.port || u.username) throw new Error("https만");
      out.push({ host: u.hostname.toLowerCase(), path: u.pathname + u.search });
    } catch {
      console.error(`건너뜀 (주소를 읽지 못함): ${line}`);
    }
  }
  return out;
}

let lastAt = 0;
/** 같은 사이트 안에서만 따라간다. 본문은 maxBytes까지만. */
async function get(host, path, maxBytes) {
  const wait = lastAt + GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  let url = new URL(`https://${host}${path}`);
  try {
    for (let hop = 0; hop <= 3; hop++) {
      if (url.protocol !== "https:" || bare(url.hostname) !== bare(host) && !bare(url.hostname).endsWith(`.${bare(host)}`)) return { ok: false, reason: "redirect_offsite" };
      lastAt = Date.now();
      const res = await fetch(url, { headers: { "user-agent": UA, accept: "text/html,*/*;q=0.5" }, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        url = new URL(res.headers.get("location"), url);
        continue;
      }
      const reader = res.body?.getReader();
      const chunks = [];
      let size = 0;
      let truncated = false;
      while (reader) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        size += value.length;
        if (size >= maxBytes) {
          truncated = true;
          await reader.cancel();
          break;
        }
      }
      const body = new TextDecoder("utf-8").decode(Buffer.concat(chunks).subarray(0, maxBytes));
      return { ok: true, status: res.status, url: url.toString(), body, truncated };
    }
    return { ok: false, reason: "too_many_redirects" };
  } catch (e) {
    return { ok: false, reason: e?.name === "TimeoutError" ? "timeout" : "network" };
  }
}

export async function checkSite({ host, path }) {
  const domain = bare(host);
  const out = { site: host, input: path, kind: null, pagesRead: [], facts: [], shopItems: null, platform: null, skipped: null };
  const robots = await get(host, "/robots.txt", 64_000);
  // robots.txt가 없으면(4xx) 전체 허용. 그 밖에 못 읽으면 읽지 않는다
  if (!robots.ok || (robots.status !== 200 && !(robots.status >= 400 && robots.status < 500))) return { ...out, skipped: `robots.txt를 읽지 못함 (${robots.ok ? robots.status : robots.reason})` };
  const rules = robots.status === 200 ? robots.body : "";
  const read = async (p, max) => {
    if (robotsDisallows(rules, UA, p)) return { ok: false, reason: "robots" };
    const got = await get(host, p, max);
    return got.ok && got.status !== 200 ? { ok: false, reason: `http_${got.status}` } : got;
  };
  const first = await read(path, MAX_BYTES);
  if (!first.ok) return { ...out, skipped: `첫 쪽을 읽지 못함 (${first.reason})` };
  const sources = [{ url: first.url, html: first.body, truncated: first.truncated, purpose: path === "/" ? "home" : "input" }];
  const more = findFactPages(first.body, domain);
  const kind = guessKind(first.body, path, more);
  const done = new Set([path]);
  let main = first;
  if (path === "/") {
    const detail = findDetailPath(first.body, domain, kind);
    if (detail) {
      const got = await read(detail, MAX_BYTES);
      done.add(detail);
      if (got.ok) {
        main = got;
        sources.push({ url: got.url, html: got.body, truncated: got.truncated, purpose: kind === "shop" ? "product" : "price" });
      }
    }
  }
  for (const p of more.filter((x) => !done.has(x.path)).slice(0, EXTRA_PAGES)) {
    const got = await read(p.path, EXTRA_BYTES);
    if (got.ok) sources.push({ url: got.url, html: got.body, truncated: got.truncated, purpose: p.purpose });
  }
  return {
    ...out,
    kind,
    platform: siteSignals(first.body).platform,
    pagesRead: sources.map((s) => ({ url: s.url, purpose: s.purpose, truncated: s.truncated })),
    facts: readFacts(sources),
    // 가게에만 묻는 항목 (배송, 후기 수). 상품 쪽을 읽었을 때만
    shopItems: kind === "shop" ? checkReadability(main.body, { kind, truncated: main.truncated }).filter((i) => ["body", "shipping", "reviews"].includes(i.id)).map(({ id, status, value }) => ({ id, status, value })) : null,
  };
}

const MARK = { pass: "O", fail: "X", unknown: "?" };
export function report(results) {
  const ran = results.filter((r) => !r.skipped);
  const lines = [`# 사이트에서 읽어 가기 시험`, ``, `읽은 사이트 ${ran.length}곳, 건너뛴 사이트 ${results.length - ran.length}곳. AI 호출 0. O 찾음, X 못 찾음, ? 모름(끝까지 못 읽음).`, ``];
  lines.push(`| 사이트 | 짐작한 종류 | 읽은 쪽 | ${FACT_IDS.map((id) => FACT_NAME[id]).join(" | ")} |`, `|---|---|---|${FACT_IDS.map(() => "---").join("|")}|`);
  for (const r of ran) lines.push(`| ${r.site} | ${r.kind === "shop" ? "가게" : "서비스"} | ${r.pagesRead.length} | ${FACT_IDS.map((id) => MARK[r.facts.find((f) => f.id === id).status]).join(" | ")} |`);
  lines.push(``, `## 항목별로 찾은 곳 수`);
  for (const id of FACT_IDS) lines.push(`- ${FACT_NAME[id]}: ${ran.filter((r) => r.facts.find((f) => f.id === id).status === "pass").length} / ${ran.length}`);
  lines.push(``, `## 찾은 글자 (규칙이 맞게 읽었는지 눈으로 확인)`);
  for (const r of ran) {
    lines.push(``, `### ${r.site}`, `읽은 쪽: ${r.pagesRead.map((p) => `${p.purpose} ${p.url}`).join(", ")}`);
    for (const f of r.facts) lines.push(`- ${FACT_NAME[f.id]}: ${f.status === "pass" ? `${f.evidence}  (${f.page})` : MARK[f.status]}`);
  }
  if (results.length > ran.length) {
    lines.push(``, `## 건너뛴 사이트`);
    for (const r of results.filter((x) => x.skipped)) lines.push(`- ${r.site}: ${r.skipped}`);
  }
  return lines.join("\n") + "\n";
}

if (process.argv[1]?.endsWith("sitecheck.mjs")) {
  const sites = parseSites(readFileSync(sitesFile, "utf8"));
  if (flag("--dry")) {
    console.log(`사이트 ${sites.length}곳, 최대 ${sites.length * 6}번 요청, 약 ${Math.ceil((sites.length * 6 * GAP_MS) / 60000)}분 이내. 비용 0.`);
    for (const s of sites) console.log(`  https://${s.host}${s.path}`);
  } else {
    const results = [];
    for (const s of sites) {
      const r = await checkSite(s);
      results.push(r);
      console.log(r.skipped ? `${s.host}: 건너뜀, ${r.skipped}` : `${s.host}: ${r.facts.map((f) => MARK[f.status]).join("")} (${r.pagesRead.length}쪽)`);
    }
    const day = new Date().toISOString().slice(0, 10);
    writeFileSync(`sitecheck_${day}.json`, JSON.stringify(results, null, 1));
    writeFileSync(`sitecheck_${day}.md`, report(results));
    console.log(`\n저장: sitecheck_${day}.md, sitecheck_${day}.json`);
  }
}
