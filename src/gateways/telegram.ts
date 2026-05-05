import { Telegraf } from "telegraf";
import { Agent } from "../core/agent.js";

/**
 * Each Telegram chat (private/group/channel) maps to a stable session id, so
 * the agent's memory of that conversation persists across restarts.
 */

export interface TelegramOptions {
  agentName: string;
  token: string;
}

export interface TelegramHandle {
  stop(): Promise<void>;
}

export async function startTelegram(opts: TelegramOptions): Promise<TelegramHandle> {
  const agent = new Agent(opts.agentName);
  const bot = new Telegraf(opts.token);

  bot.start((ctx) =>
    ctx.reply(
      `Hi! I'm ${opts.agentName}. I have persistent memory and tools. Just talk to me.`,
    ),
  );
  bot.help((ctx) =>
    ctx.reply("Send a message and I'll respond. /reset to start a fresh session."),
  );

  bot.command("reset", async (ctx) => {
    sessionByChat.delete(String(ctx.chat.id));
    await ctx.reply("Session reset. New conversation starts now.");
  });

  const sessionByChat = new Map<string, string>();

  bot.on("text", async (ctx) => {
    const chatId = String(ctx.chat.id);
    let sessionId = sessionByChat.get(chatId);
    if (!sessionId) {
      sessionId = `tg-${chatId}`;
      sessionByChat.set(chatId, sessionId);
    }

    await ctx.sendChatAction("typing");

    try {
      const result = await agent.chat({
        sessionId,
        source: "telegram",
        userMessage: ctx.message.text,
        // Telegram users get safer defaults: no shell.
        allowShell: false,
      });
      const reply = result.reply.trim() || "(no response)";
      // Telegram message limit is 4096 chars.
      for (const chunk of chunk4k(reply)) {
        await ctx.reply(chunk);
      }
    } catch (e) {
      await ctx.reply(`Error: ${(e as Error).message}`);
    }
  });

  await bot.launch();
  console.log(`[telegram] gateway running for agent "${opts.agentName}"`);

  return {
    async stop() {
      bot.stop("SIGTERM");
    },
  };
}

function chunk4k(s: string): string[] {
  const max = 4000;
  if (s.length <= max) return [s];
  const chunks: string[] = [];
  for (let i = 0; i < s.length; i += max) {
    chunks.push(s.slice(i, i + max));
  }
  return chunks;
}
