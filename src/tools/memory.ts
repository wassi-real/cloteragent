import { z } from "zod";
import type { Tool } from "../core/tools.js";

const memoryTypes = [
  "user_profile",
  "project_info",
  "preference",
  "task_result",
  "important_fact",
  "other",
] as const;

const saveSchema = z.object({
  type: z.enum(memoryTypes).default("other"),
  title: z.string().min(1),
  content: z.string().min(1),
  tags: z.array(z.string()).optional(),
  importance: z.number().int().min(1).max(5).default(2),
});

export const memorySave: Tool = {
  name: "memory.save",
  description:
    "Save a long-term memory. Use this when you learn a stable fact about the user, project, or solution worth remembering across sessions. Pick the most specific type.",
  parameters: {
    type: "object",
    properties: {
      type: {
        type: "string",
        enum: [...memoryTypes],
        default: "other",
      },
      title: { type: "string", description: "Short headline (<= 80 chars)." },
      content: { type: "string", description: "The memory in full." },
      tags: { type: "array", items: { type: "string" } },
      importance: { type: "integer", minimum: 1, maximum: 5, default: 2 },
    },
    required: ["title", "content"],
  },
  async run(args, ctx) {
    const input = saveSchema.parse(args);
    const m = ctx.memory.save({
      type: input.type,
      title: input.title,
      content: input.content,
      tags: input.tags,
      importance: input.importance,
      source: ctx.sessionId,
    });
    return { id: m.id, type: m.type, title: m.title };
  },
};

const searchSchema = z.object({
  query: z.string().min(1),
  limit: z.number().int().min(1).max(20).default(5),
});

export const memorySearch: Tool = {
  name: "memory.search",
  description:
    "Full-text search across saved memories. Returns the most relevant entries. Call this BEFORE answering when the user might be referencing past context.",
  parameters: {
    type: "object",
    properties: {
      query: { type: "string" },
      limit: { type: "integer", default: 5, minimum: 1, maximum: 20 },
    },
    required: ["query"],
  },
  async run(args, ctx) {
    const { query, limit } = searchSchema.parse(args);
    const hits = ctx.memory.search(query, limit);
    return {
      query,
      results: hits.map((m) => ({
        id: m.id,
        type: m.type,
        title: m.title,
        content: m.content,
        tags: m.tags,
        importance: m.importance,
      })),
    };
  },
};
