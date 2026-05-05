import chalk from "chalk";
import type { Command } from "commander";
import { agentExists } from "../../core/paths.js";
import {
  GATEWAY_PLATFORMS,
  startGatewayPlatform,
} from "../../gateways/registry.js";
import { startScheduler } from "../scheduler.js";

/**
 * `cloter gateway start <agent>` runs every gateway whose env is configured,
 * plus the scheduler. Zulip is only included when ZULIP_OUTGOING_WEBHOOK_ENABLE=true
 * (local HTTP webhook; optional in the bundle).
 */
export function registerGatewayCommand(program: Command): void {
  const cmd = program
    .command("gateway")
    .description(
      `Run gateways (${GATEWAY_PLATFORMS.join(", ")}) + scheduler when configured`,
    );

  cmd
    .command("start")
    .description("Start every gateway that has credentials in the environment")
    .argument("<name>", "Agent name")
    .option("--no-telegram", "Skip Telegram")
    .option("--no-discord", "Skip Discord")
    .option("--no-slack", "Skip Slack")
    .option("--no-whatsapp", "Skip WhatsApp")
    .option("--no-signal", "Skip Signal")
    .option("--no-matrix", "Skip Matrix")
    .option("--no-line", "Skip LINE")
    .option("--no-mattermost", "Skip Mattermost")
    .option("--no-zulip", "Skip Zulip (also respects ZULIP_OUTGOING_WEBHOOK_ENABLE)")
    .option("--no-scheduler", "Skip the scheduled-tasks loop")
    .action(
      async (
        name: string,
        opts: {
          telegram: boolean;
          discord: boolean;
          slack: boolean;
          whatsapp: boolean;
          signal: boolean;
          matrix: boolean;
          line: boolean;
          mattermost: boolean;
          zulip: boolean;
          scheduler: boolean;
        },
      ) => {
        if (!agentExists(name)) {
          console.error(`Agent "${name}" not found.`);
          process.exit(1);
        }

        const stoppers: Array<() => Promise<void>> = [];
        let started = 0;

        const tryStart = async (
          key:
            | "telegram"
            | "discord"
            | "slack"
            | "whatsapp"
            | "signal"
            | "matrix"
            | "line"
            | "mattermost"
            | "zulip",
          enabled: boolean,
        ): Promise<void> => {
          if (!enabled) return;
          try {
            const h = await startGatewayPlatform(key, name, {
              verbose: true,
              bundle: true,
            });
            if (h) {
              stoppers.push(() => h.stop());
              started++;
            }
          } catch (e) {
            console.error(chalk.red(`[${key}] failed: ${(e as Error).message}`));
          }
        };

        await tryStart("telegram", opts.telegram);
        await tryStart("discord", opts.discord);
        await tryStart("slack", opts.slack);
        await tryStart("whatsapp", opts.whatsapp);
        await tryStart("signal", opts.signal);
        await tryStart("matrix", opts.matrix);
        await tryStart("line", opts.line);
        await tryStart("mattermost", opts.mattermost);
        await tryStart("zulip", opts.zulip);

        if (opts.scheduler) {
          const stop = startScheduler(name);
          stoppers.push(async () => stop());
          started++;
        }

        if (started === 0) {
          console.error(
            chalk.red(
              "Nothing started. Set gateway tokens in .env, enable Zulip with ZULIP_OUTGOING_WEBHOOK_ENABLE=true, or pass --no-* flags to see skips above.",
            ),
          );
          process.exit(1);
        }

        console.log(chalk.green(`Gateway bundle live for agent "${name}".`));
        console.log(chalk.dim("Press Ctrl+C to stop."));

        installShutdown(stoppers);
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
