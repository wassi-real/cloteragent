import chalk from "chalk";
import type { Command } from "commander";
import { agentExists } from "../../core/paths.js";
import {
  GATEWAY_PLATFORMS,
  missingGatewayEnvHint,
  normalizePlatform,
  startGatewayPlatform,
} from "../../gateways/registry.js";
import { startScheduler } from "../scheduler.js";

export function registerConnectCommand(program: Command): void {
  program
    .command("connect")
    .description(
      `Connect an agent to a platform (${GATEWAY_PLATFORMS.join(", ")})`,
    )
    .argument("<platform>", GATEWAY_PLATFORMS.join(" | "))
    .argument("<name>", "Agent name")
    .option("--with-scheduler", "Also run the scheduled-tasks loop")
    .action(
      async (
        platform: string,
        name: string,
        opts: { withScheduler?: boolean },
      ) => {
        if (!agentExists(name)) {
          console.error(`Agent "${name}" not found.`);
          process.exit(1);
        }

        const p = normalizePlatform(platform);
        if (!p) {
          console.error(
            chalk.red(
              `Unknown platform "${platform}". Expected one of: ${GATEWAY_PLATFORMS.join(", ")}`,
            ),
          );
          process.exit(1);
        }

        const h = await startGatewayPlatform(p, name);
        if (!h) {
          console.error(chalk.red(missingGatewayEnvHint(p)));
          process.exit(1);
        }

        const stoppers: Array<() => Promise<void>> = [];
        stoppers.push(() => h.stop());

        if (opts.withScheduler) {
          const stop = startScheduler(name);
          stoppers.push(async () => stop());
        }

        installShutdown(stoppers);
        console.log(
          chalk.dim(
            `Gateway "${p}" running for agent "${name}". Press Ctrl+C to stop.`,
          ),
        );
      },
    );
}

function installShutdown(stoppers: Array<() => Promise<void>>): void {
  let stopping = false;
  const handler = async () => {
    if (stopping) return;
    stopping = true;
    console.log(chalk.dim("\nShutting down..."));
    for (const s of stoppers) {
      try {
        await s();
      } catch {
        // ignore
      }
    }
    process.exit(0);
  };
  process.on("SIGINT", handler);
  process.on("SIGTERM", handler);
}
