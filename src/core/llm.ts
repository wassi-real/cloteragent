import "dotenv/config";
import {
  effectiveLlmApiKey,
  effectiveLlmBaseUrl,
  effectiveLlmModel,
  effectiveLlmProvider,
} from "./settings.js";

/**
 * Minimal OpenAI-compatible chat client.
 *
 * Works with any provider that exposes /chat/completions in OpenAI shape:
 *   - OpenAI, OpenRouter, Groq, Together, Ollama (>=0.1.32 with /v1), vLLM, LM Studio.
 * Anthropic is supported via the OpenRouter passthrough or via providers that
 * expose Anthropic models behind an OpenAI-shaped endpoint.
 */

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  name?: string;
  tool_call_id?: string;
  tool_calls?: ToolCall[];
}

export interface ToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string; // JSON string
  };
}

export interface ToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ChatRequest {
  model: string;
  messages: ChatMessage[];
  tools?: ToolDefinition[];
  tool_choice?: "auto" | "none" | "required";
  temperature?: number;
  max_tokens?: number;
  stream?: boolean;
}

export interface ChatResponse {
  content: string;
  toolCalls: ToolCall[];
  finishReason: string | null;
  raw: unknown;
}

export interface LLMConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  provider?: string;
}

export function loadLLMConfig(overrides: Partial<LLMConfig> = {}): LLMConfig {
  const baseUrl =
    overrides.baseUrl ||
    effectiveLlmBaseUrl().replace(/\/$/, "") ||
    "https://openrouter.ai/api/v1";
  const apiKey =
    overrides.apiKey !== undefined ? overrides.apiKey : effectiveLlmApiKey();
  const model = overrides.model || effectiveLlmModel() || "openai/gpt-4o-mini";
  const provider =
    overrides.provider !== undefined
      ? overrides.provider
      : effectiveLlmProvider();
  return { baseUrl: baseUrl.replace(/\/$/, ""), apiKey, model, provider };
}

export class LLMError extends Error {
  constructor(message: string, public status?: number, public body?: string) {
    super(message);
    this.name = "LLMError";
  }
}

export async function chat(
  cfg: LLMConfig,
  req: Omit<ChatRequest, "model"> & { model?: string },
): Promise<ChatResponse> {
  if (!cfg.apiKey && !cfg.baseUrl.includes("localhost") && !cfg.baseUrl.includes("127.0.0.1")) {
    throw new LLMError(
      "Missing LLM API key. Run: cloter config setup   (or set CLOTER_LLM_API_KEY / cloter config set llm.apiKey …)",
    );
  }

  const url = `${cfg.baseUrl}/chat/completions`;
  const body: ChatRequest = {
    model: req.model || cfg.model,
    messages: req.messages,
    tools: req.tools,
    tool_choice: req.tools && req.tools.length > 0 ? (req.tool_choice ?? "auto") : undefined,
    temperature: req.temperature,
    max_tokens: req.max_tokens,
  };

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (cfg.apiKey) headers["Authorization"] = `Bearer ${cfg.apiKey}`;
  // OpenRouter likes these (optional, harmless elsewhere).
  if (cfg.baseUrl.includes("openrouter.ai")) {
    headers["HTTP-Referer"] = "https://github.com/cloteragent/cloteragent";
    headers["X-Title"] = "CloterAgent";
  }

  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new LLMError(
      `LLM request failed (${res.status} ${res.statusText})`,
      res.status,
      text,
    );
  }

  const json = (await res.json()) as {
    choices: Array<{
      message: { content?: string | null; tool_calls?: ToolCall[] };
      finish_reason: string | null;
    }>;
  };

  const choice = json.choices?.[0];
  if (!choice) {
    throw new LLMError("LLM returned no choices", res.status, JSON.stringify(json));
  }

  return {
    content: choice.message?.content ?? "",
    toolCalls: choice.message?.tool_calls ?? [],
    finishReason: choice.finish_reason,
    raw: json,
  };
}
