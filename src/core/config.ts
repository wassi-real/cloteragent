import fs from "node:fs";
import { z } from "zod";
import { agentPaths, ensureAgentDirs } from "./paths.js";

export const AgentConfigSchema = z.object({
  name: z.string().min(1),
  createdAt: z.string(),
  systemPrompt: z.string().default(""),
  model: z.string().optional(),
  llmBaseUrl: z.string().optional(),
  llmProvider: z
    .enum(["openai", "openrouter", "anthropic", "ollama", "groq", "together"])
    .optional(),
  temperature: z.number().min(0).max(2).default(0.7),
  maxTokens: z.number().int().positive().default(2048),
  toolsEnabled: z.array(z.string()).default([
    "file.read",
    "file.write",
    "shell.run",
    "http.request",
    "web.search",
    "memory.save",
    "memory.search",
    "skill.create",
    "skill.search",
    "task.schedule",
  ]),
});

export type AgentConfig = z.infer<typeof AgentConfigSchema>;

export function readAgentConfig(name: string): AgentConfig {
  const p = agentPaths(name);
  if (!fs.existsSync(p.config)) {
    throw new Error(
      `Agent "${name}" not found. Run: cloter create ${name}`,
    );
  }
  const raw = JSON.parse(fs.readFileSync(p.config, "utf8"));
  return AgentConfigSchema.parse(raw);
}

export function writeAgentConfig(cfg: AgentConfig): void {
  const p = ensureAgentDirs(cfg.name);
  AgentConfigSchema.parse(cfg);
  fs.writeFileSync(p.config, JSON.stringify(cfg, null, 2));
}

export const DEFAULT_SYSTEM_PROMPT = `You are CloterAgent, a self-hosted AI worker.

You have persistent memory across conversations and access to tools.
When you learn something useful about the user or solve a non-trivial task,
SAVE it to memory or create a skill so you can reuse it later.

Guidelines:
- Be concise and direct. No filler.
- Prefer using tools to guessing. If you need information, fetch it.
- Before answering a complex question, search memory and skills first.
- After completing a complex task, consider creating a skill (skill.create).
- When something is a stable user fact (preferences, project info, key facts),
  save it with memory.save using the appropriate type.
- Never invent file paths, URLs, or tool results.`;
