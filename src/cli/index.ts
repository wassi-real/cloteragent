#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import "dotenv/config";
import { Command } from "commander";
import { registerCreateCommand } from "./commands/create.js";
import { registerListCommand } from "./commands/list.js";
import { registerChatCommand } from "./commands/chat.js";
import { registerGatewayCommand } from "./commands/gateway.js";
import { registerConnectCommand } from "./commands/connect.js";
import { registerDoctorCommand } from "./commands/doctor.js";
import { registerSkillCommand } from "./commands/skill.js";
import { registerMemoryCommand } from "./commands/memory.js";
import {
  registerConfigCommand,
  registerOnboardingCommand,
} from "./commands/config.js";

function readPkgVersion(): string {
  const root = dirname(fileURLToPath(import.meta.url));
  const pkgPath = join(root, "..", "..", "package.json");
  try {
    const raw = readFileSync(pkgPath, "utf8");
    return (JSON.parse(raw) as { version?: string }).version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

const pkgVersion = readPkgVersion();

const program = new Command();
program
  .name("cloter")
  .description(
    "CloterAgent: self-hosted AI agents with memory, tools, and chat gateways. Configure with: cloter config setup",
  )
  .version(pkgVersion);

registerCreateCommand(program);
registerListCommand(program);
registerChatCommand(program);
registerGatewayCommand(program);
registerConnectCommand(program);
registerSkillCommand(program);
registerMemoryCommand(program);
registerConfigCommand(program);
registerOnboardingCommand(program);
registerDoctorCommand(program);

program.parseAsync(process.argv).catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
