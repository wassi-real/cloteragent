import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import type { Database as DB } from "better-sqlite3";
import { openAgentDb } from "../db/client.js";
import { agentPaths, ensureAgentDirs } from "./paths.js";

/**
 * Skills are reusable how-to documents the agent can recall.
 *
 * They live in two places that stay in sync:
 *   - SQLite (skills table + skills_fts), for fast search
 *   - <agent>/skills/<slug>/SKILL.md on disk, so they're easy to read,
 *     hand-edit, and share (compatible with the agentskills.io shape).
 *
 * SKILL.md format:
 *   ---
 *   name: Deploy SvelteKit to VPS
 *   description: One-liner describing when to use this skill.
 *   tags: [deploy, sveltekit, vps]
 *   ---
 *   # Skill body in markdown...
 */

export interface Skill {
  id: number;
  slug: string;
  name: string;
  description: string;
  body: string;
  tags: string | null;
  uses: number;
  created_at: string;
  updated_at: string;
}

export interface SkillFrontmatter {
  name: string;
  description: string;
  tags?: string[];
}

export class SkillStore {
  constructor(private agent: string) {
    ensureAgentDirs(agent);
  }

  private db(): DB {
    return openAgentDb(this.agent);
  }

  private skillsDir(): string {
    return agentPaths(this.agent).skills;
  }

  /** Insert or update a skill by slug. Mirrors to SKILL.md on disk. */
  upsert(input: {
    name: string;
    description: string;
    body: string;
    tags?: string[];
    slug?: string;
  }): Skill {
    const slug = input.slug ? slugify(input.slug) : slugify(input.name);
    const tags = input.tags?.join(",") ?? null;

    const existing = this.db()
      .prepare(`SELECT * FROM skills WHERE slug = ?`)
      .get(slug) as Skill | undefined;

    if (existing) {
      this.db()
        .prepare(
          `UPDATE skills SET name=?, description=?, body=?, tags=?, updated_at=datetime('now') WHERE id=?`,
        )
        .run(input.name, input.description, input.body, tags, existing.id);
    } else {
      this.db()
        .prepare(
          `INSERT INTO skills (slug, name, description, body, tags) VALUES (?, ?, ?, ?, ?)`,
        )
        .run(slug, input.name, input.description, input.body, tags);
    }

    this.writeToDisk(slug, {
      name: input.name,
      description: input.description,
      tags: input.tags,
      body: input.body,
    });

    return this.getBySlug(slug)!;
  }

  getBySlug(slug: string): Skill | undefined {
    return this.db()
      .prepare(`SELECT * FROM skills WHERE slug = ?`)
      .get(slug) as Skill | undefined;
  }

  list(limit = 100): Skill[] {
    return this.db()
      .prepare(`SELECT * FROM skills ORDER BY uses DESC, updated_at DESC LIMIT ?`)
      .all(limit) as Skill[];
  }

  search(query: string, limit = 10): Skill[] {
    const cleaned = sanitizeFtsQuery(query);
    if (!cleaned) return [];
    try {
      return this.db()
        .prepare(
          `SELECT s.* FROM skills s
           JOIN skills_fts f ON f.rowid = s.id
           WHERE skills_fts MATCH ?
           ORDER BY rank LIMIT ?`,
        )
        .all(cleaned, limit) as Skill[];
    } catch {
      const like = `%${query}%`;
      return this.db()
        .prepare(
          `SELECT * FROM skills
           WHERE name LIKE ? OR description LIKE ? OR body LIKE ? OR tags LIKE ?
           ORDER BY uses DESC LIMIT ?`,
        )
        .all(like, like, like, like, limit) as Skill[];
    }
  }

  recordUse(slug: string): void {
    this.db()
      .prepare(`UPDATE skills SET uses = uses + 1 WHERE slug = ?`)
      .run(slug);
  }

  /** Re-import any SKILL.md files found on disk into the database. */
  syncFromDisk(): number {
    const dir = this.skillsDir();
    if (!fs.existsSync(dir)) return 0;
    let count = 0;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const file = path.join(dir, entry.name, "SKILL.md");
      if (!fs.existsSync(file)) continue;
      const parsed = matter(fs.readFileSync(file, "utf8"));
      const fm = parsed.data as Partial<SkillFrontmatter>;
      if (!fm.name || !fm.description) continue;
      this.upsert({
        slug: entry.name,
        name: fm.name,
        description: fm.description,
        tags: fm.tags,
        body: parsed.content.trim(),
      });
      count++;
    }
    return count;
  }

  private writeToDisk(slug: string, fm: SkillFrontmatter & { body: string }): void {
    const dir = path.join(this.skillsDir(), slug);
    fs.mkdirSync(dir, { recursive: true });
    const front: Record<string, unknown> = {
      name: fm.name,
      description: fm.description,
    };
    if (fm.tags && fm.tags.length > 0) front.tags = fm.tags;
    const md = matter.stringify(fm.body.trim() + "\n", front);
    fs.writeFileSync(path.join(dir, "SKILL.md"), md);
  }
}

function slugify(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64) || "skill";
}

function sanitizeFtsQuery(q: string): string {
  const tokens = q
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((t) => t.length > 1);
  if (tokens.length === 0) return "";
  return tokens.map((t) => `${t}*`).join(" ");
}
