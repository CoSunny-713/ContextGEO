/**
 * "누가 나왔나": 같은 답변들에서 이름이 나온 횟수를 가로 막대로. 순위 숫자는 쓰지 않는다 (절대 규칙 7).
 * 막대 길이 = 답변 수 / 전체 답변 수. 우리만 브랜드 색, 나머지는 회색. 값은 막대 옆에 글자로.
 */
export interface WhoRow { name: string; count: number; us: boolean }

export function WhoChart({ rows, total, unit = "개" }: { rows: WhoRow[]; total: number; unit?: string }) {
  if (total <= 0 || rows.length === 0) return null;
  const sorted = [...rows].sort((a, b) => b.count - a.count || Number(a.us) - Number(b.us));
  return (
    <ul className="who" aria-label={`답변 ${total}개 중 이름이 나온 답변 수`}>
      {sorted.map((x) => (
        <li key={`${x.us}-${x.name}`} className={x.us ? "us" : undefined}>
          <span className="who-n">{x.name}{x.us && <span className="who-me"> 우리</span>}</span>
          <span className="who-t" aria-hidden="true"><i style={{ width: `${Math.min(100, (x.count / total) * 100)}%` }} /></span>
          <span className="who-v">{x.count}{unit}</span>
        </li>
      ))}
    </ul>
  );
}
