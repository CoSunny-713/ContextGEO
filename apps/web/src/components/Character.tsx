/**
 * 직급별 캐릭터 (예상도 "직급별 캐릭터" 보드 그대로).
 * 인턴 목걸이 사원증 → 사원 넥타이 → 대리 재킷 → 과장 행커치프 → 부장 짙은 정장 → 사장 의자·붉은 넥타이.
 * hidden: 판정 중 점선 실루엣.
 */
export type RankKey = "intern" | "staff" | "assistant_manager" | "manager" | "general_manager" | "ceo";

const INK = "#1C1F25";
const st = (w: number, extra: Record<string, string | number> = {}) => ({ fill: "none", stroke: INK, strokeWidth: w, strokeLinejoin: "round" as const, strokeLinecap: "round" as const, ...extra });
const BODY = "M16 140 V106 Q16 80 44 73 L54 69 H66 L76 73 Q104 80 104 106 V140";

export const CHARACTER_PATHS = { BODY };

export function Character({ rank, initial, hidden = false, label }: { rank: RankKey; initial: string; hidden?: boolean; label: string }) {
  const level = ["intern", "staff", "assistant_manager", "manager", "general_manager", "ceo"].indexOf(rank);
  const dash: Record<string, string | number> = hidden ? { strokeDasharray: "5 5" } : {};
  const dark = level >= 4 && !hidden;
  return (
    <svg viewBox="0 0 120 140" role="img" aria-label={label}>
      {level === 5 && !hidden && <rect x="20" y="6" width="80" height="134" rx="16" style={{ ...st(3), fill: "#F2F4F6" }} />}
      <path d={BODY} style={{ ...st(3, dash), fill: dark ? INK : "#ffffff" }} />
      {!hidden && dark && <path d="M44 73 L60 118 L76 73 L66 69 H54 Z" style={{ fill: "#ffffff", stroke: "#ffffff", strokeWidth: 1 }} />}
      {!hidden && level === 0 && (
        <>
          <path d="M50 71 L57 100 M70 71 L63 100" style={st(2.5)} />
          <rect x="49" y="100" width="22" height="28" rx="2" style={{ ...st(2.5), fill: "#ffffff" }} />
          <path d="M54 110 H66 M54 117 H66" style={st(2)} />
        </>
      )}
      {!hidden && level >= 1 && (
        <>
          <path d="M51 70 L60 82 L69 70" style={st(2.5)} />
          <path d="M60 82 L55 90 L60 116 L65 90 Z" style={{ fill: level === 5 ? "#B02A17" : INK, stroke: level === 5 ? "#B02A17" : INK, strokeWidth: 1.5, strokeLinejoin: "round" }} />
        </>
      )}
      {!hidden && (level === 2 || level === 3) && <path d="M45 73 L57 124 M75 73 L63 124" style={st(2.5)} />}
      {!hidden && level >= 3 && <path d="M78 100 H92 L85 108 Z" style={{ fill: dark ? "#ffffff" : "none", stroke: dark ? "#ffffff" : INK, strokeWidth: 2, strokeLinejoin: "round" }} />}
      <rect x="38" y="14" width="44" height="46" rx="11" style={{ ...st(3, dash), fill: "#ffffff" }} />
      <text x="60" y="46" style={{ textAnchor: "middle", fontFamily: "'Pretendard Variable', Pretendard, sans-serif", fontWeight: 700, fontSize: 24, fill: hidden ? "#676C75" : INK }}>{initial}</text>
    </svg>
  );
}

/** 회사 이름 첫 글자 (도메인이면 첫 영문자 대문자) */
export function initialOf(name: string): string {
  const ch = name.trim().replace(/^www\./, "").at(0) ?? "?";
  return /[a-z]/.test(ch) ? ch.toUpperCase() : ch;
}

/** 도메인이 좁은 칸에서 줄바꿈될 때 점 뒤에서만 끊기게 */
export function Breakable({ text }: { text: string }) {
  const parts = text.split(".");
  return <>{parts.map((p, i) => (i < parts.length - 1 ? <span key={i}>{p}.<wbr /></span> : <span key={i}>{p}</span>))}</>;
}
