import { describe, expect, it } from "vitest";
import { clusteredRate, compareRates, compareTotals, estimateIcc, wilsonReal } from "../src/interval";
import { diagnose, stageOf, type StoredResponse } from "../src/observe";
import { wilson } from "../src/wilson";

const obs = (perPrompt: number[][]) => perPrompt.flatMap((hits, i) => hits.map((h) => ({ cluster: `P${i}`, hit: h === 1 })));

describe("clusteredRate (레드팀 2-1)", () => {
  it("상관이 완전하면(같은 질문은 늘 같은 답) ICC ≈ 1, 실효 표본 = 질문 수", () => {
    const o = obs([[1, 1], [1, 1], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0]]);
    expect(estimateIcc(o)).toBeCloseTo(1, 5);
    const c = clusteredRate(o);
    expect(c.nEff).toBeCloseTo(10, 5);
    expect(c.rate).toBeCloseTo(0.2, 10);
  });
  it("추정 ICC가 하한보다 작으면 하한을 쓴다 → 범위를 응답 수 그대로보다 좁히지 않는다", () => {
    const o = obs([[1, 0], [0, 1], [1, 0], [0, 1], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0]]);
    const c = clusteredRate(o, 0.3);
    expect(c.icc).toBe(0.3);
    expect(c.deff).toBeCloseTo(1.3, 10);
    const naive = wilson(4, 20);
    expect(c.interval.high - c.interval.low).toBeGreaterThan(naive.high - naive.low);
  });
  it("20개 중 0번이어도 위쪽 범위는 0이 아니다", () => {
    const c = clusteredRate(obs(Array.from({ length: 10 }, () => [0, 0])));
    expect(c.interval.low).toBe(0);
    expect(c.interval.high).toBeGreaterThan(0.16); // 응답 독립 가정(16%)보다 넓다
  });
  it("wilsonReal는 정수 표본에서 wilson과 같다", () => {
    expect(wilsonReal(0.4, 20)).toEqual(wilson(8, 20));
  });
});

describe("compareRates (레드팀 2-2)", () => {
  const week = (k: number) => clusteredRate(obs(Array.from({ length: 10 }, (_, i) => [i * 2 < k ? 1 : 0, i * 2 + 1 < k ? 1 : 0])));
  it("20개 중 4번 → 6번은 우연 범위 안", () => expect(compareRates(week(6), week(4))).toBe("same"));
  it("20개 중 0번 → 12번은 오름", () => expect(compareRates(week(12), week(0))).toBe("up"));
  it("20개 중 14번 → 2번은 내림", () => expect(compareRates(week(2), week(14))).toBe("down"));
  it("총점: 범위가 겹칠 만큼 가까우면 같음", () => {
    expect(compareTotals({ total: 21, low: 14, high: 29 }, { total: 16, low: 10, high: 23 })).toBe("same");
    expect(compareTotals({ total: 45, low: 40, high: 50 }, { total: 16, low: 12, high: 20 })).toBe("up");
  });
});

describe("stageOf / diagnose (진단)", () => {
  const who = { name: "샘플노트", aliases: [], domain: "samplenote.example.com" };
  const base: StoredResponse = { promptId: "C1", text: "플랜에이노트를 추천합니다", citationUrls: [], recommended: ["플랜에이노트"], search: { searched: true, queries: ["회의록 앱 추천"], results: [{ url: "https://review.example.com/a" }], error: null } };
  it("검색 안 함 / 결과에 없음 / 결과에 있지만 인용 안 됨 / 언급됐지만 추천 아님 / 추천됨", () => {
    expect(stageOf({ ...base, search: { searched: false, queries: [], results: [], error: null } }, who)).toBe("no_search");
    expect(stageOf(base, who)).toBe("not_found");
    expect(stageOf({ ...base, search: { ...base.search!, results: [{ url: "https://samplenote.example.com/pricing" }] } }, who)).toBe("found_not_cited");
    expect(stageOf({ ...base, text: "샘플노트도 있지만 유료" }, who)).toBe("mentioned_not_recommended");
    expect(stageOf({ ...base, text: "샘플노트 추천", recommended: ["샘플노트"] }, who)).toBe("recommended");
  });
  it("잘린 답변·검색 오류는 판단에서 뺀다, 옛 답변은 unknown", () => {
    expect(stageOf({ ...base, truncated: true }, who)).toBe("excluded");
    // 검색 한도 초과: 앞선 검색 결과가 있으면 정상 답변(표본 유지), 결과가 없으면 제외
    expect(stageOf({ ...base, search: { ...base.search!, error: "max_uses_exceeded" } }, who)).toBe("not_found");
    expect(stageOf({ ...base, text: "샘플노트 추천", recommended: ["샘플노트"], search: { ...base.search!, error: "max_uses_exceeded" } }, who)).toBe("recommended");
    expect(stageOf({ ...base, search: { ...base.search!, results: [], error: "max_uses_exceeded" } }, who)).toBe("excluded");
    // 그 밖의 검색 오류는 결과가 있어도 제외
    expect(stageOf({ ...base, search: { ...base.search!, error: "unavailable" } }, who)).toBe("excluded");
    expect(stageOf({ ...base, search: null }, who)).toBe("unknown");
  });
  it("묶음: 단계별 수, 검색어 빈도, 가장 많이 막힌 단계", () => {
    const d = diagnose([base, base, { ...base, search: { searched: true, queries: ["무료 회의록"], results: [{ url: "https://samplenote.example.com/" }], error: null } }], who);
    expect(d.stages.not_found).toBe(2);
    expect(d.stages.found_not_cited).toBe(1);
    expect(d.judged).toBe(3);
    expect(d.bottleneck).toBe("not_found");
    expect(d.queries[0]).toEqual({ query: "회의록 앱 추천", count: 2 });
    expect(d.resultHosts.find((h) => h.ours)?.host).toBe("samplenote.example.com");
  });
});
