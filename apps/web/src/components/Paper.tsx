import type { ReactNode } from "react";
import type { Check } from "../api";
import { checkTitle } from "../lib/advice";

export function DocHead({ left, right }: { left: ReactNode; right?: ReactNode }) {
  return (
    <div className="doc">
      <span>{left}</span>
      {right !== undefined && <span>{right}</span>}
    </div>
  );
}

/** 점(값)과 선(범위), 점선(기준). 0~100 스케일. */
export function RangeBar({ low, high, value, mark, label }: { low: number; high: number; value: number; mark?: number; label: string }) {
  const c = (x: number) => Math.max(0, Math.min(100, x));
  return (
    <div className="rng" role="img" aria-label={label}>
      <i style={{ left: `${c(low)}%`, width: `${c(high) - c(low)}%` }} />
      <b style={{ left: `${c(value)}%` }} />
      {mark !== undefined && <s style={{ left: `${c(mark)}%` }} />}
    </div>
  );
}

export const BANDS = [
  { name: "인턴", min: 0 },
  { name: "사원", min: 20 },
  { name: "대리", min: 35 },
  { name: "과장", min: 50 },
  { name: "부장", min: 65 },
  { name: "사장", min: 80 },
];

export function Bands({ current }: { current?: string }) {
  return (
    <div className="bands" aria-hidden="true">
      {BANDS.map((b, i) => {
        const w = (BANDS[i + 1]?.min ?? 100) - b.min;
        return (
          <span key={b.name} style={{ width: `${w}%` }} className={b.name === current ? "on" : undefined}>
            {b.name}
          </span>
        );
      })}
    </div>
  );
}

export function CheckRow({ check, gain }: { check: Check; gain?: string }) {
  const mark = check.status === "pass" ? "○" : check.status === "fail" ? "✕" : "－";
  const cls = check.status === "pass" ? "o" : check.status === "fail" ? "x" : "u";
  return (
    <div className="ck">
      <span className={cls} aria-label={check.status === "pass" ? "통과" : check.status === "fail" ? "미통과" : "확인 불가"}>
        {mark}
      </span>
      <div>
        <b>{checkTitle(check)}</b>
        <div className="small">{check.detail}</div>
      </div>
      <span className="pts">{check.status === "fail" && gain ? gain : ""}</span>
    </div>
  );
}

export function Seal({ top, bottom }: { top: string; bottom: string }) {
  return (
    <svg className="seal" viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r="44" fill="none" stroke="#b02a17" strokeWidth="5" />
      <circle cx="50" cy="50" r="37" fill="none" stroke="#b02a17" strokeWidth="1.5" />
      <text x="50" y="47" textAnchor="middle" fontFamily="Noto Serif KR, serif" fontWeight="900" fontSize={top.length > 2 ? 17 : 20} fill="#b02a17">
        {top}
      </text>
      <text x="50" y="68" textAnchor="middle" fontFamily="Pretendard Variable, sans-serif" fontWeight="700" fontSize="11" fill="#b02a17">
        {bottom}
      </text>
    </svg>
  );
}
