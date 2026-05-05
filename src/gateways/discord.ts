import {
  Client,
  Events,
  GatewayIntentBits,
  Partials,
  type Message,
} from "discord.js";
import { Agent } from "../core/agent.js";

export interface DiscordOptions {
  agentName: string;
  token: string;
}

export interface DiscordHandle {
  stop(): Promise<void>;
}

/**
 * Discord gateway: replies to DMs always, and to guild messages where the bot
 * is mentioned. Each channel maps to its own persistent session id.
 */
export async function startDiscord(opts: DiscordOptions): Promise<DiscordHandle> {
  const agent = new Agent(opts.agentName);
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.DirectMessages,
    ],
    partials: [Partials.Channel, Partials.Message],
  });

  client.once(Events.ClientReady, (c) => {
    console.log(`[discord] gateway running for agent "${opts.agentName}" as ${c.user.tag}`);
  });

  client.on(Events.MessageCreate, async (message: Message) => {
    if (message.author.bot) return;

    const isDM = message.guildId === null;
    const mentioned =
      client.user && message.mentions.users.has(client.user.id);

    if (!isDM && !mentioned) return;

    const sessionId = `discord-${message.channelId}`;
    let userText = message.content;
    if (client.user) {
      userText = userText
        .replace(`<@${client.user.id}>`, "")
        .replace(`<@!${client.user.id}>`, "")
        .trim();
    }
    if (!userText) return;

    try {
      const channel = message.channel;
      if ("sendTyping" in channel) {
        await channel.sendTyping().catch(() => {});
      }
      const result = await agent.chat({
        sessionId,
        source: "discord",
        userMessage: userText,
        allowShell: false,
      });
      const reply = result.reply.trim() || "(no response)";
      for (const chunk of chunk2k(reply)) {
        await message.reply(chunk);
      }
    } catch (e) {
      await message.reply(`Error: ${(e as Error).message}`);
    }
  });

  await client.login(opts.token);

  return {
    async stop() {
      await client.destroy();
    },
  };
}

function chunk2k(s: string): string[] {
  const max = 1900;
  if (s.length <= max) return [s];
  const chunks: string[] = [];
  for (let i = 0; i < s.length; i += max) {
    chunks.push(s.slice(i, i + max));
  }
  return chunks;
}
