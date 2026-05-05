import type { Command } from "commander";
import { agentExists } from "../../core/paths.js";
import { runCliChat } from "../../gateways/cli-chat.js";

export function registerChatCommand(program: Command): void {
  program
    .command("chat")
    .description("Chat with an agent in the terminal")
    .argument("<name>", "Agent name")
    .option("--allow-shell", "Permit the shell.run tool for this session")
    .option("--cwd <dir>", "Working directory used by file/shell tools")
    .option("--verbose", "Show tool calls and results")
    .option("--session <id>", "Resume an existing session id")
    .action(
      async (
        name: string,
        opts: {
          allowShell?: boolean;
          cwd?: string;
          verbose?: boolean;
          session?: string;
        },
      ) => {
        if (!agentExists(name)) {
          console.error(`Agent "${name}" not found. Create it: cloter create ${name}`);
          process.exit(1);
        }
        await runCliChat({
          agentName: name,
          allowShell: opts.allowShell,
          cwd: opts.cwd,
          verbose: opts.verbose,
          sessionId: opts.session,
        });
      },
    );
}
