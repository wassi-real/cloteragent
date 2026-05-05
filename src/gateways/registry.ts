import chalk from "chalk";
import {
  effectiveDiscordToken,
  effectiveLine,
  effectiveMatrix,
  effectiveMattermost,
  effectiveSignal,
  effectiveSlackAppToken,
  effectiveSlackBotToken,
  effectiveSlackRespondToAll,
  effectiveTelegramToken,
  effectiveWhatsapp,
  effectiveZulip,
} from "../core/settings.js";
import { startTelegram, type TelegramHandle } from "./telegram.js";
import { startDiscord, type DiscordHandle } from "./discord.js";
import { startSlack, type SlackHandle } from "./slack.js";
import { startWhatsApp, type WhatsAppHandle } from "./whatsapp.js";
import { startSignal, type SignalHandle } from "./signal.js";
import { startMatrix, type MatrixHandle } from "./matrix.js";
import { startLine, type LineHandle } from "./line.js";
import { startMattermost, type MattermostHandle } from "./mattermost.js";
import { startZulip, type ZulipHandle } from "./zulip.js";

export type GatewayHandle =
  | TelegramHandle
  | DiscordHandle
  | SlackHandle
  | WhatsAppHandle
  | SignalHandle
  | MatrixHandle
  | LineHandle
  | MattermostHandle
  | ZulipHandle;

export type GatewayPlatform =
  | "telegram"
  | "discord"
  | "slack"
  | "whatsapp"
  | "signal"
  | "matrix"
  | "line"
  | "mattermost"
  | "zulip";

/** Human-readable list for CLI help. */
export const GATEWAY_PLATFORMS: GatewayPlatform[] = [
  "telegram",
  "discord",
  "slack",
  "whatsapp",
  "signal",
  "matrix",
  "line",
  "mattermost",
  "zulip",
];

export function normalizePlatform(p: string): GatewayPlatform | null {
  const x = p.toLowerCase().trim();
  if (GATEWAY_PLATFORMS.includes(x as GatewayPlatform)) return x as GatewayPlatform;
  return null;
}

/**
 * Start a single gateway if settings or env is configured; otherwise log skip.
 */
export async function startGatewayPlatform(
  platform: GatewayPlatform,
  agentName: string,
  opts?: { verbose?: boolean; bundle?: boolean },
): Promise<GatewayHandle | null> {
  const v = opts?.verbose ?? false;
  const bundle = opts?.bundle ?? false;
  switch (platform) {
    case "telegram": {
      const token = effectiveTelegramToken();
      if (!token) {
        if (v) {
          console.log(
            chalk.dim("[telegram] skipped (configure via cloter config set gateways.telegram.token)"),
          );
        }
        return null;
      }
      return startTelegram({ agentName, token });
    }
    case "discord": {
      const token = effectiveDiscordToken();
      if (!token) {
        if (v) {
          console.log(chalk.dim("[discord] skipped (configure gateways.discord.token)"));
        }
        return null;
      }
      return startDiscord({ agentName, token });
    }
    case "slack": {
      const bot = effectiveSlackBotToken();
      const app = effectiveSlackAppToken();
      if (!bot || !app) {
        if (v) {
          console.log(
            chalk.dim("[slack] skipped (set gateways.slack.botToken + gateways.slack.appToken)"),
          );
        }
        return null;
      }
      return startSlack({
        agentName,
        botToken: bot,
        appToken: app,
        respondToAllChannelMessages: effectiveSlackRespondToAll(),
      });
    }
    case "whatsapp": {
      const w = effectiveWhatsapp();
      if (!w.accessToken || !w.phoneNumberId || !w.verifyToken) {
        if (v) {
          console.log(
            chalk.dim(
              "[whatsapp] skipped (set gateways.whatsapp.cloudAccessToken, phoneNumberId, verifyToken)",
            ),
          );
        }
        return null;
      }
      return startWhatsApp({
        agentName,
        accessToken: w.accessToken,
        phoneNumberId: w.phoneNumberId,
        verifyToken: w.verifyToken,
        appSecret: w.appSecret,
        webhookPath: w.webhookPath,
        host: w.webhookHost,
        port: w.webhookPort,
      });
    }
    case "signal": {
      const sig = effectiveSignal();
      if (!sig.restUrl || !sig.account) {
        if (v) {
          console.log(
            chalk.dim("[signal] skipped (set gateways.signal.restUrl + gateways.signal.account)"),
          );
        }
        return null;
      }
      return startSignal({
        agentName,
        restUrl: sig.restUrl,
        account: sig.account,
        receiveMode: sig.receiveMode,
        pollTimeoutSec: sig.pollTimeoutSec,
      });
    }
    case "matrix": {
      const m = effectiveMatrix();
      if (!m.homeserverUrl || !m.accessToken || !m.userId) {
        if (v) {
          console.log(
            chalk.dim("[matrix] skipped (set gateways.matrix.homeserverUrl, accessToken, userId)"),
          );
        }
        return null;
      }
      return startMatrix({
        agentName,
        homeserverUrl: m.homeserverUrl,
        accessToken: m.accessToken,
        userId: m.userId,
      });
    }
    case "line": {
      const l = effectiveLine();
      if (!l.channelSecret || !l.channelAccessToken) {
        if (v) {
          console.log(
            chalk.dim("[line] skipped (set gateways.line.channelSecret + channelAccessToken)"),
          );
        }
        return null;
      }
      return startLine({
        agentName,
        channelSecret: l.channelSecret,
        channelAccessToken: l.channelAccessToken,
        host: l.webhookHost,
        port: l.webhookPort,
      });
    }
    case "mattermost": {
      const mm = effectiveMattermost();
      if (!mm.url || !mm.botToken) {
        if (v) {
          console.log(chalk.dim("[mattermost] skipped (set gateways.mattermost.url + botToken)"));
        }
        return null;
      }
      return startMattermost({ agentName, baseUrl: mm.url, token: mm.botToken });
    }
    case "zulip": {
      const z = effectiveZulip();
      if (bundle && !z.outgoingWebhookEnabled) {
        if (v) {
          console.log(
            chalk.dim(
              "[zulip] skipped (set gateways.zulip.outgoingWebhookEnabled=true for gateway start)",
            ),
          );
        }
        return null;
      }
      return startZulip({
        agentName,
        host: z.webhookHost,
        port: z.webhookPort,
      });
    }
    default:
      return null;
  }
}

/** Error message when required settings for a platform are missing (for `connect`). */
export function missingGatewayEnvHint(platform: GatewayPlatform): string {
  switch (platform) {
    case "telegram":
      return "Run: cloter config set gateways.telegram.token <token>";
    case "discord":
      return "Run: cloter config set gateways.discord.token <token>";
    case "slack":
      return "Run: cloter config set gateways.slack.botToken … and gateways.slack.appToken …";
    case "whatsapp":
      return "Set gateways.whatsapp (cloudAccessToken, phoneNumberId, verifyToken) — cloter config setup";
    case "signal":
      return "Set gateways.signal.restUrl and gateways.signal.account — cloter config setup";
    case "matrix":
      return "Set gateways.matrix (homeserverUrl, accessToken, userId) — cloter config setup";
    case "line":
      return "Set gateways.line (channelSecret, channelAccessToken) — cloter config setup";
    case "mattermost":
      return "Set gateways.mattermost (url, botToken) — cloter config setup";
    case "zulip":
      return "Zulip needs no API tokens; enable gateways.zulip.outgoingWebhookEnabled for gateway bundle.";
    default:
      return "Unknown platform";
  }
}
