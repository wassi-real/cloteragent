import chalk from "chalk";
import type { Command } from "commander";
import prompts from "prompts";
import {
  getByPath,
  isLlmConfigured,
  maskSecret,
  readSettings,
  setByPath,
  settingsPath,
} from "../../core/settings.js";

/** Parse CLI value for config set: booleans, integers, empty clears. */
export function parseConfigValue(raw: string): string | number | boolean | null {
  const t = raw.trim();
  if (t === "") return null;
  if (t === "true") return true;
  if (t === "false") return false;
  if (/^-?\d+$/.test(t)) return parseInt(t, 10);
  return raw;
}

export function registerConfigCommand(program: Command): void {
  const cfg = program
    .command("config")
    .description(
      "Configure CloterAgent (saved in ~/.cloter/settings.json). Env vars still override for CI.",
    );

  cfg
    .command("path")
    .description("Print the global settings file path")
    .action(() => {
      console.log(settingsPath());
    });

  cfg
    .command("list")
    .description("Show configured values (secrets masked)")
    .action(() => {
      listSettings();
    });

  cfg
    .command("get")
    .description("Read one value by dot path (e.g. llm.model)")
    .argument("<key>", "Dot path")
    .action((key: string) => {
      const v = getByPath(key);
      if (v === undefined) {
        console.log(chalk.dim("(not set)"));
        return;
      }
      if (typeof v === "object") {
        console.log(JSON.stringify(v, null, 2));
      } else {
        console.log(String(v));
      }
    });

  cfg
    .command("set")
    .description(
      'Set a value by dot path. Use "true"/"false", numbers, or strings. Empty string clears.',
    )
    .argument("<key>", "e.g. llm.apiKey or gateways.telegram.token")
    .argument("[value...]", "Value (omit to clear)")
    .action((key: string, valueParts: string[]) => {
      const raw = valueParts.join(" ").trim();
      const parsed = parseConfigValue(raw);
      setByPath(key, parsed as string | number | boolean | null);
      console.log(chalk.green(`Updated ${key}.`));
    });

  cfg
    .command("setup")
    .alias("wizard")
    .description("Interactive onboarding (LLM required; gateways optional)")
    .action(async () => {
      await runInteractiveSetup();
    });

  cfg.action(() => {
    console.log(chalk.bold("CloterAgent configuration\n"));
    console.log(`  Settings file: ${chalk.cyan(settingsPath())}`);
    console.log("");
    if (!isLlmConfigured()) {
      console.log(chalk.yellow("  LLM is not configured yet — start here:\n"));
      console.log(`    ${chalk.cyan("cloter config setup")}`);
      console.log("");
    } else {
      console.log(chalk.green("  LLM appears configured. List all keys:\n"));
      console.log(`    ${chalk.cyan("cloter config list")}`);
      console.log("");
    }
    console.log("  Other commands:");
    console.log(`    ${chalk.cyan("cloter config set llm.apiKey <key>")}`);
    console.log(`    ${chalk.cyan("cloter config set llm.baseUrl <url>")}`);
    console.log(`    ${chalk.cyan("cloter config set llm.model <model-id>")}`);
    console.log(`    ${chalk.cyan("cloter config get gateways.telegram.token")}`);
    console.log("");
    console.log(chalk.dim("  Run cloter config --help for subcommands."));
  });
}

export function registerOnboardingCommand(program: Command): void {
  program
    .command("onboarding")
    .description("Interactive setup (same as cloter config setup)")
    .action(async () => {
      await runInteractiveSetup();
    });
}

function listSettings(): void {
  const s = readSettings();
  console.log(chalk.bold(`CloterAgent settings`) + chalk.dim(` — ${settingsPath()}\n`));

  console.log(chalk.cyan("llm"));
  console.log(`  baseUrl     ${s.llm?.baseUrl ?? chalk.dim("(default OpenRouter)")}`);
  console.log(`  apiKey      ${maskSecret(s.llm?.apiKey)}`);
  console.log(`  model       ${s.llm?.model ?? chalk.dim("(default)")}`);
  console.log(`  provider    ${s.llm?.provider ?? chalk.dim("(optional)")}`);

  console.log(chalk.cyan("\nwebSearch"));
  console.log(`  tavilyApiKey  ${maskSecret(s.webSearch?.tavilyApiKey)}`);
  console.log(`  braveApiKey   ${maskSecret(s.webSearch?.braveApiKey)}`);
  console.log(`  serperApiKey  ${maskSecret(s.webSearch?.serperApiKey)}`);

  const g = s.gateways ?? {};
  console.log(chalk.cyan("\ngateways"));
  console.log(`  telegram.token        ${maskSecret(g.telegram?.token)}`);
  console.log(`  discord.token         ${maskSecret(g.discord?.token)}`);
  console.log(`  slack.botToken        ${maskSecret(g.slack?.botToken)}`);
  console.log(`  slack.appToken        ${maskSecret(g.slack?.appToken)}`);
  console.log(`  slack.respondToAll    ${g.slack?.respondToAll ?? false}`);
  console.log(`  whatsapp …            ${g.whatsapp?.phoneNumberId ? chalk.green("configured") : chalk.dim("(not set)")}`);
  console.log(`  signal …              ${g.signal?.account ? chalk.green("configured") : chalk.dim("(not set)")}`);
  console.log(`  matrix.userId         ${g.matrix?.userId ?? chalk.dim("(not set)")}`);
  console.log(`  line …                ${g.line?.channelAccessToken ? chalk.green("configured") : chalk.dim("(not set)")}`);
  console.log(`  mattermost.url        ${g.mattermost?.url ?? chalk.dim("(not set)")}`);
  console.log(
    `  zulip.outgoingWebhookEnabled  ${g.zulip?.outgoingWebhookEnabled ?? false}`,
  );
  console.log("");
}

