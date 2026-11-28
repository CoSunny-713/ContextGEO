import { useRef, useState } from "react";
import { Seal } from "./Paper";

/** 도장 아래 이름. 서비스명 미정(후보: AI 인사팀·추천각·뜰까) — 확정되면 여기만 바꾼다. */
const SEAL_NAME = "AI 인사팀";

/**
 * 발령장 (공유 카드). 브라우저에서 SVG로 그려 PNG로 저장한다 (서버 CPU 0).
 * 화면용 HTML과 저장용 SVG를 같은 데이터로 만든다.
 */
export interface OrderData {
  heading: "발 령" | "서류 전형";
  company: string;
  dept: string;
  rows: [string, string][];
  rank: string;
  sealTop: string;
  footer: string;
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function orderSvg(d: OrderData): string {
  const W = 840;
  const rows: [string, string][] = [["회사", d.company], ["부서", d.dept], ...d.rows];
  const rowH = 52;
  const top = 150;
  const H = top + rows.length * rowH + 150;
  const lines = rows
    .map(([k, v], i) => {
      const y = top + i * rowH;
      const big = k === "직급" || k === "결과";
      return `<text x="60" y="${y + 34}" font-size="24" fill="#56544f">${esc(k)}</text>
<text x="280" y="${y + 36}" font-size="${big ? 40 : 26}" font-weight="${big ? 900 : 500}" font-family="${big ? "Noto Serif KR, serif" : "Pretendard Variable, sans-serif"}" fill="#1a1a1a">${esc(v)}</text>
<line x1="60" x2="${W - 60}" y1="${y + rowH}" y2="${y + rowH}" stroke="#d6d8dc" stroke-width="2"/>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Pretendard Variable, sans-serif">
<rect width="${W}" height="${H}" fill="#ffffff"/>
<rect x="18" y="18" width="${W - 36}" height="${H - 36}" fill="none" stroke="#1a1a1a" stroke-width="3"/>
<rect x="28" y="28" width="${W - 56}" height="${H - 56}" fill="none" stroke="#1a1a1a" stroke-width="3"/>
<text x="${W / 2}" y="110" text-anchor="middle" font-family="Noto Serif KR, serif" font-weight="900" font-size="44" letter-spacing="14" fill="#1a1a1a">${esc(d.heading)}</text>
${lines}
<text x="60" y="${H - 70}" font-size="22" fill="#56544f">${esc(d.footer)}</text>
<g transform="translate(${W - 210} ${H - 210}) rotate(-8 80 80)" opacity="0.9">
<circle cx="80" cy="80" r="70" fill="none" stroke="#b02a17" stroke-width="8"/><circle cx="80" cy="80" r="59" fill="none" stroke="#b02a17" stroke-width="2.5"/>
<text x="80" y="76" text-anchor="middle" font-family="Noto Serif KR, serif" font-weight="900" font-size="${d.sealTop.length > 2 ? 27 : 32}" fill="#b02a17">${esc(d.sealTop)}</text>
<text x="80" y="108" text-anchor="middle" font-weight="700" font-size="18" fill="#b02a17">${SEAL_NAME}</text></g>
</svg>`;
}

async function svgToPngBlob(svg: string): Promise<Blob> {
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error("svg_load_failed"));
      img.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    canvas.getContext("2d")!.drawImage(img, 0, 0);
    return await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("png_failed"))), "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function OrderCard({ data }: { data: OrderData }) {
  const [msg, setMsg] = useState<string | null>(null);
  const busy = useRef(false);
  async function save() {
    if (busy.current) return;
    busy.current = true;
    try {
      const blob = await svgToPngBlob(orderSvg(data));
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "context-geo-card.png";
      a.click();
      URL.revokeObjectURL(a.href);
      setMsg("이미지를 저장했습니다.");
    } catch {
      setMsg("이미지를 만들지 못했습니다. 화면을 캡처해 주세요.");
    } finally {
      busy.current = false;
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setMsg("링크를 복사했습니다.");
    } catch {
      setMsg("링크를 복사하지 못했습니다.");
    }
  }
  return (
    <div>
      <div className="order">
        <p className="hd">{data.heading}</p>
        <table>
          <tbody>
            <tr><td>회사</td><td>{data.company}</td></tr>
            <tr><td>부서</td><td>{data.dept}</td></tr>
            {data.rows.map(([k, v]) => (
              <tr key={k}><td>{k}</td><td className={k === "직급" || k === "결과" ? "rk" : undefined}>{v}</td></tr>
            ))}
          </tbody>
        </table>
        <p className="ft">{data.footer}</p>
        <Seal top={data.sealTop} bottom={SEAL_NAME} />
      </div>
      <button className="btn" type="button" onClick={save}>이미지 저장</button>
      <button className="btn line" type="button" onClick={copy}>링크 복사</button>
      {msg && <p className="small" role="status">{msg}</p>}
    </div>
  );
}
