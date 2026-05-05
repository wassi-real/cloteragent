import { spawn } from "node:child_process";
import { z } from "zod";
import type { Tool } from "../core/tools.js";

const shellSchema = z.object({
  command: z.string().min(1),
  cwd: z.string().optional(),
  timeoutMs: z.number().int().positive().max(10 * 60 * 1000).default(60_000),
});

export const shellRun: Tool = {
  name: "shell.run",
  description:
    "Run a shell command. The current process shell is used (cmd.exe on Windows, /bin/sh elsewhere). Returns stdout, stderr, and exit code. Long-running or interactive commands are not supported. Disabled if --no-shell is set.",
  parameters: {
    type: "object",
    properties: {
      command: { type: "string", description: "Shell command to run." },
      cwd: { type: "string", description: "Optional working directory." },
      timeoutMs: {
        type: "integer",
        description: "Hard timeout in ms (default 60000, max 600000).",
      },
    },
    required: ["command"],
  },
  async run(args, ctx) {
    if (!ctx.allowShell) {
      return {
        ok: false,
        error: "shell.run is disabled. Re-run with --allow-shell to permit it.",
      };
    }
    const { command, cwd, timeoutMs } = shellSchema.parse(args);
    return await runShell(command, {
      cwd: cwd ?? ctx.cwd,
      timeoutMs,
    });
  },
};

interface RunResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  signal: string | null;
  durationMs: number;
}

function runShell(
  command: string,
  opts: { cwd: string; timeoutMs: number },
): Promise<RunResult> {
  return new Promise((resolve) => {
    const start = Date.now();
    const child = spawn(command, {
      cwd: opts.cwd,
      shell: true,
      windowsHide: true,
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill();
      } catch {
        // ignore
      }
    }, opts.timeoutMs);

    child.stdout.on("data", (b: Buffer) => stdout.push(b));
    child.stderr.on("data", (b: Buffer) => stderr.push(b));

    child.on("close", (code, signal) => {
      clearTimeout(timer);
      const out = Buffer.concat(stdout).toString("utf8");
      const err = Buffer.concat(stderr).toString("utf8");
      resolve({
        ok: !timedOut && code === 0,
        stdout: truncate(out),
        stderr: truncate(err) + (timedOut ? "\n[timed out]" : ""),
        exitCode: code,
        signal: signal as string | null,
        durationMs: Date.now() - start,
      });
    });

    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({
        ok: false,
        stdout: "",
        stderr: String(e),
        exitCode: null,
        signal: null,
        durationMs: Date.now() - start,
      });
    });
  });
}

function truncate(s: string, max = 16_000): string {
  if (s.length <= max) return s;
  return s.slice(0, max) + `\n...[truncated ${s.length - max} chars]`;
}
