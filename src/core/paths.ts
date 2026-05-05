import os from "node:os";
import path from "node:path";
import fs from "node:fs";

/**
 * CloterAgent stores all per-user state under CLOTER_HOME (defaults to ~/.cloter).
 * Each agent gets an isolated directory with its own config, db, skills, and logs.
 */

export function cloterHome(): string {
  const override = process.env.CLOTER_HOME;
  if (override && override.trim().length > 0) return path.resolve(override);
  return path.join(os.homedir(), ".cloter");
}

export function agentsRoot(): string {
  return path.join(cloterHome(), "agents");
}

export function agentDir(name: string): string {
  return path.join(agentsRoot(), name);
}

export interface AgentPaths {
  root: string;
  config: string;
  db: string;
  skills: string;
  logs: string;
  tools: string;
}

export function agentPaths(name: string): AgentPaths {
  const root = agentDir(name);
  return {
    root,
    config: path.join(root, "config.json"),
    db: path.join(root, "memory.db"),
    skills: path.join(root, "skills"),
    logs: path.join(root, "logs"),
    tools: path.join(root, "tools"),
  };
}

export function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
}

export function ensureAgentDirs(name: string): AgentPaths {
  const p = agentPaths(name);
  ensureDir(p.root);
  ensureDir(p.skills);
  ensureDir(p.logs);
  ensureDir(p.tools);
  return p;
}

export function listAgents(): string[] {
  const root = agentsRoot();
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
}

export function agentExists(name: string): boolean {
  return fs.existsSync(agentPaths(name).config);
}
