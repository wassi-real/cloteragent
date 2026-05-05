import cron from "node-cron";
import { randomUUID } from "node:crypto";
import { Agent } from "../core/agent.js";
import { openAgentDb } from "../db/client.js";

/**
 * Lightweight scheduler:
 *   - Periodically (every 30s) checks the tasks table for one-shot tasks
 *     whose run_at has passed.
 *   - Registers a cron job for each task with a cron expression at startup.
 *
 * Tasks are executed by the same Agent runtime that powers chat, so they have
 * full access to memory, skills, and tools.
 */

interface TaskRow {
  id: number;
  name: string;
  prompt: string;
  cron: string | null;
  run_at: string | null;
  enabled: number;
  last_run_at: string | null;
  last_status: string | null;
}

export function startScheduler(agentName: string): () => void {
  const agent = new Agent(agentName);
  const db = openAgentDb(agentName);
  const cronJobs = new Map<number, cron.ScheduledTask>();

  function loadCronTasks(): void {
    const rows = db
      .prepare(`SELECT * FROM tasks WHERE enabled = 1 AND cron IS NOT NULL`)
      .all() as TaskRow[];
    for (const r of rows) {
      if (cronJobs.has(r.id) || !r.cron) continue;
      if (!cron.validate(r.cron)) continue;
      const job = cron.schedule(r.cron, () => runTask(r));
      cronJobs.set(r.id, job);
    }
  }

  async function runTask(task: TaskRow): Promise<void> {
    const sessionId = `task-${task.id}-${randomUUID().slice(0, 8)}`;
    const start = Date.now();
    try {
      const result = await agent.chat({
        sessionId,
        source: "scheduler",
        userMessage: task.prompt,
        allowShell: false,
      });
      db.prepare(
        `UPDATE tasks SET last_run_at = datetime('now'), last_status = ?, last_output = ? WHERE id = ?`,
      ).run("ok", result.reply.slice(0, 4000), task.id);
      console.log(
        `[scheduler] task #${task.id} "${task.name}" ok in ${Date.now() - start}ms`,
      );
    } catch (e) {
      const err = (e as Error).message;
      db.prepare(
        `UPDATE tasks SET last_run_at = datetime('now'), last_status = ?, last_output = ? WHERE id = ?`,
      ).run("error", err, task.id);
      console.error(`[scheduler] task #${task.id} "${task.name}" failed: ${err}`);
    }
  }

  function tickOneShots(): void {
    const due = db
      .prepare(
        `SELECT * FROM tasks
         WHERE enabled = 1 AND cron IS NULL AND run_at IS NOT NULL
           AND run_at <= datetime('now')
           AND (last_run_at IS NULL OR last_run_at < run_at)`,
      )
      .all() as TaskRow[];
    for (const t of due) {
      runTask(t);
    }
  }

  loadCronTasks();
  // Re-scan periodically so newly-scheduled cron tasks are picked up.
  const refresh = setInterval(loadCronTasks, 60_000);
  const tick = setInterval(tickOneShots, 30_000);

  console.log(`[scheduler] running for agent "${agentName}"`);

  return function stop() {
    clearInterval(refresh);
    clearInterval(tick);
    for (const job of cronJobs.values()) job.stop();
    cronJobs.clear();
  };
}
