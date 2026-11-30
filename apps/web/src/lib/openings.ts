/**
 * 첫 방문 오프닝 장면의 업종별 질문. 답변에 뜨는 회사 이름은 모두 지어낸 예시다 (화면 하단에 표시).
 * ?c=<slug> 로 업종을 고를 수 있고, 없으면 무작위. 실제 측정 질문이 아니라 장면 연출용.
 */
export interface Opening { slug: string; question: string; names: [string, string, string] }

export const OPENINGS: Opening[] = [
  { slug: "team-schedule", question: "팀 일정관리 툴 추천해줘", names: ["플랜에이", "캘린더리", "타임보드"] },
  { slug: "ai-meeting-notes", question: "회의록 자동으로 써주는 AI 추천해줘", names: ["노트온", "미팅로그", "말모아"] },
  { slug: "store-builder", question: "쇼핑몰 쉽게 만드는 서비스 알려줘", names: ["샵메이커", "몰빌드", "스토어온"] },
  { slug: "tax-accounting", question: "1인 사업자 세무 앱 뭐가 좋아?", names: ["택스노트", "장부야", "세무콕"] },
];

export function pickOpening(search: string, rand: () => number = Math.random): Opening {
  const slug = new URLSearchParams(search).get("c");
  return OPENINGS.find((o) => o.slug === slug) ?? OPENINGS[Math.floor(rand() * OPENINGS.length)]!;
}

const SEEN = "cg:opening-seen";
export const openingSeen = {
  get: () => { try { return localStorage.getItem(SEEN) === "1"; } catch { return false; } },
  set: () => { try { localStorage.setItem(SEEN, "1"); } catch { /* 저장 불가 시 매번 재생 */ } },
};
