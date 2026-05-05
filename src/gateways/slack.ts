import bolt from "@slack/bolt";
import { Agent } from "../core/agent.js";
import { chunkText } from "./chunk.js";

const { App } = bolt;

export interface SlackOptions {
  agentName: string;
  /** Bot User OAuth Token (xoxb-...) */
  botToken: string;
  /** App-level token for Socket Mode (xapp-1-...) */
  appToken: string;
  /**
   * If false (default), only DMs and @mentions get replies (non-DM).
   * If true, every message in channels the bot is in triggers a reply (noisy).
   */
  respondToAllChannelMessages?: boolean;
}

export interface SlackHandle {
  stop(): Promise<void>;
}

/**
 * Slack via Bolt Socket Mode (no public URL required). Users attach the app to
 * their workspace and enable Socket Mode in api.slack.com.
 */
export async function startSlack(opts: SlackOptions): Promise<SlackHandle> {
  const agent = new Agent(opts.agentName);
  const sessionByKey = new Map<string, string>();

  const app = new App({
    token: opts.botToken,
    socketMode: true,
    appToken: opts.appToken,
  });

  const auth = await app.client.auth.test({ token: opts.botToken });
  const botUserId = auth.user_id as string;
  const respondAll = Boolean(opts.respondToAllChannelMessages);

  app.message(async ({ message, say, client }) => {
    const m = message as {
      subtype?: string;
      bot_id?: string;
      text?: string;
      channel?: string;
      channel_type?: string;
      thread_ts?: string;
      ts?: string;
    };

    if (m.subtype || m.bot_id) return;
    if (!m.text || !m.channel) return;

    const isDM =
      m.channel_type === "im" ||
      m.channel_type === "mpim" ||
      m.channel.startsWith("D");
    const mentioned =
      m.text.includes(`<@${botUserId}>`) || m.text.includes(`<@${botUserId}|`);

    if (!isDM && !mentioned && !respondAll) return;

    let userText = m.text;
    if (!isDM) {
      userText = userText
        .replace(new RegExp(`<@${botUserId}\\|[^>]+>`, "g"), "")
        .replace(new RegExp(`<@${botUserId}>`, "g"), "")
        .trim();
    }
    if (!userText) return;

    const thread = m.thread_ts ?? m.ts ?? "";
    const key = `${m.channel}:${thread || "main"}`;
    let sessionId = sessionByKey.get(key);
    if (!sessionId) {
      sessionId = `slack-${m.channel}-${thread || "main"}`;
      sessionByKey.set(key, sessionId);
    }

    try {
      const result = await agent.chat({
        sessionId,
        source: "slack",
        userMessage: userText,
        allowShell: false,
      });
      const reply = result.reply.trim() || "(no response)";
      const threadTs = m.thread_ts ?? m.ts;
      for (const part of chunkText(reply, 3500)) {
        await say({ text: part, thread_ts: threadTs });
      }
    } catch (e) {
      await say({
        text: `Error: ${(e as Error).message}`,
        thread_ts: m.thread_ts ?? m.ts,
      });
    }
  });

  await app.start();
  console.log(
    `[slack] socket mode gateway running for agent "${opts.agentName}" (bot @${auth.user})`,
  );

  return {
    async stop() {
      await app.stop();
    },
  };
}
