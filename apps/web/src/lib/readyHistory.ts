import type { Readiness, ReadinessItem } from "../api";
import { copyText, factLabel, todo } from "./readiness";

/** 지난 점검 기록. 이 브라우저에만 둔다 (서버 저장 0). 고친 뒤 다시 점검하면 무엇이 달라졌는지 보여 주려는 용도. */
export interface ReadyRecord { url: string; kind: Readiness["kind"]; at: number; items: Pick<ReadinessItem, "id" | "status" | "value">[] }
const KEY = "cg:ready";
const MAX = 10;

const sameUrl = (a: string, b: string) => {
  const n = (u: string) => u.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
  return n(a) === n(b);
};
function isRecord(v: unknown): v is ReadyRecord {
  const r = v as ReadyRecord | null;
  return typeof r === "object" && r !== null && typeof r.url === "string" && (r.kind === "shop" || r.kind === "service") && Number.isFinite(r.at) && Array.isArray(r.items) && r.items.every((i) => typeof i === "object" && i !== null && typeof i.id === "string");
}

export const readyHistory = {
  all(): ReadyRecord[] {
    try {
      const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
      return Array.isArray(v) ? v.filter(isRecord) : [];
    } catch {
      return [];
    }
  },
  latest(): ReadyRecord | null {
    return this.all()[0] ?? null;
  },
  /** 저장하고, 같은 페이지의 지난 기록을 돌려준다. linked: 링크로 받아 온 기록 (이 브라우저에 없을 수 있다) */
  save(r: Readiness, at: number, linked: ReadyRecord | null = null): { now: ReadyRecord; prev: ReadyRecord | null } {
    const same = (x: ReadyRecord) => x.kind === r.kind && sameUrl(x.url, r.page.url);
    const old = this.all();
    const now: ReadyRecord = { url: r.page.url, kind: r.kind, at, items: r.items.filter((i) => factLabel(i.id, r.kind)).map(({ id, status, value }) => ({ id, status, value })) };
    try {
      localStorage.setItem(KEY, JSON.stringify([now, ...old.filter((x) => !same(x))].slice(0, MAX)));
    } catch {
      /* 저장이 막힌 브라우저: 비교만 못 한다 */
    }
    return { now, prev: (linked && same(linked) ? linked : old.find(same)) ?? null };
  },
  clear() {
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* 저장이 막힌 브라우저 */
    }
  },
};

export interface Change { found: ReadinessItem["id"][]; lost: ReadinessItem["id"][] }
/** 지난번과 달라진 항목. 확인하지 못한 항목(unknown)은 비교하지 않는다. */
export function compare(prev: ReadyRecord, r: Readiness): Change {
  const before = new Map(prev.items.map((i) => [i.id, i.status]));
  const changed = (from: string, to: string) => r.items.filter((i) => before.get(i.id) === from && i.status === to).map((i) => i.id);
  return { found: changed("fail", "pass"), lost: changed("pass", "fail") };
}

export const dayLabel = (ms: number) => {
  const d = new Date(ms);
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
};

/**
 * 다른 기기에서 이어서 점검하는 링크. 휴대폰으로 점검하고 PC에서 고치는 경우가 많다.
 * 결과는 # 뒤에 넣는다: 브라우저가 서버로 보내지 않는 자리라 서버에는 아무것도 남지 않는다.
 */
const FACTS: Record<ReadyRecord["kind"], ReadinessItem["id"][]> = { shop: ["price", "shipping", "refund", "reviews"], service: ["price", "refund"] };
const CODE = { pass: "p", fail: "f", unknown: "u" } as const;

export function recordLink(rec: ReadyRecord, origin: string): string {
  const s = FACTS[rec.kind].map((id) => CODE[rec.items.find((i) => i.id === id)?.status ?? "unknown"]).join("");
  return `${origin}/ready#${new URLSearchParams({ u: rec.url, k: rec.kind, s, t: String(Math.floor(rec.at / 1000)) })}`;
}

export function parseLink(hash: string): ReadyRecord | null {
  const q = new URLSearchParams(hash.replace(/^#/, ""));
  const [u, kind, s, t] = [q.get("u"), q.get("k"), q.get("s"), Number(q.get("t"))];
  if (!u || u.length > 2000 || !/^https:\/\/[^\s/]+\//.test(u) || (kind !== "shop" && kind !== "service")) return null;
  const ids = FACTS[kind];
  if (!s || !/^[pfu]+$/.test(s) || s.length !== ids.length || !(t > 0 && t < 1e11)) return null;
  const status = { p: "pass", f: "fail", u: "unknown" } as const;
  return { url: u, kind, at: t * 1000, items: ids.map((id, i) => ({ id, status: status[s[i] as "p" | "f" | "u"] })) };
}

/** 나에게나 페이지를 고치는 사람에게 보낼 글 */
export function handoff(rec: ReadyRecord, r: Readiness, origin: string): string {
  const rows = todo(r);
  const lines = rows.map((t) => `- ${t.label}: ${t.text}`);
  return [`${r.domain} 페이지에서 고칠 내용`, ...lines, copyText(rows) ? "(○에는 실제 금액과 날짜)" : "", "", "고친 뒤 다시 점검하기", recordLink(rec, origin)].filter((l, i) => l !== "" || i > lines.length + 1).join("\n");
}
