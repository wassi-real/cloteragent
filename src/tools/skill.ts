import { z } from "zod";
import type { Tool } from "../core/tools.js";

const createSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  body: z.string().min(1),
  tags: z.array(z.string()).optional(),
  slug: z.string().optional(),
});

export const skillCreate: Tool = {
  name: "skill.create",
  description:
    "Save a reusable skill (a how-to playbook). Use this AFTER you successfully complete a non-trivial task whose steps are likely to be reused. The body should be markdown with clear numbered steps.",
  parameters: {
    type: "object",
    properties: {
      name: { type: "string", description: "Human-readable skill name." },
      description: {
        type: "string",
        description: "One-sentence description of when this skill applies.",
      },
      body: {
        type: "string",
        description: "Markdown body. Numbered steps work well.",
      },
      tags: { type: "array", items: { type: "string" } },
      slug: { type: "string", description: "Optional kebab-case slug." },
    },
    required: ["name", "description", "body"],
  },
  async run(args, ctx) {
    const input = createSchema.parse(args);
    const s = ctx.skills.upsert(input);
    return {
      slug: s.slug,
      name: s.name,
      description: s.description,
      tags: s.tags,
    };
  },
};

const searchSchema = z.object({
  query: z.string().min(1),
  limit: z.number().int().min(1).max(20).default(5),
});

export const skillSearch: Tool = {
  name: "skill.search",
  description:
    "Search saved skills. Call this when the user asks for help with anything you might have a playbook for. Returns the matching SKILL.md bodies.",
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
    const hits = ctx.skills.search(query, limit);
    for (const h of hits) ctx.skills.recordUse(h.slug);
    return {
      query,
      results: hits.map((s) => ({
        slug: s.slug,
        name: s.name,
        description: s.description,
        tags: s.tags,
        body: s.body,
      })),
    };
  },
};
