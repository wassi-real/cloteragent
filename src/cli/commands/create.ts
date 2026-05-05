import chalk from "chalk";
import type { Command } from "commander";
import { agentExists, ensureAgentDirs, agentDir } from "../../core/paths.js";
import {
  AgentConfigSchema,
  DEFAULT_SYSTEM_PROMPT,
  writeAgentConfig,
  type AgentConfig,
} from "../../core/config.js";
import { openAgentDb } from "../../db/client.js";
import { isLlmConfigured } from "../../core/settings.js";

export function registerCreateCommand(program: Command): void {
  program
    .command("create")
    .description("Create a new agent")
    .argument("<name>", "Agent name (used as directory and unique key)")
    .option("--model <model>", "Default LLM model (e.g. openai/gpt-4o-mini)")
    .option("--system <prompt>", "System prompt for the agent")
    .option("--force", "Overwrite if it already exists")
    .action(
      async (name: string, opts: { model?: string; system?: string; force?: boolean }) => {
        if (!/^[a-z0-9][a-z0-9-_]{0,63}$/i.test(name)) {
          console.error(
            chalk.red(
              `Invalid agent name "${name}". Use letters, digits, dashes, underscores (max 64 chars).`,
            ),
          );
          process.exit(1);
        }

        if (agentExists(name) && !opts.force) {
          console.error(
            chalk.yellow(`Agent "${name}" already exists at ${agentDir(name)}.`),
          );
          console.error(`Use --force to overwrite the config.`);
          process.exit(1);
        }

        ensureAgentDirs(name);
        const cfg: AgentConfig = AgentConfigSchema.parse({
          name,
          createdAt: new Date().toISOString(),
          systemPrompt: opts.system ?? DEFAULT_SYSTEM_PROMPT,
          model: opts.model,
          temperature: 0.7,
          maxTokens: 2048,
          toolsEnabled: [
            "file.read",
            "file.write",
            "file.list",
            "shell.run",
            "http.request",
            "web.search",
            "memory.save",
            "memory.search",
            "skill.create",
            "skill.search",
            "task.schedule",
          ],
        });
        writeAgentConfig(cfg);
        openAgentDb(name); // initialize SQLite + schema

        console.log(chalk.green(`Created agent "${name}".`));
        console.log(`  ${chalk.dim("dir:")}  ${agentDir(name)}`);
        console.log(`  ${chalk.dim("model:")} ${cfg.model ?? "(uses global llm.model / config)"}`);
        console.log("");
        if (!isLlmConfigured()) {
          console.log(
            chalk.yellow("Configure your LLM API key before chatting:"),
          );
          console.log(`  ${chalk.cyan("cloter config setup")}`);
          console.log("");
        }
        console.log(`Try: ${chalk.cyan(`cloter chat ${name}`)}`);
      },
    );
}
