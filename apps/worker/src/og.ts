/**
 * 링크 미리보기(Open Graph) 문구를 회사별로 넣는다. SPA index.html의 </head> 앞에 meta를 끼운다.
 * 값은 측정값에서만 만들고, 소유 확인 전에는 회사 이름 대신 도메인을 쓴다.
 */
export interface Meta { title: string; description: string; url: string; image: string }

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

export function injectMeta(html: string, m: Meta): string {
  const tags = [
    `<meta name="description" content="${esc(m.description)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${esc(m.title)}" />`,
    `<meta property="og:description" content="${esc(m.description)}" />`,
    `<meta property="og:url" content="${esc(m.url)}" />`,
    `<meta property="og:image" content="${esc(m.image)}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ].join("\n    ");
  const withTitle = html.replace(/<title>[^<]*<\/title>/, `<title>${esc(m.title)}</title>`);
  return withTitle.replace("</head>", `    ${tags}\n  </head>`);
}

export function reportMeta(p: { domain: string; displayName: string; rankName: string | null; discovery: { k: number; n: number } | null; category: string | null; origin: string }): Meta {
  const url = `${p.origin}/c/${encodeURIComponent(p.domain)}`;
  const image = `${p.origin}/og.png`;
  if (!p.rankName || !p.discovery) {
    return { title: `${p.displayName} · AI 회사 직급`, description: "AI는 우리 회사를 몇 번이나 추천할까. 사이트 점검 6항목과 매주 AI 답변 측정.", url, image };
  }
  const { k, n } = p.discovery;
  const ask = `AI에게 ‘${p.category ?? "이 카테고리"}’ 서비스를 ${n}번 물었더니`;
  const stat = k === 0 ? `${ask} 아직 0번 나왔습니다` : `${ask} ${k}번 나왔습니다`;
  return { title: `${p.displayName} · AI 회사 직급 ${p.rankName}`, description: `${stat}. Claude 웹 검색 API 기준.`, url, image };
}
