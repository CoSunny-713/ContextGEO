import { useEffect, useRef, useState } from "react";
import { RANK_ORDER, shareText, type View } from "../lib/view";
import type { RankKey } from "./Character";

/**
 * 공유 카드 1080×1080 (Threads·LinkedIn 정사각). 예상도 "직급 공개" 화면을 카드로 옮긴 것.
 * 캔버스 하나로 미리보기와 PNG 저장을 같이 한다 (페이지 웹폰트를 그대로 씀).
 */
export interface CardExtra { dept: string | null; date: string; quote: string | null; prompts?: number; answers?: number }

const S = 1080;
const INK = "#1C1F25";
const MUTE = "#676C75";
const SURFACE = "#F2F4F6";
const BRAND = "#B02A17";
const SANS = '"Pretendard Variable", Pretendard, sans-serif';
const SEAL = '"Noto Serif KR", serif';

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = [];
  let line = "";
  const fits = (t: string) => ctx.measureText(t).width <= maxW;
  for (const token of text.split(/(\s+)/)) {
    if (fits(line + token)) { line += token; continue; }
    if (line.trim()) out.push(line.trimEnd());
    line = token.trimStart();
    while (!fits(line)) {
      let i = line.length;
      while (i > 1 && !fits(line.slice(0, i))) i--;
      out.push(line.slice(0, i));
      line = line.slice(i);
    }
  }
  if (line.trim()) out.push(line.trim());
  return out;
}

/** Character.tsx와 같은 모양 (120×140 좌표) */
function drawCharacter(ctx: CanvasRenderingContext2D, rank: RankKey, initial: string, x: number, y: number, scale: number) {
  const level = RANK_ORDER.findIndex((r) => r.id === rank);
  const dark = level >= 4;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const stroke = (d: string, w: number, fill?: string, color = INK) => {
    const p = new Path2D(d);
    if (fill) { ctx.fillStyle = fill; ctx.fill(p); }
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.stroke(p);
  };
  if (level === 5) { ctx.fillStyle = SURFACE; rr(ctx, 20, 6, 80, 134, 16); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.stroke(); }
  stroke("M16 140 V106 Q16 80 44 73 L54 69 H66 L76 73 Q104 80 104 106 V140", 3, dark ? INK : "#fff");
  if (dark) stroke("M44 73 L60 118 L76 73 L66 69 H54 Z", 1, "#fff", "#fff");
  if (level === 0) {
    stroke("M50 71 L57 100 M70 71 L63 100", 2.5);
    ctx.fillStyle = "#fff"; rr(ctx, 49, 100, 22, 28, 2); ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = INK; ctx.stroke();
    stroke("M54 110 H66 M54 117 H66", 2);
  } else {
    stroke("M51 70 L60 82 L69 70", 2.5);
    const tie = level === 5 ? BRAND : INK;
    stroke("M60 82 L55 90 L60 116 L65 90 Z", 1.5, tie, tie);
  }
  if (level === 2 || level === 3) stroke("M45 73 L57 124 M75 73 L63 124", 2.5);
  if (level >= 3) stroke("M78 100 H92 L85 108 Z", 2, dark ? "#fff" : undefined, dark ? "#fff" : INK);
  ctx.fillStyle = "#fff"; rr(ctx, 38, 14, 44, 46, 11); ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = INK; ctx.stroke();
  ctx.fillStyle = INK; ctx.font = `700 24px ${SANS}`; ctx.textAlign = "center"; ctx.fillText(initial, 60, 46);
  ctx.restore();
}

