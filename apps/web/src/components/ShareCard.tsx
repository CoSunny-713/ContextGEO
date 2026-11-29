import { useEffect, useRef, useState } from "react";
import { shareText, type CardData } from "../lib/share";

/** 도장 아래 이름. 서비스명 미정(후보: AI 인사팀·추천각·뜰까) — 확정되면 여기만 바꾼다. */
export const SEAL_NAME = "AI 인사팀";

/**
 * 공유 카드 1080×1080 (Threads·LinkedIn 정사각 이미지).
 * 캔버스 하나로 화면 표시와 PNG 저장을 같이 한다. 페이지 웹폰트를 그대로 쓰기 위해 SVG 이미지 대신 캔버스.
 */
const S = 1080;
const INK = "#1a1a1a";
const MUTE = "#56544f";
const SEAL = "#b02a17";
const SERIF = '"Noto Serif KR", serif';
const SANS = '"Pretendard Variable", Pretendard, sans-serif';

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = [];
  let line = "";
  const fits = (t: string) => ctx.measureText(t).width <= maxW;
  for (const token of text.split(/(\s+)/)) {
    if (fits(line + token)) { line += token; continue; }
    if (line.trim()) out.push(line.trimEnd());
    line = token.trimStart();
    while (!fits(line)) {
      // 한 단어가 한 줄보다 길면 글자 단위로 자른다
      let i = line.length;
      while (i > 1 && !fits(line.slice(0, i))) i--;
      out.push(line.slice(0, i));
      line = line.slice(i);
    }
  }
  if (line.trim()) out.push(line.trim());
  return out;
}

function fit(ctx: CanvasRenderingContext2D, text: string, weight: number, family: string, size: number, maxW: number): number {
  let s = size;
  ctx.font = `${weight} ${s}px ${family}`;
  while (ctx.measureText(text).width > maxW && s > 28) {
    s -= 2;
    ctx.font = `${weight} ${s}px ${family}`;
  }
  return s;
}

export function drawCard(ctx: CanvasRenderingContext2D, c: CardData) {
  const L = 96;
  const W = S - L * 2;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, S, S);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.strokeRect(28, 28, S - 56, S - 56);
  ctx.strokeRect(42, 42, S - 84, S - 84);
  ctx.textBaseline = "alphabetic";

  ctx.fillStyle = MUTE;
  ctx.font = `700 24px ${SANS}`;
  ctx.textAlign = "left";
  ctx.fillText(`AI 회사 직급 · ${c.dept}`, L, 118);
  ctx.textAlign = "right";
  ctx.fillText(c.date, S - L, 118);
  ctx.fillStyle = INK;
  ctx.fillRect(L, 136, W, 3);

  ctx.textAlign = "center";
  ctx.font = `900 54px ${SERIF}`;
  ctx.fillText(c.heading, S / 2, 228);

  ctx.textAlign = "left";
  ctx.fillStyle = MUTE;
  ctx.font = `600 34px ${SANS}`;
  ctx.fillText(c.company, L, 318);
  ctx.fillStyle = INK;
  const rs = fit(ctx, c.rankLine, 900, SERIF, 104, W);
  ctx.font = `900 ${rs}px ${SERIF}`;
  ctx.fillText(c.rankLine, L, 318 + rs + 14);

  let y = 318 + rs + 90;
  ctx.font = `700 36px ${SANS}`;
  for (const l of wrap(ctx, c.stat, W)) {
    ctx.fillText(l, L, y);
    y += 50;
  }
  if (c.quote) {
    y += 18;
    ctx.font = `500 30px ${SANS}`;
    const lines = wrap(ctx, `“${c.quote}”`, W - 34).slice(0, 3);
    ctx.fillStyle = INK;
    ctx.fillRect(L, y - 30, 5, lines.length * 44 + 4);
    ctx.fillStyle = "#2c2b28";
    for (const l of lines) {
      ctx.fillText(l, L + 30, y);
      y += 44;
    }
    ctx.fillStyle = MUTE;
    ctx.font = `500 22px ${SANS}`;
    ctx.fillText("AI 답변에서 그대로 옮긴 문장", L + 30, y + 2);
  }

  ctx.fillStyle = INK;
  ctx.font = `700 30px ${SANS}`;
  ctx.fillText(c.next, L, S - 170);
  ctx.fillStyle = MUTE;
  ctx.font = `500 22px ${SANS}`;
  for (const [i, l] of wrap(ctx, c.footer, W - 230).entries()) ctx.fillText(l, L, S - 116 + i * 30);

  // 도장
  ctx.save();
  ctx.translate(S - 200, S - 205);
  ctx.rotate((-8 * Math.PI) / 180);
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = SEAL;
  ctx.fillStyle = SEAL;
  ctx.lineWidth = 9;
  ctx.beginPath(); ctx.arc(0, 0, 84, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, 0, 71, 0, Math.PI * 2); ctx.stroke();
  ctx.textAlign = "center";
  ctx.font = `900 ${c.sealTop.length > 2 ? 32 : 40}px ${SERIF}`;
  ctx.fillText(c.sealTop, 0, 8);
  ctx.font = `700 20px ${SANS}`;
  ctx.fillText(SEAL_NAME, 0, 44);
  ctx.restore();
}

