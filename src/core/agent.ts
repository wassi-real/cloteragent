import { randomUUID } from "node:crypto";
import { openAgentDb } from "../db/client.js";
import { readAgentConfig, type AgentConfig, DEFAULT_SYSTEM_PROMPT } from "./config.js";
import { chat, loadLLMConfig, type ChatMessage, type ToolCall } from "./llm.js";
import { MemoryStore } from "./memory.js";
import { SkillStore } from "./skills.js";
import type { ToolRegistry, AgentContext } from "./tools.js";
import { defaultRegistry } from "../tools/index.js";

/**
 * The Agent runtime: ties LLM + tools + memory + skills together.
 *
 * A "turn" is: user message in -> (LLM thinks, optionally calls tools in a
 * loop) -> assistant message out. Every turn is persisted in the messages
 * table so it survives restarts and is shared across gateways.
 */

export interface AgentTurnInput {
  sessionId?: string;
  source?: string;
  userMessage: string;
  /** Optional callback invoked as the agent emits events (for streaming UIs). */
  onEvent?: (e: AgentEvent) => void;
  /** Override allow-shell for this turn. Defaults to false. */
  allowShell?: boolean;
  /** Working directory for file/shell tools. Defaults to process.cwd(). */
  cwd?: string;
  /** Cap on tool-call iterations to avoid runaway loops. */
  maxSteps?: number;
}

export type AgentEvent =
  | { type: "thinking"; step: number }
  | { type: "tool_call"; name: string; args: unknown }
  | { type: "tool_result"; name: string; result: unknown; durationMs: number }
  | { type: "tool_error"; name: string; error: string }
  | { type: "assistant_message"; content: string }
  | { type: "done"; sessionId: string; steps: number };

export interface AgentTurnResult {
  sessionId: string;
  reply: string;
  steps: number;
}

export class Agent {
  readonly config: AgentConfig;
  readonly memory: MemoryStore;
  readonly skills: SkillStore;
  readonly tools: ToolRegistry;

  constructor(name: string, tools?: ToolRegistry) {
    this.config = readAgentConfig(name);
    this.memory = new MemoryStore(name);
    this.skills = new SkillStore(name);
    this.tools = tools ?? defaultRegistry();
  }

