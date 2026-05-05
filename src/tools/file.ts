import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { Tool, AgentContext } from "../core/tools.js";

const MAX_READ_BYTES = 256 * 1024;

function resolveSafe(ctx: AgentContext, p: string): string {
  return path.resolve(ctx.cwd, p);
}

const readSchema = z.object({
  path: z.string().min(1),
  start: z.number().int().nonnegative().optional(),
  end: z.number().int().positive().optional(),
});

export const fileRead: Tool = {
  name: "file.read",
  description:
    "Read a UTF-8 text file. Returns up to 256KB. Use start/end (1-indexed line numbers) to read a slice of large files.",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "Relative or absolute path." },
      start: { type: "integer", description: "Optional starting line (1-indexed)." },
      end: { type: "integer", description: "Optional ending line (inclusive)." },
    },
    required: ["path"],
  },
  async run(args, ctx) {
    const { path: p, start, end } = readSchema.parse(args);
    const abs = resolveSafe(ctx, p);
    const stat = await fs.stat(abs);
    if (stat.size > MAX_READ_BYTES && !start) {
      return {
        path: abs,
        truncated: true,
        message: `File is ${stat.size} bytes (limit ${MAX_READ_BYTES}). Pass start/end to read a slice.`,
      };
    }
    const text = await fs.readFile(abs, "utf8");
    if (start || end) {
      const lines = text.split("\n");
      const s = Math.max(1, start ?? 1);
      const e = Math.min(lines.length, end ?? lines.length);
      return {
        path: abs,
        start: s,
        end: e,
        totalLines: lines.length,
        content: lines.slice(s - 1, e).join("\n"),
      };
    }
    return { path: abs, content: text };
  },
};

const writeSchema = z.object({
  path: z.string().min(1),
  content: z.string(),
  mode: z.enum(["overwrite", "append"]).default("overwrite"),
});

export const fileWrite: Tool = {
  name: "file.write",
  description:
    "Write a UTF-8 text file. Creates parent directories. Mode 'append' appends to the file.",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string" },
      content: { type: "string" },
      mode: { type: "string", enum: ["overwrite", "append"], default: "overwrite" },
    },
    required: ["path", "content"],
  },
  async run(args, ctx) {
    const { path: p, content, mode } = writeSchema.parse(args);
    const abs = resolveSafe(ctx, p);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    if (mode === "append") {
      await fs.appendFile(abs, content, "utf8");
    } else {
      await fs.writeFile(abs, content, "utf8");
    }
    return { path: abs, bytes: Buffer.byteLength(content, "utf8"), mode };
  },
};

const listSchema = z.object({
  path: z.string().default("."),
  depth: z.number().int().min(1).max(4).default(1),
});

export const fileList: Tool = {
  name: "file.list",
  description: "List files and directories under a path (depth 1-4).",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", default: "." },
      depth: { type: "integer", default: 1, minimum: 1, maximum: 4 },
    },
  },
  async run(args, ctx) {
    const { path: p, depth } = listSchema.parse(args ?? {});
    const abs = resolveSafe(ctx, p);
    const entries: Array<{ path: string; type: "file" | "dir"; size?: number }> = [];
    async function walk(dir: string, level: number): Promise<void> {
      const list = await fs.readdir(dir, { withFileTypes: true });
      for (const e of list) {
        if (e.name.startsWith(".") || e.name === "node_modules") continue;
        const full = path.join(dir, e.name);
        const rel = path.relative(ctx.cwd, full);
        if (e.isDirectory()) {
          entries.push({ path: rel, type: "dir" });
          if (level < depth) await walk(full, level + 1);
        } else if (e.isFile()) {
          const st = await fs.stat(full);
          entries.push({ path: rel, type: "file", size: st.size });
        }
      }
    }
    await walk(abs, 1);
    return { root: abs, entries };
  },
};
