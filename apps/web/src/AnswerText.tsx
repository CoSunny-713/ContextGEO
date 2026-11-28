/**
 * AI 답변 표시 (레드팀 필수 7).
 * - 원문은 React 텍스트 노드로만 넣는다: HTML·마크다운을 해석하지 않는다 (dangerouslySetInnerHTML 금지).
 * - 링크는 API citation의 https URL만. 답변 본문 안의 URL은 링크로 만들지 않는다.
 * - "AI 생성" 표시와 출처를 항상 함께 보여준다.
 */
export interface Citation { url: string; title?: string }

export function safeCitationHref(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export function AnswerText({ text, citations }: { text: string; citations: Citation[] }) {
  const links = citations.map((c) => ({ ...c, href: safeCitationHref(c.url) })).filter((c) => c.href !== null);
  return (
    <figure className="answer">
      <figcaption>AI 생성 답변 · API 기준</figcaption>
      <p style={{ whiteSpace: "pre-wrap" }}>{text}</p>
      {links.length > 0 && (
        <ol className="sources">
          {links.map((c) => (
            <li key={c.href!}>
              <a href={c.href!} target="_blank" rel="noopener noreferrer nofollow ugc">
                {c.title || new URL(c.href!).hostname}
              </a>
            </li>
          ))}
        </ol>
      )}
    </figure>
  );
}
