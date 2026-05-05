import chalk from "chalk";
import type { Command } from "commander";
import { agentExists } from "../../core/paths.js";
import { MemoryStore, type MemoryType } from "../../core/memory.js";

export function registerMemoryCommand(program: Command): void {
  const cmd = program.command("memory").description("Inspect or edit agent memory");

  cmd
    .command("list")
    .description("List memories")
    .argument("<agent>", "Agent name")
    .option("--type <type>", "Filter by memory type")
    .option("--limit <n>", "Max rows", "50")
    .action((agent: string, opts: { type?: string; limit: string }) => {
      requireAgent(agent);
      const store = new MemoryStore(agent);
      const list = store.list({
        type: opts.type as MemoryType | undefined,
        limit: parseInt(opts.limit, 10),
      });
      if (list.length === 0) {
        console.log(chalk.dim("No memories yet."));
        return;
      }
      for (const m of list) {
        console.log(
          `${chalk.cyan(`#${m.id}`.padEnd(6))} ${chalk.dim(m.type.padEnd(16))} ${m.title}`,
        );
      }
    });

  cmd
    .command("search")
    .description("Search memories")
    .argument("<agent>", "Agent name")
    .argument("<query...>", "Search query")
    .option("--limit <n>", "Max rows", "10")
    .action((agent: string, query: string[], opts: { limit: string }) => {
      requireAgent(agent);
      const store = new MemoryStore(agent);
      const hits = store.search(query.join(" "), parseInt(opts.limit, 10));
      if (hits.length === 0) {
        console.log(chalk.dim("No matches."));
        return;
      }
      for (const m of hits) {
        console.log(
          `${chalk.cyan(`#${m.id}`)} ${chalk.dim(m.type)}  ${chalk.bold(m.title)}`,
        );
        console.log(`  ${m.content}`);
      }
    });

  cmd
    .command("delete")
    .description("Delete a memory by id")
    .argument("<agent>", "Agent name")
    .argument("<id>", "Memory id")
    .action((agent: string, id: string) => {
      requireAgent(agent);
      const store = new MemoryStore(agent);
      const ok = store.delete(parseInt(id, 10));
      console.log(ok ? "deleted." : "not found.");
    });
}

function requireAgent(name: string): void {
  if (!agentExists(name)) {
    console.error(`Agent "${name}" not found.`);
    process.exit(1);
  }
}