async function fontsReady(c: CardData) {
  const all = Object.values(c).filter((v): v is string => typeof v === "string").join("") + SEAL_NAME + "“”·";
  try {
    await Promise.all([
      document.fonts.load(`900 40px ${SERIF}`, all),
      document.fonts.load(`700 30px ${SANS}`, all),
      document.fonts.load(`500 30px ${SANS}`, all),
    ]);
  } catch { /* 폰트 실패 시 대체 글꼴로 그림 */ }
}

export function ShareCard({ data }: { data: CardData }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fontsReady(data).then(() => {
      const ctx = alive ? ref.current?.getContext("2d") : null;
      if (ctx) drawCard(ctx, data);
    });
    return () => { alive = false; };
  }, [data]);

  const blob = () =>
    new Promise<Blob>((res, rej) => {
      const cv = ref.current;
      if (!cv) return rej(new Error("no canvas"));
      cv.toBlob((b) => (b ? res(b) : rej(new Error("png"))), "image/png");
    });
  const text = () => shareText(data, window.location.href);

  async function save() {
    try {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await blob());
      a.download = "ai-job-card.png";
      document.body.appendChild(a);
      a.click();
      a.remove();
      // 바로 해제하면 일부 브라우저에서 다운로드가 취소된다
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      setMsg("이미지를 저장했습니다. Threads·LinkedIn에 올릴 때 아래 문구를 함께 붙여 넣으세요.");
    } catch {
      setMsg("이미지를 만들지 못했습니다. 화면을 캡처해 주세요.");
    }
  }
  async function share() {
    try {
      const file = new File([await blob()], "ai-job-card.png", { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text: text() });
        return;
      }
      await navigator.clipboard.writeText(text());
      setMsg("공유 문구와 링크를 복사했습니다.");
    } catch (e) {
      if ((e as Error).name !== "AbortError") setMsg("공유하지 못했습니다. 링크를 직접 복사해 주세요.");
    }
  }

  return (
    <figure className="card">
      <canvas ref={ref} width={S} height={S} role="img" aria-label={`${data.company} ${data.rankLine}. ${data.stat}. ${data.quote ?? ""} ${data.next}`} />
      <div className="card-actions">
        <button className="btn" type="button" onClick={share}>공유하기</button>
        <button className="btn line" type="button" onClick={save}>이미지 저장</button>
      </div>
      <figcaption className="small">공유 문구: {text()}</figcaption>
      {msg && <p className="small" role="status">{msg}</p>}
    </figure>
  );
}
