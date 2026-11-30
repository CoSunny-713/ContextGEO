/** 회사 이름·도메인 매칭 (코드로만 판정, LLM 없음). */

export interface CompanyIdentity {
  name: string;
  aliases: string[];
  domain: string; // 예: "example.com" (소문자, www 없음)
}

/**
 * 정규화 결과를 기억해 둔다. 같은 답변 본문을 이름·별칭·도메인마다, 같은 업종의 회사마다 다시 정규화하던 것이
 * 재채점 CPU의 대부분이었다 (Workers 무료 플랜 요청당 10ms, 리뷰 H4). 결과는 같다: 순수 함수의 캐시.
 */
const NORMALIZED = new Map<string, string>();
const NORMALIZED_MAX = 512;

export function normalizeText(s: string): string {
  const hit = NORMALIZED.get(s);
  if (hit !== undefined) return hit;
  // /\s+/g → " " 와 같은 결과. 홑 공백까지 매번 바꾸지 않게 두 칸 이상이거나 공백이 아닌 빈칸만 고른다 (3배 빠름)
  const out = s.normalize("NFKC").toLowerCase().replace(/\s{2,}|[^\S ]/g, " ");
  if (NORMALIZED.size >= NORMALIZED_MAX) NORMALIZED.clear();
  NORMALIZED.set(s, out);
  return out;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const HANGUL = /[\uac00-\ud7a3\u3131-\u318e]/;

/** 이름 바로 뒤에 붙어도 같은 이름으로 보는 조사 (긴 것부터 대조) */
const PARTICLES = [
  "으로서", "으로써", "에서는", "이라는", "이라고", "이라면", "에게서",
  "에서", "에게", "으로", "까지", "부터", "처럼", "보다", "이나", "이랑", "하고", "이란", "라는", "라고", "로서", "로써", "께서", "이며", "이고", "와는", "과는", "로는", "에는", "만큼",
  "은", "는", "이", "가", "을", "를", "의", "도", "와", "과", "로", "에", "만", "나", "랑", "란", "며", "고",
].sort((a, b) => b.length - a.length);

/** 한글이 들어간 이름: 공백 유무를 무시하고("클로바 노트" = "클로바노트") 앞은 한글이 아니고 뒤는 끝·비한글·조사일 때만 인정 */
function hangulMentions(hay: string, needle: string): boolean {
  const chars = [...needle.replace(/\s+/g, "")];
  if (chars.length === 0) return false;
  const re = new RegExp(chars.map(escapeRe).join("\\s?"), "g");
  for (let m = re.exec(hay); m !== null; m = re.exec(hay)) {
    const before = m.index > 0 ? hay[m.index - 1]! : "";
    const after = hay.slice(m.index + m[0].length);
    re.lastIndex = m.index + 1;
    if (before && HANGUL.test(before)) continue; // "어노이"의 "노이"
    if (after === "" || !HANGUL.test(after[0]!)) return true;
    const p = PARTICLES.find((x) => after.startsWith(x));
    if (p && (after.length === p.length || !HANGUL.test(after[p.length]!))) return true; // "다글로는", "노이가"
    // 그 밖의 한글이 이어지면 다른 단어 ("노이즈")
  }
  return false;
}

/** 이름·별칭·도메인 중 하나가 원문에 같은 이름으로 등장하는가 (단어 하나로) */
export function termMentioned(text: string, term: string): boolean {
  const hay = normalizeText(text);
  const n = normalizeText(term).trim();
  if (n.length < 2) return false;
  if (/^[a-z0-9.\- ]+$/.test(n)) return new RegExp(`(^|[^a-z0-9])${escapeRe(n)}([^a-z0-9]|$)`).test(hay);
  return hangulMentions(hay, n);
}

/**
 * 이름/별칭이 원문에 등장하는가 (레드팀 2-3 반영).
 * 영문·숫자는 단어 경계로("Notion"이 "notional"에 걸리지 않게),
 * 한글은 조사만 붙는 경우를 인정하고 다른 글자가 이어지면 다른 단어로 본다("노이"가 "노이즈"에 걸리지 않게).
 */
export function mentions(text: string, who: CompanyIdentity): boolean {
  return [who.name, ...who.aliases, who.domain].some((t) => termMentioned(text, t));
}

export function hostOf(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** URL이 회사 도메인(또는 그 하위 도메인)인가 */
export function isOwnDomain(url: string, domain: string): boolean {
  const h = hostOf(url);
  const d = domain.toLowerCase().replace(/^www\./, "");
  return h !== null && (h === d || h.endsWith(`.${d}`));
}

export interface GenericContext {
  categoryName?: string | null;
  /** 이 카테고리 질문 문구 */
  prompts: string[];
  /** 이 카테고리 최근 답변 본문 (빈도 검사용) */
  answers: string[];
}

/**
 * 이름·별칭으로 쓰면 발견도가 부풀려지는 일반어인가 (레드팀 2-4).
 * - 카테고리 이름이나 질문 문구에 들어 있는 말 ("회의록", "AI 회의록")
 * - checkFrequency면: 이 카테고리 답변의 절반 이상에 나오는 말 (답변 4개 이상일 때만)
 * 회사 이름에는 빈도 검사를 하지 않는다 (선두 서비스는 원래 답변 대부분에 나온다).
 */
export function isGenericTerm(term: string, ctx: GenericContext, checkFrequency = true): boolean {
  const n = normalizeText(term).trim();
  if (n.length < 2) return true;
  const cat = ctx.categoryName ? normalizeText(ctx.categoryName) : "";
  if (cat && (cat.includes(n) || n.includes(cat))) return true;
  const squash = (s: string) => normalizeText(s).replace(/\s+/g, "");
  if (ctx.prompts.some((p) => squash(p).includes(n.replace(/\s+/g, "")))) return true;
  if (checkFrequency && ctx.answers.length >= 4) {
    const hits = ctx.answers.filter((a) => termMentioned(a, term)).length;
    if (hits * 2 >= ctx.answers.length) return true;
  }
  return false;
}