  async chat(input: AgentTurnInput): Promise<AgentTurnResult> {
    const sessionId = input.sessionId ?? randomUUID();
    const source = input.source ?? "cli";
    const maxSteps = input.maxSteps ?? 8;

    const ctx: AgentContext = {
      agentName: this.config.name,
      sessionId,
      memory: this.memory,
      skills: this.skills,
      db: openAgentDb(this.config.name),
      cwd: input.cwd ?? process.cwd(),
      allowShell: Boolean(input.allowShell),
    };

    this.memory.appendMessage({
      sessionId,
      source,
      role: "user",
      content: input.userMessage,
    });

    const llmCfg = loadLLMConfig({
      baseUrl: this.config.llmBaseUrl,
      model: this.config.model,
      provider: this.config.llmProvider,
    });

    const allowedTools = this.config.toolsEnabled;
    const toolDefs = this.tools.toOpenAITools(allowedTools);

    const messages: ChatMessage[] = this.buildMessages(sessionId);

    let steps = 0;
    let finalReply = "";

    while (steps < maxSteps) {
      steps++;
      input.onEvent?.({ type: "thinking", step: steps });

      const res = await chat(llmCfg, {
        messages,
        tools: toolDefs.length > 0 ? toolDefs : undefined,
        temperature: this.config.temperature,
        max_tokens: this.config.maxTokens,
      });

      if (res.toolCalls.length === 0) {
        finalReply = res.content || "";
        messages.push({ role: "assistant", content: finalReply });
        this.memory.appendMessage({
          sessionId,
          source,
          role: "assistant",
          content: finalReply,
        });
        input.onEvent?.({ type: "assistant_message", content: finalReply });
        break;
      }

      // The model wants to call tools. Persist the assistant turn (with
      // tool_calls) so the conversation log is faithful, then run the tools.
      messages.push({
        role: "assistant",
        content: res.content ?? "",
        tool_calls: res.toolCalls,
      });
      this.memory.appendMessage({
        sessionId,
        source,
        role: "assistant",
        content:
          res.content ||
          `[tool_calls: ${res.toolCalls.map((c) => c.function.name).join(", ")}]`,
      });

      for (const call of res.toolCalls) {
        const result = await this.runTool(call, ctx, input.onEvent);
        const resultStr = jsonSafeStringify(result);
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: resultStr,
        });
        this.memory.appendMessage({
          sessionId,
          source,
          role: "tool",
          content: resultStr,
          toolCallId: call.id,
          toolName: call.function.name,
        });
      }
    }

    if (steps >= maxSteps && !finalReply) {
      finalReply =
        "[Stopped: hit max tool-call iterations. Ask me to try a smaller next step.]";
      this.memory.appendMessage({
        sessionId,
        source,
        role: "assistant",
        content: finalReply,
      });
      input.onEvent?.({ type: "assistant_message", content: finalReply });
    }

    input.onEvent?.({ type: "done", sessionId, steps });
    return { sessionId, reply: finalReply, steps };
  }

  /**
   * Build the LLM message list for a fresh turn: system prompt + the
   * user/assistant *text* turns from prior history. Tool messages and the
   * synthetic "[tool_calls: ...]" bridge messages are intentionally skipped:
   * they only make sense paired with their original `tool_calls` metadata,
   * which we don't persist verbatim. Tool calls within the *current* turn
   * still work fine because they live in the in-memory `messages` array.
   */
  private buildMessages(sessionId: string): ChatMessage[] {
    const sys = this.config.systemPrompt?.trim().length
      ? this.config.systemPrompt
      : DEFAULT_SYSTEM_PROMPT;

    const messages: ChatMessage[] = [{ role: "system", content: sys }];

    const history = this.memory.recentMessages(sessionId, 40);
    for (const m of history) {
      if (m.role === "user") {
        messages.push({ role: "user", content: m.content });
      } else if (m.role === "assistant") {
        if (m.content.startsWith("[tool_calls:")) continue;
        if (m.content.trim().length === 0) continue;
        messages.push({ role: "assistant", content: m.content });
      }
    }
    return messages;
  }

  private async runTool(
    call: ToolCall,
    ctx: AgentContext,
    onEvent?: (e: AgentEvent) => void,
  ): Promise<unknown> {
    const tool = this.tools.get(call.function.name);
    let args: unknown = {};
    try {
      args = call.function.arguments ? JSON.parse(call.function.arguments) : {};
    } catch (e) {
      const err = `Invalid JSON arguments: ${(e as Error).message}`;
      onEvent?.({ type: "tool_error", name: call.function.name, error: err });
      return { ok: false, error: err };
    }
    if (!tool) {
      onEvent?.({ type: "tool_error", name: call.function.name, error: "Unknown tool" });
      return { ok: false, error: `Unknown tool: ${call.function.name}` };
    }
    if (!this.config.toolsEnabled.includes(tool.name)) {
      onEvent?.({
        type: "tool_error",
        name: tool.name,
        error: "Tool not enabled for this agent",
      });
      return { ok: false, error: `Tool ${tool.name} is not enabled for this agent.` };
    }

    onEvent?.({ type: "tool_call", name: tool.name, args });
    const start = Date.now();
    try {
      const result = await tool.run(args, ctx);
      const duration = Date.now() - start;
      ctx.db
        .prepare(
          `INSERT INTO tool_runs (session_id, tool_name, args_json, result_json, duration_ms)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          ctx.sessionId,
          tool.name,
          JSON.stringify(args),
          jsonSafeStringify(result),
          duration,
        );
      onEvent?.({ type: "tool_result", name: tool.name, result, durationMs: duration });
      return result;
    } catch (e) {
      const error = (e as Error).message;
      const duration = Date.now() - start;
      ctx.db
        .prepare(
          `INSERT INTO tool_runs (session_id, tool_name, args_json, error, duration_ms)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(ctx.sessionId, tool.name, JSON.stringify(args), error, duration);
      onEvent?.({ type: "tool_error", name: tool.name, error });
      return { ok: false, error };
    }
  }
}

function jsonSafeStringify(value: unknown): string {
  try {
    const s = JSON.stringify(value);
    // Cap response size sent back to the model to avoid blowing context.
    if (s.length > 32_000) return s.slice(0, 32_000) + '..."[truncated]"';
    return s;
  } catch {
    return JSON.stringify({ ok: false, error: "Could not serialize tool result." });
  }
}
