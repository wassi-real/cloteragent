import cron from "node-cron";
import { z } from "zod";
import type { Tool } from "../core/tools.js";

const scheduleSchema = z.object({
  name: z.string().min(1),
  prompt: z.string().min(1),
  cron: z.string().optional(),
  runAt: z.string().optional(),
}).refine(
  (v) => Boolean(v.cron || v.runAt),
  { message: "Provide either 'cron' or 'runAt'." },
);

export const taskSchedule: Tool = {
  name: "task.schedule",
  description:
    "Schedule a task that the agent will execute later. Provide either a cron expression (e.g. '0 9 * * *' for 9am daily) or an ISO 8601 datetime in 'runAt'. The 'prompt' is the user-style instruction the agent should run when triggered.",
  parameters: {
    type: "object",
    properties: {
      name: { type: "string", description: "Short label for this task." },
      prompt: { type: "string", description: "What the agent should do when triggered." },
      cron: {
        type: "string",
        description: "Cron expression (5 fields). Mutually exclusive with runAt.",
      },
      runAt: {
        type: "string",
        description: "ISO 8601 datetime, e.g. '2026-12-31T09:00:00Z'.",
      },
    },
    required: ["name", "prompt"],
  },
  async run(args, ctx) {
    const input = scheduleSchema.parse(args);
    if (input.cron && !cron.validate(input.cron)) {
      return { ok: false, error: `Invalid cron expression: ${input.cron}` };
    }
    if (input.runAt) {
      const d = new Date(input.runAt);
      if (Number.isNaN(d.getTime())) {
        return { ok: false, error: `Invalid runAt: ${input.runAt}` };
      }
    }
    const r = ctx.db
      .prepare(
        `INSERT INTO tasks (name, prompt, cron, run_at, enabled) VALUES (?, ?, ?, ?, 1)`,
      )
      .run(input.name, input.prompt, input.cron ?? null, input.runAt ?? null);
    return {
      ok: true,
      id: Number(r.lastInsertRowid),
      name: input.name,
      cron: input.cron ?? null,
      runAt: input.runAt ?? null,
    };
  },
};
