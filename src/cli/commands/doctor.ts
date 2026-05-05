import chalk from "chalk";
import type { Command } from "commander";
import { cloterHome, listAgents } from "../../core/paths.js";
import { loadLLMConfig } from "../../core/llm.js";
import {
  effectiveBraveKey,
  effectiveLlmProvider,
  effectiveMatrix,
  effectiveMattermost,
  effectiveSerperKey,
  effectiveSignal,
  effectiveTavilyKey,
  effectiveWhatsapp,
  effectiveZulip,
  isLlmConfigured,
  readSettings,
  settingsPath,
} from "../../core/settings.js";

export function registerDoctorCommand(program: Command): void {
  program
    .command("doctor")
    .description("Diagnose your CloterAgent setup")
    .action(() => {
      const lines: string[] = [];
      const ok = (msg: string) => lines.push(`  ${chalk.green("✓")} ${msg}`);
      const warn = (msg: string) => lines.push(`  ${chalk.yellow("!")} ${msg}`);
      const bad = (msg: string) => lines.push(`  ${chalk.red("✗")} ${msg}`);

      console.log(chalk.bold("CloterAgent doctor\n"));

      ok(`Node: ${process.version}`);
      ok(`Cloter home: ${cloterHome()}`);
      ok(`Global settings: ${settingsPath()} ${readSettings().llm?.apiKey ? chalk.dim("(has llm.apiKey)") : chalk.dim("(missing llm keys)")}`);

      const agents = listAgents();
      if (agents.length === 0) {
        warn(`No agents yet. Create one with: cloter create <name>`);
      } else {
        ok(`Agents: ${agents.length} (${agents.join(", ")})`);
      }

      if (!isLlmConfigured()) {
        bad("LLM not configured — run: cloter config setup");
      } else {
        ok("LLM configuration present (env or ~/.cloter/settings.json)");
      }

      const llm = loadLLMConfig();
      ok(`LLM base URL: ${llm.baseUrl}`);
      if (llm.apiKey) {
        ok("LLM API key: set");
      } else if (llm.baseUrl.includes("localhost") || llm.baseUrl.includes("127.0.0.1")) {
        ok("LLM API key: not required (local endpoint)");
      } else {
        bad("LLM API key missing — cloter config set llm.apiKey …");
      }
      ok(`Default model: ${llm.model}`);
      if (effectiveLlmProvider()) {
        ok(`Provider hint: ${effectiveLlmProvider()}`);
      }

      readSettings().gateways?.telegram?.token
        ? ok("Telegram: token in settings")
        : process.env.TELEGRAM_BOT_TOKEN
          ? ok("Telegram: TELEGRAM_BOT_TOKEN (env)")
          : warn("Telegram: not configured");

      readSettings().gateways?.discord?.token || process.env.DISCORD_BOT_TOKEN
        ? ok("Discord: configured")
        : warn("Discord: not configured");

      readSettings().gateways?.slack?.botToken && readSettings().gateways?.slack?.appToken
        ? ok("Slack: configured")
        : process.env.SLACK_BOT_TOKEN && process.env.SLACK_APP_TOKEN
          ? ok("Slack: env tokens")
          : warn("Slack: not configured");

      const wa = effectiveWhatsapp();
      wa.accessToken && wa.phoneNumberId && wa.verifyToken
        ? ok("WhatsApp: configured")
        : warn("WhatsApp: not configured");

      const sig = effectiveSignal();
      sig.restUrl && sig.account
        ? ok("Signal: configured")
        : warn("Signal: not configured");

      const mx = effectiveMatrix();
      mx.homeserverUrl && mx.accessToken && mx.userId
        ? ok("Matrix: configured")
        : warn("Matrix: not configured");

      readSettings().gateways?.line?.channelAccessToken
        ? ok("LINE: configured")
        : warn("LINE: not configured");

      const mm = effectiveMattermost();
      mm.url && mm.botToken ? ok("Mattermost: configured") : warn("Mattermost: not configured");

      effectiveZulip().outgoingWebhookEnabled
        ? ok("Zulip: outgoing webhook enabled for gateway bundle")
        : warn('Zulip bundle: set gateways.zulip.outgoingWebhookEnabled=true or use `connect zulip`');

      const search =
        effectiveTavilyKey() || effectiveBraveKey() || effectiveSerperKey();
      search
        ? ok("Web search provider configured")
        : warn(
            "No web search provider — web.search falls back to DuckDuckGo (optional: cloter config set webSearch.tavilyApiKey …)",
          );

      console.log(lines.join("\n"));
    });
}
