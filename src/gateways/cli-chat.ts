import readline from "node:readline";
import { randomUUID } from "node:crypto";
import chalk from "chalk";
import { Agent, type AgentEvent } from "../core/agent.js";

export interface CliChatOptions {
  agentName: string;
  allowShell?: boolean;
  cwd?: string;
  /** If set, resume this session id; otherwise a new one is created. */
  sessionId?: string;
  /** Verbose: print tool calls and results. */
  verbose?: boolean;
}

export async function runCliChat(opts: CliChatOptions): Promise<void> {
  const agent = new Agent(opts.agentName);
  const sessionId = opts.sessionId ?? randomUUID();

  printBanner(agent.config.name, sessionId);

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: true,
    prompt: chalk.green("you > "),
  });

  rl.prompt();

  rl.on("line", async (raw) => {
    const line = raw.trim();
    if (!line) {
      rl.prompt();
      return;
    }
    if (line === "/exit" || line === "/quit") {
      rl.close();
      return;
    }
    if (line === "/help") {
      printHelp();
      rl.prompt();
      return;
    }
    if (line === "/new") {
      console.log(chalk.dim("Starting a new session."));
      const newId = randomUUID();
      printBanner(agent.config.name, newId);
      rl.prompt();
      return;
    }

    rl.pause();
    process.stdout.write(chalk.cyan("agent > "));
    try {
      let firstChunk = true;
      const result = await agent.chat({
        sessionId,
        source: "cli",
        userMessage: line,
        allowShell: opts.allowShell,
        cwd: opts.cwd,
        onEvent: (e: AgentEvent) => {
          if (!opts.verbose) return;
          if (e.type === "tool_call") {
            process.stdout.write(
              "\n" +
                chalk.dim(`  [tool] ${e.name} ${truncateJson(e.args)}\n`),
            );
            firstChunk = true;
          } else if (e.type === "tool_result") {
            process.stdout.write(
              chalk.dim(`  [done] ${e.name} (${e.durationMs}ms)\n`),
            );
          } else if (e.type === "tool_error") {
            process.stdout.write(chalk.red(`  [err]  ${e.name}: ${e.error}\n`));
          }
          if (firstChunk) {
            process.stdout.write(chalk.cyan("agent > "));
            firstChunk = false;
          }
        },
      });
      process.stdout.write(result.reply.trim() + "\n");
    } catch (e) {
      console.error("\n" + chalk.red((e as Error).message));
    } finally {
      rl.resume();
      rl.prompt();
    }
  });

  rl.on("close", () => {
    console.log(chalk.dim("\nbye."));
    process.exit(0);
  });
}

function printBanner(name: string, sessionId: string): void {
  console.log(
    `${chalk.bold.cyan("CloterAgent")} ${chalk.dim("·")} ${chalk.bold(name)}` +
      `  ${chalk.dim(`session=${sessionId.slice(0, 8)}`)}`,
  );
  console.log(chalk.dim("/help for commands. Ctrl+C or /exit to quit."));
  console.log("");
}

function printHelp(): void {
  console.log(`
${chalk.bold("Commands")}
  /help            Show this help
  /new             Start a fresh session
  /exit, /quit     Leave the chat
  Ctrl+C           Same as /exit
`);
}

function truncateJson(v: unknown, max = 120): string {
  let s = "";
  try {
    s = JSON.stringify(v);
  } catch {
    s = String(v);
  }
  return s.length > max ? s.slice(0, max) + "..." : s;
}
