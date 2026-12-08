import { useState } from "react";
import { api, explainError, type RxStatus } from "../api";
import { nextStatus, PROGRESS_LABEL, type Progress } from "../lib/progress";

/**
 * 처방 하나의 진행 표시. 소유자는 눌러서 할 일 → 하는 중 → 했어요로 바꾼다.
 * "확인됨"은 기계 확인 결과라 누를 수 없다. 소유자가 아니면 읽기만.
 */
export function ProgressChip({ progress, rxKey, ownerToken, onChanged }: { progress: Progress; rxKey: string; ownerToken: string | null; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cls = progress === "verified" ? "chip ok" : progress === "todo" ? "chip" : "chip warn";
  if (!ownerToken || progress === "verified") return <span className={cls}>{PROGRESS_LABEL[progress]}</span>;
  const next: RxStatus = nextStatus(progress);
  return (
    <span>
      <button type="button" className={`${cls} chip-btn`} disabled={busy} aria-label={`지금 ${PROGRESS_LABEL[progress]}. 눌러서 ${PROGRESS_LABEL[next]}로 바꾸기`}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            await api.setRxStatus(ownerToken, rxKey, next);
            onChanged();
          } catch (e) {
            setError(explainError(e));
          } finally {
            setBusy(false);
          }
        }}>{PROGRESS_LABEL[progress]}</button>
      {error && <span className="small" role="alert"> {error}</span>}
    </span>
  );
}