export function drawCard(ctx: CanvasRenderingContext2D, v: View, initial: string, x: CardExtra) {
  const L = 80;
  const W = S - L * 2;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, S, S);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  ctx.fillStyle = INK;
  ctx.font = `700 34px ${SANS}`;
  ctx.fillText("AI 회사 직급", L, 120);
  ctx.textAlign = "right";
  ctx.fillStyle = MUTE;
  ctx.font = `500 28px ${SANS}`;
  ctx.fillText(x.date, S - L, 120);

  // 캐릭터 면 + 이름표
  ctx.fillStyle = SURFACE;
  rr(ctx, L, 170, 260, 300, 36);
  ctx.fill();
  drawCharacter(ctx, v.rank, initial, L + 16, 190, 1.9);
  ctx.textAlign = "left";
  const rows: [string, string][] = [["이름", v.who], ["업종", x.dept ?? "등록 전"], ["점수", `${v.total.toFixed(1)}점`]];
  rows.forEach(([k, val], i) => {
    const y = 250 + i * 82;
    ctx.fillStyle = MUTE;
    ctx.font = `400 30px ${SANS}`;
    ctx.fillText(k, L + 300, y);
    ctx.fillStyle = INK;
    ctx.font = `600 36px ${SANS}`;
    const vv = wrap(ctx, val, W - 400)[0] ?? val;
    ctx.fillText(vv, L + 390, y);
  });

  // 제목
  ctx.fillStyle = INK;
  ctx.font = `700 76px ${SANS}`;
  let y = 600;
  for (const l of v.title.split("\n").flatMap((t) => wrap(ctx, t, W))) {
    ctx.fillText(l, L, y);
    y += 96;
  }
  ctx.fillStyle = "#333840";
  ctx.font = `500 32px ${SANS}`;
  y += 4;
  for (const l of wrap(ctx, v.line, W).slice(0, 2)) {
    ctx.fillText(l, L, y);
    y += 46;
  }
  if (x.quote && y < 860) {
    y += 10;
    ctx.font = `500 28px ${SANS}`;
    const lines = wrap(ctx, `“${x.quote}”`, W - 210).slice(0, 2);
    ctx.fillStyle = SURFACE;
    rr(ctx, L, y - 4, W - 170, lines.length * 40 + 36, 24);
    ctx.fill();
    ctx.fillStyle = INK;
    lines.forEach((l, i) => ctx.fillText(l, L + 24, y + 38 + i * 40));
  }

  ctx.fillStyle = MUTE;
  ctx.font = `400 24px ${SANS}`;
  // 레드팀 2-7: 카드만 떠돌아도 범위가 보이게 (어떤 AI, 몇 개)
  const n = x.prompts && x.answers ? ` · 질문 ${x.prompts}개 · 답변 ${x.answers}개` : "";
  ctx.fillText(`Claude API 기준${n} · 앱 답변과 다를 수 있음`, L, S - 60);

  // 도장
  ctx.save();
  ctx.translate(S - 170, S - 190);
  ctx.rotate((-8 * Math.PI) / 180);
  ctx.globalAlpha = 0.92;
  ctx.strokeStyle = BRAND;
  ctx.fillStyle = BRAND;
  ctx.lineWidth = 9;
  ctx.beginPath(); ctx.arc(0, 0, 92, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, 0, 78, 0, Math.PI * 2); ctx.stroke();
  ctx.textAlign = "center";
  ctx.font = `900 46px ${SEAL}`;
  ctx.fillText(v.rankName, 0, 6);
  ctx.font = `700 22px ${SANS}`;
  ctx.fillText("AI 판정", 0, 46);
  ctx.restore();
}

async function fontsReady(text: string) {
  try {
    await Promise.all([document.fonts.load(`900 40px ${SEAL}`, text), document.fonts.load(`700 30px ${SANS}`, text), document.fonts.load(`500 30px ${SANS}`, text), document.fonts.load(`400 30px ${SANS}`, text)]);
  } catch { /* 대체 글꼴로 그림 */ }
}

/** "내 직급 공유" 버튼. 휴대폰에선 공유 시트로 이미지+문구, 아니면 카드 미리보기와 저장·복사를 펼친다. */
export function ShareCard({ view, initial, extra }: { view: View; initial: string; extra: CardExtra }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const text = () => shareText(view, window.location.href);

  useEffect(() => {
    let alive = true;
    fontsReady(`${view.who}${view.title}${view.line}${extra.quote ?? ""}${extra.dept ?? ""}AI 회사 직급 판정 이름 업종 점수`).then(() => {
      const ctx = alive ? ref.current?.getContext("2d") : null;
      if (ctx) drawCard(ctx, view, initial, extra);
    });
    return () => { alive = false; };
  }, [view, initial, extra, open]);

  const blob = () =>
    new Promise<Blob>((res, rej) => {
      const cv = ref.current;
      if (!cv) return rej(new Error("no canvas"));
      cv.toBlob((b) => (b ? res(b) : rej(new Error("png"))), "image/png");
    });

  async function share() {
    try {
      const file = new File([await blob()], "ai-job-card.png", { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text: text() });
        return;
      }
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
    }
    setOpen(true);
  }
  async function save() {
    try {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await blob());
      a.download = "ai-job-card.png";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      setMsg("이미지를 저장했어요. 올릴 때 아래 문구를 같이 붙여 넣으세요.");
    } catch {
      setMsg("이미지를 만들지 못했어요. 화면을 캡처해 주세요.");
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(text());
      setMsg("공유 문구와 링크를 복사했어요.");
    } catch {
      setMsg("복사하지 못했어요. 주소창의 링크를 직접 복사해 주세요.");
    }
  }

  return (
    <div className="card">
      <canvas ref={ref} width={S} height={S} hidden={!open} role="img" aria-label={`${view.who} ${view.rankName}. ${view.line}`} />
      {!open ? (
        <button className="btn line" type="button" onClick={share}>내 직급 공유</button>
      ) : (
        <div className="btns">
          <button className="btn" type="button" onClick={save}>이미지 저장</button>
          <button className="btn line" type="button" onClick={copy}>문구와 링크 복사</button>
          <p className="small" style={{ whiteSpace: "pre-line", margin: 0 }}>{text()}</p>
        </div>
      )}
      {msg && <p className="small" role="status">{msg}</p>}
    </div>
  );
}
