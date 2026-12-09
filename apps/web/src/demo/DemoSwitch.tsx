import { useSyncExternalStore } from "react";
import { DEMO, demoView, engineName } from "./index";

export function useDemoIndex(): number {
  return useSyncExternalStore(demoView.subscribe, demoView.index, demoView.index);
}

/** 미리보기에 측정이 여러 개일 때만 보이는 고르기. 하나뿐이면 아무것도 안 그린다 */
export function DemoSwitch() {
  const i = useDemoIndex();
  if (!DEMO || DEMO.views.length < 2) return null;
  return (
    <label className="small demoswitch">
      다른 측정 보기{" "}
      <select value={i} onChange={(e) => demoView.set(Number(e.target.value))}>
        {DEMO.views.map((x, n) => <option key={x.id} value={n}>{x.run.date.slice(5).replace("-", "/")} · {engineName(x.run)}</option>)}
      </select>
    </label>
  );
}
