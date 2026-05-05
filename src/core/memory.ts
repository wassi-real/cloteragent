import type { Database as DB } from "better-sqlite3";
import { openAgentDb } from "../db/client.js";

export type MemoryType =
  | "user_profile"
  | "project_info"
  | "preference"
  | "task_result"
  | "important_fact"
  | "other";

export interface Memory {
  id: number;
  type: MemoryType;
  title: string;
  content: string;
  tags: string | null;
  source: string | null;
  importance: number;
  created_at: string;
  updated_at: string;
}

export interface SaveMemoryInput {
  type: MemoryType;
  title: string;
  content: string;
  tags?: string[];
  source?: string;
  importance?: number;
}

export interface MessageRow {
  id: number;
  session_id: string;
  source: string;
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_call_id: string | null;
  tool_name: string | null;
  created_at: string;
}

export class MemoryStore {
  constructor(private agent: string) {}

  private db(): DB {
    return openAgentDb(this.agent);
  }

  // --- messages -----------------------------------------------------------

  appendMessage(args: {
    sessionId: string;
    source: string;
    role: MessageRow["role"];
    content: string;
    toolCallId?: string;
    toolName?: string;
  }): number {
    const stmt = this.db().prepare(
      `INSERT INTO messages (session_id, source, role, content, tool_call_id, tool_name)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const r = stmt.run(
      args.sessionId,
      args.source,
      args.role,
      args.content,
      args.toolCallId ?? null,
      args.toolName ?? null,
    );
    return Number(r.lastInsertRowid);
  }

  recentMessages(sessionId: string, limit = 40): MessageRow[] {
    const rows = this.db()
      .prepare(
        `SELECT * FROM messages WHERE session_id = ? ORDER BY id DESC LIMIT ?`,
      )
      .all(sessionId, limit) as MessageRow[];
    return rows.reverse();
  }

  // --- long-term memories -------------------------------------------------

  save(input: SaveMemoryInput): Memory {
    const tags = input.tags?.join(",") ?? null;
    const stmt = this.db().prepare(
      `INSERT INTO memories (type, title, content, tags, source, importance)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const r = stmt.run(
      input.type,
      input.title,
      input.content,
      tags,
      input.source ?? null,
      input.importance ?? 1,
    );
    return this.get(Number(r.lastInsertRowid))!;
  }

  get(id: number): Memory | undefined {
    return this.db()
      .prepare(`SELECT * FROM memories WHERE id = ?`)
      .get(id) as Memory | undefined;
  }

  delete(id: number): boolean {
    const r = this.db().prepare(`DELETE FROM memories WHERE id = ?`).run(id);
    return r.changes > 0;
  }

  list(opts: { type?: MemoryType; limit?: number } = {}): Memory[] {
    const { type, limit = 50 } = opts;
    if (type) {
      return this.db()
        .prepare(
          `SELECT * FROM memories WHERE type = ? ORDER BY importance DESC, id DESC LIMIT ?`,
        )
        .all(type, limit) as Memory[];
    }
    return this.db()
      .prepare(
        `SELECT * FROM memories ORDER BY importance DESC, id DESC LIMIT ?`,
      )
      .all(limit) as Memory[];
  }

  /** Full-text search across memories. */
  search(query: string, limit = 10): Memory[] {
    const cleaned = sanitizeFtsQuery(query);
    if (!cleaned) return [];
    try {
      return this.db()
        .prepare(
          `SELECT m.* FROM memories m
           JOIN memories_fts f ON f.rowid = m.id
           WHERE memories_fts MATCH ?
           ORDER BY rank LIMIT ?`,
        )
        .all(cleaned, limit) as Memory[];
    } catch {
      // Fallback if the FTS query is malformed.
      const like = `%${query}%`;
      return this.db()
        .prepare(
          `SELECT * FROM memories WHERE title LIKE ? OR content LIKE ? OR tags LIKE ?
           ORDER BY importance DESC, id DESC LIMIT ?`,
        )
        .all(like, like, like, limit) as Memory[];
    }
  }
}

/**
 * SQLite FTS5 has a small DSL and barfs on unbalanced quotes / parens / colons.
 * Strip non-word chars and re-join terms with AND for safe matching.
 */
function sanitizeFtsQuery(q: string): string {
  const tokens = q
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((t) => t.length > 1);
  if (tokens.length === 0) return "";
  return tokens.map((t) => `${t}*`).join(" ");
}
