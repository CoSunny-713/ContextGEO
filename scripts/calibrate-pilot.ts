/**
 * 파일럿 결과로 변별력 확인 + 만점 기준 보정 (API 호출 없음, 저장된 결과만 읽음).
 * 실행: pnpm calibrate:pilot <pilot_results.jsonl> [identities.json]
 *
 * 한계 (리포트에 같이 출력):
 * - 추천도는 판정 모델 없이 '언급'으로 대신한다(상한값). 실제 추천도는 이보다 낮거나 같다.
 * - "회의록"처럼 일반 명사인 브랜드는 문자열 매칭이 과대 집계된다 → 사람이 원문으로 재확인.
 * - 서류 점수는 사이트를 읽어야 해서 0으로 두고 비교한다(두 그룹 동일 조건).
 */
import { readFileSync } from "node:fs";
import {
  calibrateFullAt, computeScore, discrimination, isOwnDomain, mentions, wilson, type CompanyIdentity, type ResponseObs,
} from "../packages/core/src/index.ts";

interface Row { kind: "category" | "brand" | "longtail"; qid: string; rep: number; company?: string; text?: string; citations?: string[]; error?: string }
interface Ident extends CompanyIdentity { group: "control" | "new" }

const [, , resultsPath, identPath = new URL("./pilot-identities.json", import.meta.url).pathname] = process.argv;
if (!resultsPath) {
  console.error("usage: pnpm calibrate:pilot <pilot_results.jsonl> [identities.json]");
  process.exit(1);
}
const rows: Row[] = readFileSync(resultsPath, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((r: Row) => !r.error && typeof r.text === "string");
const raw = JSON.parse(readFileSync(identPath, "utf8")) as Record<string, Ident | string>;
const ids = Object.entries(raw).filter((e): e is [string, Ident] => typeof e[1] === "object");

const category = rows.filter((r) => r.kind === "category");
const pct = (x: number) => `${Math.round(x * 100)}%`;

const table: string[] = ["| 회사 | 그룹 | 카테고리 발견 | 범위(95%) | 자사 인용 | 브랜드 질문 인식 | 용도 질문 언급 | 총점(서류 0, 추천=언급 대체) |", "| --- | --- | --- | --- | --- | --- | --- | --- |"];
const perCompany = ids.map(([id, who]) => {
  const obs: ResponseObs[] = category.map((r) => {
    const cites = (r.citations ?? []).filter((u) => u.startsWith("https://"));
    const m = mentions(r.text!, who);
    return { promptId: r.qid, mentioned: m, recommended: m, hasCitations: cites.length > 0, citesOwnDomain: who.domain ? cites.some((u) => isOwnDomain(u, who.domain)) : false };
  });
  const brand = rows.find((r) => r.kind === "brand" && r.company === id);
  const longtail = rows.find((r) => r.kind === "longtail" && r.company === id);
  const brandKnown = brand ? mentions(brand.text!, who) && !/(정보를 찾을 수 없|확인되지 않|알 수 없|모르겠)/.test(brand.text!) : null;
  return { id, who, obs, brandKnown, longtailMention: longtail ? mentions(longtail.text!, who) : null };
});

const rate = (o: ResponseObs[], f: (x: ResponseObs) => boolean) => (o.length ? o.filter(f).length / o.length : 0);
const controls = perCompany.filter((c) => c.who.group === "control");
const cfg = calibrateFullAt(
  {
    discovery: controls.map((c) => rate(c.obs, (x) => x.mentioned)),
    recommendation: controls.map((c) => rate(c.obs, (x) => x.recommended)),
    citation: controls.filter((c) => c.who.domain).map((c) => {
      const w = c.obs.filter((x) => x.hasCitations);
      return w.length ? w.filter((x) => x.citesOwnDomain).length / w.length : 0;
    }),
  },
  { version: "s2-pilot-candidate" },
);

const scored = perCompany.map((c) => {
  const before = computeScore({ docsPassed: 0, responses: c.obs, claims: null });
  const after = computeScore({ docsPassed: 0, responses: c.obs, claims: null }, { config: cfg });
  const k = c.obs.filter((x) => x.mentioned).length;
  const w = wilson(k, c.obs.length);
  table.push(`| ${c.who.name} | ${c.who.group === "control" ? "대조군" : "신생"} | ${k}/${c.obs.length} | ${pct(w.low)}~${pct(w.high)} | ${c.who.domain ? c.obs.filter((x) => x.citesOwnDomain).length : "도메인 미입력"} | ${c.brandKnown === null ? "-" : c.brandKnown ? "인식" : "모름"} | ${c.longtailMention === null ? "-" : c.longtailMention ? "언급" : "없음"} | ${before.total.toFixed(1)} → ${after.total.toFixed(1)} |`);
  return { group: c.who.group, before: before.total, after: after.total };
});

const repBefore = discrimination(scored.filter((s) => s.group === "control").map((s) => s.before), scored.filter((s) => s.group === "new").map((s) => s.before));
const repAfter = discrimination(scored.filter((s) => s.group === "control").map((s) => s.after), scored.filter((s) => s.group === "new").map((s) => s.after));

console.log(`# 파일럿 변별력 리포트\n\n카테고리 응답 ${category.length}개, 오류 제외.\n`);
console.log(table.join("\n"));
console.log(`\n## 만점 기준 후보 (대조군 상위 분위, 하한 15%)\n`);
for (const k of ["discovery", "recommendation", "citation"] as const) console.log(`- ${cfg.metrics[k].label}: ${pct(cfg.metrics[k].fullAt)}`);
console.log(`\n## 변별력\n\n| | 대조군 평균 | 신생 평균 | 차이 | 완전 분리 | 판정 |\n| --- | --- | --- | --- | --- | --- |`);
console.log(`| 현재 기준(s1) | ${repBefore.controlMean.toFixed(1)} | ${repBefore.newMean.toFixed(1)} | ${repBefore.gap.toFixed(1)} | ${repBefore.separated ? "예" : "아니오"} | ${repBefore.verdict} |`);
console.log(`| 보정 후보(s2) | ${repAfter.controlMean.toFixed(1)} | ${repAfter.newMean.toFixed(1)} | ${repAfter.gap.toFixed(1)} | ${repAfter.separated ? "예" : "아니오"} | ${repAfter.verdict} |`);
console.log(`\n한계: 추천도는 언급으로 대신(상한), 서류 0점 고정, 일반 명사 브랜드("회의록")는 문자열 매칭 과대 가능 → 원문 확인 필요. 표본은 대조군 ${controls.length}곳이라 기준값은 잠정.`);
