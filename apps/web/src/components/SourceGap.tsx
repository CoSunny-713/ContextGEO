import type { GapEntry, Report } from "../api";
import { gapKey, gapProgress, gapSummary, KIND_LABEL } from "../lib/progress";
import { ProgressChip } from "./Progress";

/**
 * "AI가 읽은 글 중 우리가 빠진 곳" (설계 문서 2026-12-01, 2-1).
 * Claude가 이번 주 답하면서 검색으로 읽은 글 중 2번 이상 잡힌 것을 우리 도구가 한 번 읽어, 경쟁사 이름은 있는데 우리 이름이 없는 곳만 모았다.
 * 완료 확인은 기계가 한다: 다음 측정 때 그 글을 다시 읽어 우리 이름이 있으면 "확인됨".
 */
export function SourceGapSection({ r, ownerToken, onChanged }: { r: Report; ownerToken: string | null; onChanged: () => void }) {
  const g = r.sourceGap;
  const s = gapSummary(r);
  if (!g) return null;
  if (!s) {
    return (
      <section className="stack-sm" aria-labelledby="gap">
        <h2 className="t2" id="gap">AI가 읽은 글 중 우리가 빠진 곳</h2>
        <p className="small" style={{ margin: 0 }}>{g.checked === 0 ? "다음 측정이 끝나면 Claude가 읽은 글을 한 번씩 열어 보고 여기에 정리해요." : "이번 주에는 2번 이상 읽힌 글이 없었어요."}</p>
      </section>
    );
  }
  return (
    <section className="stack" aria-labelledby="gap">
      <div className="stack-sm">
        <h2 className="t2" id="gap">AI가 읽은 글 중 우리가 빠진 곳</h2>
        <p className="sub" style={{ margin: 0 }}>{s.line}</p>
        <p className="small" style={{ margin: 0 }}>
          비교한 경쟁사: {g.competitors.length > 0 ? g.competitors.join(", ") : "없음"} ({r.insights?.countBasis === "mentioned" ? "사람이 정한 목록" : "이번 주 추천 목록에 2번 이상 나온 곳"}). 글자로 이름이 있는지만 봤어요. 들어가는 법은 추론이에요.
        </p>
      </div>
      {s.gaps.map((e) => <GapCard key={e.url} e={e} r={r} answers={g.answers} ownerToken={ownerToken} onChanged={onChanged} />)}
      {(s.inside.length > 0 || s.unread > 0) && (
        <details>
          <summary>이미 들어간 곳 {s.inside.length}개{s.unread > 0 ? ` · 못 읽은 곳 ${s.unread}개` : ""}</summary>
          <ul className="small">
            {s.inside.map((e) => <li key={e.url}><a href={e.url} target="_blank" rel="noopener noreferrer nofollow" className="mono-host">{e.title ?? e.host}</a> · 우리 이름 있음</li>)}
            {g.entries.filter((e) => e.status === "unread").map((e) => <li key={e.url}><span className="mono-host">{e.host}</span> · {e.reason === "not_checked" ? "아직 열어 보지 않음" : `우리 도구가 못 읽음 (${e.reason})`}. AI가 못 읽었다는 뜻은 아니에요</li>)}
          </ul>
        </details>
      )}
    </section>
  );
}

function GapCard({ e, r, answers, ownerToken, onChanged }: { e: GapEntry; r: Report; answers: number; ownerToken: string | null; onChanged: () => void }) {
  const seen = Math.max(e.retrieved, e.cited);
  return (
    <div className="act">
      <p className="rx-where">{KIND_LABEL[e.kind]}{e.owner ? ` · ${e.owner}` : ""}</p>
      <h3 className="rx-what">
        <a href={e.url} target="_blank" rel="noopener noreferrer nofollow">{e.title ?? e.host}</a>
      </h3>
      <dl>
        <dt>근거</dt>
        <dd>이번 주 답변 {answers}개 중 {seen}개에서 Claude가 읽음{e.cited > 0 ? ` (인용 ${e.cited}번)` : ""} · 이 글에 있는 곳: {e.brands.length > 0 ? e.brands.join(", ") : e.owner ?? "-"} · 우리 이름 없음</dd>
        <dt>할 일</dt>
        <dd>{e.howTo} <span className="chip warn">추론</span></dd>
        <dt>확인</dt>
        <dd>
          <ProgressChip progress={gapProgress(r, e)} rxKey={gapKey(e.url)} ownerToken={ownerToken} onChanged={onChanged} />{" "}
          <span className="small">다음 측정 때 이 글을 다시 읽어 우리 이름이 있으면 확인됨으로 바뀌어요.</span>
        </dd>
      </dl>
    </div>
  );
}
