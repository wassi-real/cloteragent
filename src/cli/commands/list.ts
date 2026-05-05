import chalk from "chalk";
import type { Command } from "commander";
import { listAgents, agentDir } from "../../core/paths.js";
import { readAgentConfig } from "../../core/config.js";

export function registerListCommand(program: Command): void {
  program
    .command("list")
    .alias("ls")
    .description("List all agents")
    .action(() => {
      const names = listAgents();
      if (names.length === 0) {
        console.log(chalk.dim("No agents yet. Create one with: cloter create <name>"));
        return;
      }
      for (const n of names) {
        try {
          const cfg = readAgentConfig(n);
          console.log(
            `${chalk.cyan(n.padEnd(20))} ${chalk.dim(cfg.model ?? "(env model)")}` +
              `  ${chalk.dim(agentDir(n))}`,
          );
        } catch {
          console.log(`${chalk.cyan(n.padEnd(20))} ${chalk.red("(invalid config)")}`);
        }
      }
    });
}
