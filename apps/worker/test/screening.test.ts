import { describe, expect, it } from "vitest";
import { checkIndexable, checkListedOnCitedSites, checkNumbers, checkSources, checkTextBasics, htmlToText, robotsBlocksRoot, runScreening } from "../src/screening";

describe("robots.txt", () => {
  it("전체 차단은 모든 봇 차단", () => expect(robotsBlocksRoot("User-agent: *\nDisallow: /", "OAI-SearchBot")).toBe(true));
  it("특정 봇 그룹이 우선", () => {
    const r = "User-agent: *\nDisallow: /\n\nUser-agent: OAI-SearchBot\nAllow: /";
    expect(robotsBlocksRoot(r, "OAI-SearchBot")).toBe(false);
    expect(robotsBlocksRoot(r, "PerplexityBot")).toBe(true);
  });
  it("특정 봇만 차단", () => {
    const r = "User-agent: GPTBot\nUser-agent: OAI-SearchBot\nDisallow: /\n\nUser-agent: *\nDisallow: /admin";
    expect(robotsBlocksRoot(r, "OAI-SearchBot")).toBe(true);
    expect(robotsBlocksRoot(r, "Claude-SearchBot")).toBe(false);
  });
  it("빈 Disallow는 허용", () => expect(robotsBlocksRoot("User-agent: *\nDisallow:", "Googlebot")).toBe(false));
});

describe("항목별 판정 (통과·실패 fixture)", () => {
  it("색인", () => {
    expect(checkIndexable('<meta name="robots" content="noindex, follow">', undefined).status).toBe("fail");
    expect(checkIndexable("<meta name=description content=x>", "nosnippet").status).toBe("fail");
    expect(checkIndexable('<meta name="robots" content="index,follow">', undefined).status).toBe("pass");
  });
  const good = "스타트업 팀을 위한 AI 회의록. 회의 자동 요약 기능, 슬랉 연동 지원. 가격: 월 9,900원부터, 무료 체험 14일. 고객사 1,200곳, 회의 시간 30% 절감. ".repeat(3);
  it("가격·대상·기능", () => {
    expect(checkTextBasics(good).status).toBe("pass");
    expect(checkTextBasics("짧음").status).toBe("fail");
    expect(checkTextBasics("우리 서비스는 정말 좋습니다. ".repeat(20)).status).toBe("fail");
  });
  it("수치", () => {
    expect(checkNumbers(good).status).toBe("pass");
    expect(checkNumbers("혁신적인 서비스").status).toBe("fail");
  });
  it("인용·외부 출처", () => {
    expect(checkSources('<blockquote>정말 편해요</blockquote>', "a.com").status).toBe("pass");
    expect(checkSources('<a href="https://news.example.com/x">기사</a>', "a.com").status).toBe("pass");
    expect(checkSources('<a href="https://a.com/x">내부</a>', "a.com").status).toBe("fail");
  });
  it("인용 사이트 등재 (6번)", () => {
    const who = { name: "다글로", aliases: [], domain: "daglo.ai" };
    expect(checkListedOnCitedSites(who, null).status).toBe("unknown");
    expect(checkListedOnCitedSites(who, [{ url: "https://news.example.com", title: "회의록 앱 5선: 다글로, 클로바노트" }]).status).toBe("pass");
    expect(checkListedOnCitedSites(who, [{ url: "https://daglo.ai/x", title: "다글로" }]).status).toBe("fail");
  });
  it("script·style 안의 글자는 본문으로 치지 않음", () => {
    expect(htmlToText("<script>가격 9900원</script><p>안녕</p>")).toBe("안녕");
  });
});

describe("runScreening", () => {
  it("홈페이지 실패 시 unknown으로 남기고 통과로 세지 않음", async () => {
    const f = (async () => new Response("err", { status: 500 })) as typeof fetch;
    const r = await runScreening({ name: "x", aliases: [], domain: "x.com" }, null, f);
    expect(r.passed).toBe(0);
    expect(r.checks).toHaveLength(6);
    expect(r.fetchError).toBe("http_500");
  });
  it("정상 사이트", async () => {
    const html = `<html><body><h1>스타트업 팀을 위한 AI 회의록</h1><p>회의 자동 요약 기능. 가격 월 9,900원. 고객 1,200명, 시간 30% 절감.</p>
      <blockquote>“회의록 쓰는 시간이 절반으로 줄었어요”</blockquote>${"<p>설명 텍스트</p>".repeat(20)}</body></html>`;
    const f = (async (u: RequestInfo | URL) => String(u).endsWith("/robots.txt") ? new Response("User-agent: *\nDisallow: /admin") : new Response(html)) as typeof fetch;
    const r = await runScreening({ name: "x", aliases: [], domain: "x.com" }, null, f);
    expect(r.checks.map((c) => c.status)).toEqual(["pass", "pass", "pass", "pass", "pass", "unknown"]);
    // 점수 항목 4개(robots·색인·본문 글자·외부 등재) 중 통과 3, 외부 등재는 측정 데이터 없음. 수치·출처는 참고
    expect(r.passed).toBe(3);
    expect(r.scored).toEqual(["robots_ai_bots", "indexable", "text_basics", "listed_on_cited_sites"]);
  });
});
