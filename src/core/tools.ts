import type { ToolDefinition } from "./llm.js";
import type { MemoryStore } from "./memory.js";
import type { SkillStore } from "./skills.js";
import type { Database as DB } from "better-sqlite3";

/**
 * A Tool is a typed function the agent can call. Each tool exports an OpenAI
 * function-calling schema (used to advertise it to the LLM) and a `run`
 * implementation that executes it against an AgentContext.
 */

export interface AgentContext {
  agentName: string;
  sessionId: string;
  memory: MemoryStore;
  skills: SkillStore;
  db: DB;
  /** Working directory for shell/file tools (defaults to process.cwd()). */
  cwd: string;
  /** Allow potentially-dangerous tools like shell.run? */
  allowShell: boolean;
}

export interface Tool {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  run(args: unknown, ctx: AgentContext): Promise<unknown>;
}

export class ToolRegistry {
  private tools = new Map<string, Tool>();

  register(tool: Tool): void {
    this.tools.set(tool.name, tool);
  }

  registerAll(tools: Tool[]): void {
    for (const t of tools) this.register(t);
  }

  get(name: string): Tool | undefined {
    return this.tools.get(name);
  }

  filter(allowed: string[]): Tool[] {
    return allowed
      .map((n) => this.tools.get(n))
      .filter((t): t is Tool => Boolean(t));
  }

  toOpenAITools(allowed?: string[]): ToolDefinition[] {
    const list = allowed ? this.filter(allowed) : Array.from(this.tools.values());
    return list.map((t) => ({
      type: "function",
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    }));
  }

  size(): number {
    return this.tools.size;
  }
}
