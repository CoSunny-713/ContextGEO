import Anthropic from "@anthropic-ai/sdk";
import { EXTRA_ENGINES, MEASUREMENT_SPEC, type ExtraEngineSpec, type SearchTrace } from "@geo/core";

/**
 * LLM 포트. 측정 질문(ask)은 엔진마다 구현체가 있고(Claude, ChatGPT), 판정(judge)은 같은 규칙을 지키려고 Claude 하나로 한다.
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
  /** 엔진이 직접 계산한 비용(micro-USD). 없으면 Claude 단가(costMicro)로 계산 */
  costMicro?: number;
}
/** 측정 질문 하나 (웹 검색 포함). 엔진마다 구현체가 하나 */
export interface Asker {
  ask(prompt: string): Promise<AskResult>;
}
export interface LlmClient extends Asker {
  /** 측정 질문 (웹 검색 최대 webSearchMaxUses회) */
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

// ── ChatGPT (OpenAI Responses API + web_search) ──────────────────────────────

type OpenAiItem = {
  type?: string;
  status?: string;
  action?: { type?: string; query?: unknown; queries?: unknown; sources?: Array<{ url?: unknown; title?: unknown }> | null } | null;
  content?: Array<{ type?: string; text?: unknown; annotations?: Array<{ type?: string; url?: unknown; title?: unknown }> | null }> | null;
};
export interface OpenAiBody {
  model?: string;
  status?: string;
  incomplete_details?: { reason?: string } | null;
  output?: OpenAiItem[];
  usage?: { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number } | null } | null;
}

/**
 * Responses API 응답에서 본문·인용·검색 기록을 꺼낸다. Claude 쪽 extractAnswer/extractSearch와 같은 규칙:
 * 링크는 https만, 검색 결과는 최대 MAX_RESULTS개, 본문 외 원문은 저장하지 않는다.
 * 검색 결과 목록은 `include: ["web_search_call.action.sources"]`로 받은 "모델이 검색에서 본 URL"이다.
 */
export function extractOpenAi(body: OpenAiBody): { text: string; citations: Citation[]; search: SearchTrace; searchCalls: number; stopReason: string | null } {
  const text: string[] = [];
  const cites = new Map<string, Citation>();
  const queries: string[] = [];
  const results: SearchTrace["results"] = [];
  const seen = new Set<string>();
  let searchCalls = 0;
  let error: string | null = null;
  for (const item of body.output ?? []) {
    if (item.type === "web_search_call") {
      searchCalls++;
      if (item.status === "failed") error = "search_failed";
      const a = item.action ?? {};
      const qs = [a.query, ...(Array.isArray(a.queries) ? a.queries : [])];
      for (const q of qs) if (typeof q === "string" && q.trim()) queries.push(q.trim().slice(0, MAX_QUERY_LEN));
      for (const src of a.sources ?? []) {
        const url = src?.url;
        if (typeof url !== "string" || !url.startsWith("https://") || seen.has(url)) continue;
        seen.add(url);
        if (results.length < MAX_RESULTS) results.push({ url, ...(typeof src.title === "string" && src.title ? { title: src.title.slice(0, 200) } : {}) });
      }
    } else if (item.type === "message") {
      for (const c of item.content ?? []) {
        if (c.type !== "output_text" || typeof c.text !== "string") continue;
        text.push(c.text);
        for (const an of c.annotations ?? []) {
          if (an.type !== "url_citation" || typeof an.url !== "string" || !an.url.startsWith("https://")) continue;
          if (!cites.has(an.url)) cites.set(an.url, { url: an.url, ...(typeof an.title === "string" ? { title: an.title } : {}) });
        }
      }
    }
  }
  // 출력 상한에 걸린 답은 Claude의 max_tokens처럼 '잘림'으로 표시 → 표본에서 뺀다 (isUsable)
  const stopReason = body.status === "incomplete" && body.incomplete_details?.reason === "max_output_tokens" ? "max_tokens" : (body.status ?? null);
  return { text: text.join(""), citations: [...cites.values()], search: { searched: searchCalls > 0, queries, results, error }, searchCalls, stopReason };
}

/** 비용(micro-USD): 캐시 안 된 입력 + 캐시 입력 + 출력 + 검색 호출 수 × 단가. 검색 호출은 web_search_call 항목 수로 보수적으로 센다 */
export function openAiCostMicro(spec: ExtraEngineSpec, body: OpenAiBody, searchCalls: number): number {
  const input = body.usage?.input_tokens ?? 0;
  const cached = Math.min(input, body.usage?.input_tokens_details?.cached_tokens ?? 0);
  const output = body.usage?.output_tokens ?? 0;
  const usd = ((input - cached) * spec.price.inPerM + cached * spec.price.cachedInPerM + output * spec.price.outPerM) / 1e6 + searchCalls * spec.price.perSearch;
  return Math.ceil(usd * 1e6);
}

/**
 * ChatGPT 측정. Worker Secret GEO_OPENAI_KEY로만 인증한다 (OPENAI_API_KEY 미사용: 다른 도구가 같은 키를 쓰지 않게).
 * 조건은 Claude와 맞춘다: 시스템 프롬프트 없음, 한국 위치, 출력 상한 같음, 검색 도구 호출 상한 같음.
 * store: false (OpenAI 쪽에 응답 저장 안 함).
 */
export class OpenAiAsker implements Asker {
  constructor(private apiKey: string, private spec: ExtraEngineSpec = EXTRA_ENGINES.openai, private fetcher: typeof fetch = (i, init) => fetch(i, init)) {}

  async ask(prompt: string): Promise<AskResult> {
    const res = await this.fetcher("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({
        model: this.spec.model,
        input: prompt,
        max_output_tokens: this.spec.maxOutputTokens,
        max_tool_calls: this.spec.maxToolCalls,
        tools: [{ type: "web_search", user_location: { ...MEASUREMENT_SPEC.userLocation } }],
        include: ["web_search_call.action.sources"],
        store: false,
      }),
    });
    const body = (await res.json().catch(() => null)) as (OpenAiBody & { error?: { message?: string } }) | null;
    if (!res.ok || !body) throw new Error(`openai ${res.status}: ${String(body?.error?.message ?? "no body").slice(0, 200)}`);
    const ex = extractOpenAi(body);
    const usage: Usage = { input_tokens: body.usage?.input_tokens ?? 0, output_tokens: body.usage?.output_tokens ?? 0, server_tool_use: { web_search_requests: ex.searchCalls } };
    return {
      model: body.model ?? this.spec.model,
      stopReason: ex.stopReason,
      text: ex.text,
      citations: ex.citations,
      usage,
      search: ex.search,
      costMicro: openAiCostMicro(this.spec, body, ex.searchCalls),
    };
  }
}
