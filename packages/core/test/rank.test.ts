import { describe, expect, it } from "vitest";
import { badgeFor, displayTitle, nextRank, nicknameFor, pointsToPromotion, rankForScore } from "../src/rank";

describe("rankForScore 경계값", () => {
  it.each([
    [0, "intern"], [19.9, "intern"], [20, "staff"], [34.9, "staff"], [35, "assistant_manager"],
    [49.9, "assistant_manager"], [50, "manager"], [64.9, "manager"], [65, "general_manager"], [79.9, "general_manager"], [80, "ceo"], [100, "ceo"],
  ])("%s → %s", (s, id) => expect(rankForScore(s)).toBe(id));
});

describe("nextRank 히스테리시스", () => {
  it("판정기준 v3 예시: 48(41~55) 대리 → 서류 고쳐 51, 하한 ≥35 → 과장", () => {
    expect(nextRank("assistant_manager", 51, { low: 44, high: 58 })).toBe("manager");
  });
  it("점수는 넘었지만 하한이 현재 기준 미만이면 유지", () => {
    expect(nextRank("assistant_manager", 51, { low: 33, high: 60 })).toBe("assistant_manager");
  });
  it("점수가 기준 아래여도 상한이 기준 이상이면 유지", () => {
    expect(nextRank("manager", 48, { low: 40, high: 55 })).toBe("manager");
  });
  it("점수·상한 모두 기준 아래면 강등", () => {
    expect(nextRank("manager", 45, { low: 38, high: 49 })).toBe("assistant_manager");
  });
  it("처음이면 구간 그대로", () => {
    expect(nextRank(null, 48, { low: 41, high: 55 })).toBe("assistant_manager");
  });
});

describe("badgeFor", () => {
  it("범위가 다음 기준을 넘으면 문턱", () => {
    expect(badgeFor("assistant_manager", { low: 41, high: 55 })).toMatchObject({ kind: "threshold", label: "과장 문턱" });
  });
  it("범위가 현재 기준 아래로 걸치면 경계", () => {
    expect(badgeFor("assistant_manager", { low: 31, high: 45 })).toMatchObject({ kind: "boundary", label: "대리 유지 중(경계)" });
  });
  it("안쪽이면 없음", () => {
    expect(badgeFor("assistant_manager", { low: 38, high: 46 })).toBeNull();
  });
  it("사장은 문턱 없음", () => {
    expect(badgeFor("ceo", { low: 82, high: 95 })).toBeNull();
  });
});

describe("기타 표시", () => {
  it("승진까지 N점", () => {
    expect(pointsToPromotion("assistant_manager", 48)).toBe(2);
    expect(pointsToPromotion("ceo", 90)).toBeNull();
  });
  it("발견 0% → 서류 전형 문구", () => {
    expect(displayTitle({ discoveryZero: true, docsPassed: 4, rank: "intern" })).toBe("서류 전형 중 · 4/6");
    expect(displayTitle({ discoveryZero: true, docsPassed: 6, rank: "intern" })).toBe("서류 합격 · 인턴 발령 대기");
    expect(displayTitle({ discoveryZero: false, docsPassed: 4, rank: "manager" })).toBe("과장");
  });
  it("별명: 가장 높은 백분위, 승진 과제: 가장 낮은 것", () => {
    expect(nicknameFor({ discovery: 0.8, recommendation: 0.3, accuracy: 0.5, citation: 0.1 })).toEqual({
      nickname: "인맥 넓은", strongest: "discovery", weakest: "citation",
    });
  });
});
