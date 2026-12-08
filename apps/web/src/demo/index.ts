import type { Report, Screening } from "../api";

/**
 * 회사 하나 전용 미리보기 (VITE_DEMO=1 빌드에서만). 서버 없이 실측 결과 파일 하나로 오프닝부터 결과까지 돈다.
 * 데이터: scripts/demo/site-fixture.ts가 파일럿 실측(jsonl)을 서비스 계산 코드로 바꾼 fixture.json.
 * 실측 데이터는 공개 저장소에 넣지 않는다 (fixture.json은 .gitignore). 파일이 없으면 미리보기를 끈다.
 */
export interface DemoRun { engine: "claude" | "openai"; label: string; model: string; searchMax: number | null; date: string; answers: number }
/** 서비스 자동 점검 밖에서 같이 본 것. 생성 스크립트가 코드로 센 값만 담는다 */
export interface DemoNotes {
  koTitle: string | null;
  koH1: string | null;
  koTerms: { query: string; found: string[]; missing: string[] }[];
  brandAnswers: { prompt: string; similar: string[]; excerpt: string }[];
  priceExampleOnly: boolean;
  pricingLine: string | null;
  koPriceNumbers: string[];
  jsonLd: { home: boolean; ko: boolean };
  readAt: string;
}
export interface DemoView { id: string; run: DemoRun; compare: DemoRun[]; notes?: DemoNotes; report: Report }
export interface DemoFixture {
  generatedAt: string;
  site: { id: string; domain: string; name: string; category: string | null };
  snapshot: {
    readAt: string;
    ko?: { title?: string; h1?: string; description?: string; pricingLine?: string; jsonLd?: boolean };
    sitemap?: string[];
    llmsTxtStatus?: number;
    jsonLd?: boolean;
  };
  views: DemoView[];
}

const files = import.meta.glob<DemoFixture>("./fixture.json", { eager: true, import: "default" });
const fixture: DemoFixture | null = import.meta.env.VITE_DEMO === "1" ? (files["./fixture.json"] ?? null) : null;

export const DEMO = fixture;

/** 지금 보는 측정 (가장 최근 Claude 측정이 기본). 띠에서 바꿀 수 있다 */
let current = fixture ? fixture.views.length - 1 : 0;
const listeners = new Set<() => void>();
export const demoView = {
  get: (): DemoView | null => fixture?.views[current] ?? null,
  index: () => current,
  set: (i: number) => {
    current = i;
    listeners.forEach((f) => f());
  },
  subscribe: (f: () => void) => {
    listeners.add(f);
    return () => listeners.delete(f);
  },
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 미리보기 API: 결과 읽기만 된다. 쓰기(등록·다시 확인 등)는 "demo_readonly" */
export async function demoReport(domain: string): Promise<Report> {
  const v = demoView.get();
  if (!v || domain !== v.report.domain) throw Object.assign(new Error("not_found"), { demo: "not_found" });
  return structuredClone(v.report);
}
export async function demoScreen(domain: string): Promise<Screening> {
  const v = demoView.get()!;
  await wait(600);
  const shown = domain.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
  if (shown !== v.report.domain) throw Object.assign(new Error("demo_other_domain"), { demo: "demo_other_domain" });
  return { ...(v.report.screening as Screening), domain: v.report.domain };
}

/** 오프닝에 쓸 실제 질문과 실제로 가장 많이 나온 이름 3개 (지어낸 이름 아님) */
export function demoOpening(): { question: string; names: [string, string, string]; caption: string } | null {
  const v = demoView.get();
  if (!v) return null;
  const top = (v.report.competitors ?? []).filter((c) => !c.ours).sort((a, b) => b.k - a.k).slice(0, 3).map((c) => c.name);
  const q = v.report.prompts?.[0]?.prompt;
  if (!q || top.length < 3) return null;
  const n = v.report.competitors?.find((c) => !c.ours)?.n ?? v.run.answers;
  return {
    question: q.replace(/[.。]$/, ""),
    names: [top[0]!, top[1]!, top[2]!],
    caption: `실제 측정 ${v.run.date.slice(5).replace("-", "/")} · ${engineName(v.run)} 답변 ${n}개에서 가장 많이 나온 이름`,
  };
}

export function engineName(r: DemoRun): string {
  return r.engine === "openai" ? "ChatGPT API" : "Claude API";
}
export function runLine(r: DemoRun): string {
  const [y, m, d] = r.date.split("-");
  return `${engineName(r)} · ${r.model} · 웹 검색 답변당 최대 ${r.searchMax ?? "?"}회 · ${y}년 ${Number(m)}월 ${Number(d)}일 측정`;
}
