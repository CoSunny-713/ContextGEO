import Anthropic from "@anthropic-ai/sdk";
import { MEASUREMENT_SPEC, type SearchTrace } from "@geo/core";

/**
 * LLM 포트. 엔진을 바꾸거나 늘릴 때(ChatGPT·Gemini) 이 접점의 구현체를 하나 더 만든다. 지금은 Claude 하나.
 * 테스트는 FakeLlm을 쓰고 실제 API를 부르지 않는다.
 * 실제 구현은 Worker Secret GEO_CLAUDE_KEY로만 인증한다 (ANTHROPIC_API_KEY 미사용).
 */
export interface Citation { url: string; title?: string; citedText?: string }
export interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  server_tool_use?: { web_search_requests?: number } | null;
}
export interface AskResult {
  model: string;
  stopReason: string | null;
  text: string;
  citations: Citation[];
  usage: Usage;
  /** 모델이 실제로 한 검색 (응답에 이미 들어 있는 데이터, 추가 비용 없음) */
  search: SearchTrace;
}
export interface LlmClient {
  /** 측정 질문 (웹 검색 1회) */
  ask(prompt: string): Promise<AskResult>;
  /** 판정 (검색 없음, JSON) */
  judge(system: string, user: string): Promise<{ json: unknown; usage: Usage; model: string }>;
}

/**
 * 단가 (claude-api 스킬 가격표 2026-11-03 캐시: Haiku 5.5 입력 $0.10/M, 출력 $0.50/M, 프롬프트 100K 이하).
 * 웹 검색 $10/1,000회. 캐시 쓰기는 1.25배로 보수 계산. 실측(P2-4)에서 Console 사용 내역과 대조할 것.
 */
export const PRICE_MICRO = { inputPerToken: 0.1, outputPerToken: 0.5, perSearch: 10_000 } as const;

export function costMicro(u: Usage): number {
  const input = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + 1.25 * (u.cache_creation_input_tokens ?? 0);
  const searches = u.server_tool_use?.web_search_requests ?? 0;
  return Math.ceil(input * PRICE_MICRO.inputPerToken + (u.output_tokens ?? 0) * PRICE_MICRO.outputPerToken + searches * PRICE_MICRO.perSearch);
}

/** 호출 전 예약액: 검색 상한 횟수 + 입력 50K + 출력 max_tokens 상한 → 넉넉히 잡는다 */
export const ASK_RESERVE_MICRO = MEASUREMENT_SPEC.webSearchMaxUses * PRICE_MICRO.perSearch + 50_000 * PRICE_MICRO.inputPerToken + MEASUREMENT_SPEC.maxTokens * PRICE_MICRO.outputPerToken; // v4.1 검색 3회 기준 ≈ $0.037
export const JUDGE_RESERVE_MICRO = 20_000 * PRICE_MICRO.inputPerToken + 1000 * PRICE_MICRO.outputPerToken; // ≈ $0.0025

type ContentBlock = {
  type: string;
  text?: string;
  citations?: Array<{ url?: string; title?: string | null; cited_text?: string }> | null;
  /** server_tool_use (web_search): { query } */
  name?: string;
  input?: { query?: unknown } | null;
  /** web_search_tool_result: 결과 목록 또는 오류 */
  content?: Array<{ type?: string; url?: string; title?: string | null }> | { type?: string; error_code?: string } | null;
};

const MAX_QUERY_LEN = 200;
const MAX_RESULTS = 30;

/** 응답 본문에서 검색어·검색 결과·검색 오류를 꺼낸다. 결과 URL은 https만, 본문(encrypted_content)은 저장하지 않는다. */
export function extractSearch(content: ContentBlock[]): SearchTrace {
  const queries: string[] = [];
  const results: SearchTrace["results"] = [];
  const seen = new Set<string>();
  let error: string | null = null;
  let used = false;
  for (const b of content) {
    if (b.type === "server_tool_use" && b.name === "web_search") {
      used = true;
      const q = b.input?.query;
      if (typeof q === "string" && q.trim()) queries.push(q.trim().slice(0, MAX_QUERY_LEN));
    }
    if (b.type === "web_search_tool_result") {
      used = true;
      if (Array.isArray(b.content)) {
        for (const x of b.content) {
          if (x?.type !== "web_search_result" || typeof x.url !== "string" || !x.url.startsWith("https://") || seen.has(x.url)) continue;
          seen.add(x.url);
          if (results.length < MAX_RESULTS) results.push({ url: x.url, ...(x.title ? { title: String(x.title).slice(0, 200) } : {}) });
        }
      } else if (b.content && typeof b.content === "object" && "error_code" in b.content) {
        error = String(b.content.error_code ?? "unknown").slice(0, 60);
      }
    }
  }
  return { searched: used, queries, results, error };
}

export function extractAnswer(content: ContentBlock[]): { text: string; citations: Citation[] } {
  const text: string[] = [];
  const seen = new Map<string, Citation>();
  for (const b of content) {
    if (b.type !== "text" || typeof b.text !== "string") continue;
    text.push(b.text);
    for (const c of b.citations ?? []) {
      if (!c.url || !c.url.startsWith("https://")) continue; // 링크는 https citation만 (레드팀 필수 7)
      if (!seen.has(c.url)) seen.set(c.url, { url: c.url, title: c.title ?? undefined, citedText: c.cited_text });
    }
  }
  return { text: text.join(""), citations: [...seen.values()] };
}

export class AnthropicLlm implements LlmClient {
  private client: Anthropic;
  constructor(apiKey: string) {
    this.client = new Anthropic({ apiKey, maxRetries: 1 });
  }

  async ask(prompt: string): Promise<AskResult> {
    const msg = await this.client.messages.create({
      model: MEASUREMENT_SPEC.model,
      max_tokens: MEASUREMENT_SPEC.maxTokens,
      output_config: { effort: MEASUREMENT_SPEC.effort },
      tools: [
        {
          type: MEASUREMENT_SPEC.webSearchTool,
          name: "web_search",
          max_uses: MEASUREMENT_SPEC.webSearchMaxUses,
          user_location: { ...MEASUREMENT_SPEC.userLocation },
        },
      ],
      messages: [{ role: "user", content: prompt }],
    });
    const blocks = msg.content as unknown as ContentBlock[];
    const { text, citations } = extractAnswer(blocks);
    return { model: msg.model, stopReason: msg.stop_reason, text, citations, usage: msg.usage as unknown as Usage, search: extractSearch(blocks) };
  }

  async judge(system: string, user: string) {
    const msg = await this.client.messages.create({
      model: MEASUREMENT_SPEC.model,
      max_tokens: 1000,
      output_config: { effort: "low" },
      system,
      messages: [{ role: "user", content: user }],
    });
    const text = (msg.content as unknown as ContentBlock[]).filter((b) => b.type === "text").map((b) => b.text).join("");
    let json: unknown = null;
    const m = /\{[\s\S]*\}/.exec(text);
    if (m) {
      try {
        json = JSON.parse(m[0]);
      } catch {
        json = null;
      }
    }
    return { json, usage: msg.usage as unknown as Usage, model: msg.model };
  }
}
