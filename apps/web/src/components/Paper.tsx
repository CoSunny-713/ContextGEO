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

/** 도장: 인주색, 위 글자는 직급(Noto Serif KR), 아래 "AI 판정" */
export function Seal({ top, bottom = "AI 판정", anim = false, inline = false }: { top: string; bottom?: string; anim?: boolean; inline?: boolean }) {
  return (
    <svg className={`seal${anim ? " anim" : ""}${inline ? " inline" : ""}`} viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r="44" fill="none" stroke="#b02a17" strokeWidth="5" />
      <circle cx="50" cy="50" r="37" fill="none" stroke="#b02a17" strokeWidth="1.5" />
      <text x="50" y="48" textAnchor="middle" fontFamily="'Noto Serif KR', serif" fontWeight="900" fontSize={top.length > 2 ? 17 : 21} fill="#b02a17">{top}</text>
      <text x="50" y="68" textAnchor="middle" fontFamily="'Pretendard Variable', sans-serif" fontWeight="700" fontSize="11" fill="#b02a17">{bottom}</text>
    </svg>
  );
}
