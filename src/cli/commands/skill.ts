import chalk from "chalk";
import type { Command } from "commander";
import { agentExists } from "../../core/paths.js";
import { SkillStore } from "../../core/skills.js";

export function registerSkillCommand(program: Command): void {
  const cmd = program.command("skill").description("Manage an agent's skills");

  cmd
    .command("list")
    .description("List skills for an agent")
    .argument("<agent>", "Agent name")
    .action((agent: string) => {
      requireAgent(agent);
      const store = new SkillStore(agent);
      const list = store.list();
      if (list.length === 0) {
        console.log(chalk.dim("No skills yet."));
        return;
      }
      for (const s of list) {
        console.log(
          `${chalk.cyan(s.slug.padEnd(30))} ${chalk.dim(`uses=${s.uses}`)}  ${s.name}`,
        );
      }
    });

  cmd
    .command("show")
    .description("Show a skill's full SKILL.md")
    .argument("<agent>", "Agent name")
    .argument("<slug>", "Skill slug")
    .action((agent: string, slug: string) => {
      requireAgent(agent);
      const store = new SkillStore(agent);
      const s = store.getBySlug(slug);
      if (!s) {
        console.error(`Skill "${slug}" not found.`);
        process.exit(1);
      }
      console.log(chalk.bold(`# ${s.name}`));
      console.log(chalk.dim(s.description));
      if (s.tags) console.log(chalk.dim(`tags: ${s.tags}`));
      console.log("");
      console.log(s.body);
    });

  cmd
    .command("sync")
    .description("Re-import SKILL.md files from disk into the database")
    .argument("<agent>", "Agent name")
    .action((agent: string) => {
      requireAgent(agent);
      const store = new SkillStore(agent);
      const n = store.syncFromDisk();
      console.log(`Synced ${n} skill(s) from disk.`);
    });
}

function requireAgent(name: string): void {
  if (!agentExists(name)) {
    console.error(`Agent "${name}" not found.`);
    process.exit(1);
  }
}
