import { useSyncExternalStore } from "react";
import { DEMO, demoView, runLine } from "./index";

/** 미리보기 띠: 어느 측정(엔진·날짜·검색 횟수)을 보고 있는지 항상 보이게. 측정이 여러 개면 고를 수 있다 */
export function useDemoIndex(): number {
  return useSyncExternalStore(demoView.subscribe, demoView.index, demoView.index);
}

export function DemoBar({ dark = false }: { dark?: boolean }) {
  const i = useDemoIndex();
  if (!DEMO) return null;
  const v = DEMO.views[i]!;
  return (
    <div className={dark ? "demobar dark" : "demobar"} role="note">
      <b>{DEMO.site.name} 전용 미리보기</b>
      {DEMO.views.length > 1 ? (
        <label>
          <span className="visually-hidden">측정 고르기</span>
          <select value={i} onChange={(e) => demoView.set(Number(e.target.value))}>
            {DEMO.views.map((x, n) => <option key={x.id} value={n}>{x.run.date.slice(5).replace("-", "/")} · {x.run.label}</option>)}
          </select>
        </label>
      ) : (
        <span>{v.run.label}</span>
      )}
      <span className="demobar-sub">
        {runLine(v.run)} · 숫자는 모두 이 측정 그대로예요. 저장·다시 확인 버튼은 꺼져 있어요.
        {DEMO.views.length === 1 && v.compare.length === 0 && " 웹 검색 3회 재측정과 ChatGPT 결과는 받는 대로 이 띠에서 고를 수 있게 붙여요."}
      </span>
    </div>
  );
}
