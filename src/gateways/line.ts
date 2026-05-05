import * as http from "node:http";
import * as crypto from "node:crypto";
import { Agent } from "../core/agent.js";
import { chunkText } from "./chunk.js";
import { Client, type WebhookRequestBody, type TextMessage } from "@line/bot-sdk";

export interface LineOptions {
  agentName: string;
  channelAccessToken: string;
  channelSecret: string;
  host?: string;
  port?: number;
}

export interface LineHandle {
  stop(): Promise<void>;
}

/**
 * LINE Messaging API webhook. Requires HTTPS and a public URL in production
 * (use ngrok, Cloudflare Tunnel, etc.).
 */
export async function startLine(opts: LineOptions): Promise<LineHandle> {
  const agent = new Agent(opts.agentName);
  const sessions = new Map<string, string>();
  const client = new Client({ channelAccessToken: opts.channelAccessToken });

  const host = opts.host ?? "0.0.0.0";
  const port = opts.port ?? 8770;

  const server = http.createServer(async (req, res) => {
    if (req.method !== "POST" || (req.url ?? "").split("?")[0] !== "/") {
      res.writeHead(404).end();
      return;
    }

    const raw = await readBody(req);
    const sig = req.headers["x-line-signature"] as string | undefined;
    if (!validateLine(raw, sig, opts.channelSecret)) {
      res.writeHead(401).end();
      return;
    }

    let body: WebhookRequestBody;
    try {
      body = JSON.parse(raw) as WebhookRequestBody;
    } catch {
      res.writeHead(400).end();
      return;
    }

    res.writeHead(200).end();

    for (const ev of body.events ?? []) {
      if (ev.type !== "message") continue;
      if (ev.message.type !== "text") continue;
      const tm = ev.message as TextMessage;
      const text = tm.text?.trim();
      if (!text) continue;

      const peer =
        ("userId" in ev.source && ev.source.userId) ||
        ("groupId" in ev.source && ev.source.groupId) ||
        ("roomId" in ev.source && ev.source.roomId) ||
        "unknown";

      let sid = sessions.get(peer);
      if (!sid) {
        sid = `line-${peer}`;
        sessions.set(peer, sid);
      }

      try {
        const result = await agent.chat({
          sessionId: sid,
          source: "line",
          userMessage: text,
          allowShell: false,
        });
        const reply = result.reply.trim() || "(no response)";
        const parts = chunkText(reply, 4900);
        // replyToken is single-use; first segment uses reply, rest use push.
        if ("replyToken" in ev && ev.replyToken) {
          await client.replyMessage(ev.replyToken, {
            type: "text",
            text: parts[0] ?? "",
          });
          for (let i = 1; i < parts.length; i++) {
            await pushToSource(client, ev, parts[i] ?? "");
          }
        } else {
          for (const part of parts) {
            await pushToSource(client, ev, part);
          }
        }
      } catch (e) {
        const msg = `Error: ${(e as Error).message}`.slice(0, 4900);
        if ("replyToken" in ev && ev.replyToken) {
          await client.replyMessage(ev.replyToken, { type: "text", text: msg }).catch(() => {});
        } else {
          await pushToSource(client, ev, msg);
        }
      }
    }
  });

  await listen(server, host, port);
  console.log(`[line] webhook listening on http://${host}:${port}/`);

  return {
    async stop() {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    },
  };
}

async function pushToSource(
  client: Client,
  ev: WebhookRequestBody["events"][number],
  text: string,
): Promise<void> {
  if (ev.source.type === "user") {
    await client.pushMessage(ev.source.userId, { type: "text", text });
    return;
  }
  if (ev.source.type === "group") {
    await client.pushMessage(ev.source.groupId, { type: "text", text });
    return;
  }
  if (ev.source.type === "room") {
    await client.pushMessage(ev.source.roomId, { type: "text", text });
  }
}

function listen(s: http.Server, host: string, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    s.once("error", reject);
    s.listen(port, host, () => resolve());
  });
}

async function readBody(req: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const ch of req) {
    chunks.push(typeof ch === "string" ? Buffer.from(ch) : ch);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function validateLine(body: string, sig: string | undefined, secret: string): boolean {
  if (!sig) return false;
  const hash = crypto.createHmac("SHA256", secret).update(body).digest("base64");
  return hash === sig;
}