async function runInteractiveSetup(): Promise<void> {
  const onCancel = () => {
    console.log(chalk.dim("\nCancelled."));
    process.exit(0);
  };

  console.log(chalk.bold("\nCloterAgent — connect your AI provider\n"));
  console.log(
    chalk.dim(
      "Values are saved to ~/.cloter/settings.json (600 permissions on Unix).\n",
    ),
  );
  console.log(
    chalk.dim(
      "Env vars still override this file — useful for CI.\n",
    ),
  );

  const p = await prompts(
    [
    {
      type: "text",
      name: "baseUrl",
      message: "LLM API base URL (OpenAI-compatible)",
      initial: readSettings().llm?.baseUrl ?? "https://openrouter.ai/api/v1",
    },
    {
      type: "password",
      name: "apiKey",
      message: "API key (required unless you use a local URL without auth)",
      initial: readSettings().llm?.apiKey ?? "",
    },
    {
      type: "text",
      name: "model",
      message: "Default model id",
      initial: readSettings().llm?.model ?? "openai/gpt-4o-mini",
    },
  ],
    { onCancel },
  );

  if (p.baseUrl) setByPath("llm.baseUrl", String(p.baseUrl).trim());
  if (p.apiKey !== undefined && String(p.apiKey).length > 0) {
    setByPath("llm.apiKey", String(p.apiKey).trim());
  }
  if (p.model) setByPath("llm.model", String(p.model).trim());

  const wantSearch = await prompts(
    {
      type: "confirm",
      name: "ok",
      message: "Configure optional web.search API keys (Tavily / Brave / Serper)?",
      initial: false,
    },
    { onCancel },
  );
  if (wantSearch.ok) {
    const w = await prompts(
      [
      {
        type: "text",
        name: "tavily",
        message: "Tavily API key (or leave empty)",
        initial: readSettings().webSearch?.tavilyApiKey ?? "",
      },
      {
        type: "text",
        name: "brave",
        message: "Brave Search API key (or leave empty)",
        initial: readSettings().webSearch?.braveApiKey ?? "",
      },
      {
        type: "text",
        name: "serper",
        message: "Serper API key (or leave empty)",
        initial: readSettings().webSearch?.serperApiKey ?? "",
      },
    ],
      { onCancel },
    );
    if (w.tavily) setByPath("webSearch.tavilyApiKey", String(w.tavily).trim());
    if (w.brave) setByPath("webSearch.braveApiKey", String(w.brave).trim());
    if (w.serper) setByPath("webSearch.serperApiKey", String(w.serper).trim());
  }

  printGatewayOnboarding();

  const configureGateways = await prompts(
    {
      type: "confirm",
      name: "ok",
      message: "Enter gateway bot tokens now (Telegram, Discord, …)?",
      initial: false,
    },
    { onCancel },
  );

  if (configureGateways.ok) {
    const tg = await prompts(
      {
        type: "text",
        name: "token",
        message: "Telegram bot token (or empty to skip)",
        initial: readSettings().gateways?.telegram?.token ?? "",
      },
      { onCancel },
    );
    if (tg.token) setByPath("gateways.telegram.token", String(tg.token).trim());

    const dc = await prompts(
      {
        type: "text",
        name: "token",
        message: "Discord bot token (or empty to skip)",
        initial: readSettings().gateways?.discord?.token ?? "",
      },
      { onCancel },
    );
    if (dc.token) setByPath("gateways.discord.token", String(dc.token).trim());

    const sl = await prompts(
      [
        {
          type: "text",
          name: "bot",
          message: "Slack bot token xoxb-… (or empty to skip)",
          initial: readSettings().gateways?.slack?.botToken ?? "",
        },
        {
          type: "text",
          name: "app",
          message: "Slack app-level token xapp-… (Socket Mode)",
          initial: readSettings().gateways?.slack?.appToken ?? "",
        },
      ],
      { onCancel },
    );
    if (sl.bot) setByPath("gateways.slack.botToken", String(sl.bot).trim());
    if (sl.app) setByPath("gateways.slack.appToken", String(sl.app).trim());
  }

  console.log(chalk.green("\nDone. Run `cloter doctor` and `cloter config list` to verify.\n"));
}

function printGatewayOnboarding(): void {
  console.log(chalk.bold("\nGateways — optional (configure now or later)\n"));
  const rows: [string, string][] = [
    ["Telegram", "gateways.telegram.token — BotFather token"],
    ["Discord", "gateways.discord.token — Application Bot Token"],
    ["Slack", "gateways.slack.botToken + gateways.slack.appToken (Socket Mode)"],
    [
      "WhatsApp",
      "gateways.whatsapp.cloudAccessToken, .phoneNumberId, .verifyToken — Meta Cloud API",
    ],
    ["Signal", "gateways.signal.restUrl + .account — signal-cli-rest-api"],
    ["Matrix", "gateways.matrix.homeserverUrl, .accessToken, .userId"],
    ["LINE", "gateways.line.channelSecret + .channelAccessToken"],
    ["Mattermost", "gateways.mattermost.url + .botToken"],
    [
      "Zulip bundle",
      "gateways.zulip.outgoingWebhookEnabled=true to include in cloter gateway start",
    ],
  ];
  for (const [name, hint] of rows) {
    console.log(`  ${chalk.cyan(name.padEnd(12))} ${chalk.dim(hint)}`);
  }
  console.log(
    chalk.dim(
      `\n  Use: ${chalk.cyan("cloter config set <dot.path> <value>")}\n`,
    ),
  );
}
