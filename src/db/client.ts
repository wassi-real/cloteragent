import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database, { type Database as DB } from "better-sqlite3";
import { agentPaths, ensureAgentDirs } from "../core/paths.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** Resolve schema.sql relative to compiled or source location. */
function loadSchema(): string {
  const candidates = [
    path.join(__dirname, "schema.sql"),
    path.join(__dirname, "..", "..", "src", "db", "schema.sql"),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return fs.readFileSync(c, "utf8");
  }
  throw new Error(
    `schema.sql not found. Tried: ${candidates.join(", ")}`,
  );
}

const cache = new Map<string, DB>();

export function openAgentDb(name: string): DB {
  const cached = cache.get(name);
  if (cached && cached.open) return cached;

  ensureAgentDirs(name);
  const p = agentPaths(name);
  const db = new Database(p.db);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(loadSchema());

  // Make sure the agent row exists.
  db.prepare(
    "INSERT OR IGNORE INTO agents (name) VALUES (?)",
  ).run(name);

  cache.set(name, db);
  return db;
}

export function closeAll(): void {
  for (const db of cache.values()) {
    try {
      db.close();
    } catch {
      // ignore
    }
  }
  cache.clear();
}
