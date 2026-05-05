import * as http from "node:http";
import { Agent } from "../core/agent.js";
import { chunkText } from "./chunk.js";

export interface ZulipOptions {
  agentName: string;
  host?: string;
  port?: number;
}

export interface ZulipHandle {
  stop(): Promise<void>;
}

/**
 * Zulip outgoing webhook: Zulip POSTs JSON; we reply with `{ content: "..." }`.
 * Configure an outgoing webhook bot in Zulip to point at this URL.
 */
export async function startZulip(opts: ZulipOptions): Promise<ZulipHandle> {
  const agent = new Agent(opts.agentName);
  const sessions = new Map<string, string>();

  const host = opts.host ?? "0.0.0.0";
  const port = opts.port ?? 8775;

  const server = http.createServer(async (req, res) => {
    if (req.method !== "POST" || (req.url ?? "").split("?")[0] !== "/") {
      res.writeHead(404).end();
      return;
    }

    const raw = await readBody(req);
    let body: ZulipWebhookPayload;
    try {
      body = JSON.parse(raw) as ZulipWebhookPayload;
    } catch {
      res.writeHead(400).end();
      return;
    }

    const text = extractZulipMessage(body).trim();
    const sender =
      body.message?.sender_email ??
      body.message?.sender_short_name ??
      body.message?.sender_full_name ??
      "unknown";

    const sessionKey = sender;
    let sid = sessions.get(sessionKey);
    if (!sid) {
      sid = `zulip-${sessionKey}`;
      sessions.set(sessionKey, sid);
    }

    try {
      const result = await agent.chat({
        sessionId: sid,
        source: "zulip",
        userMessage: text || "(empty message)",
        allowShell: false,
      });
      const reply = result.reply.trim() || "(no response)";
      const combined = chunkText(reply, 9000).join("\n\n");
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ content: combined }));
    } catch (e) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          content: `CloterAgent error: ${(e as Error).message}`.slice(0, 9000),
        }),
      );
    }
  });

  await listen(server, host, port);
  console.log(`[zulip] outgoing webhook on http://${host}:${port}/`);

  return {
    async stop() {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    },
  };
}

interface ZulipWebhookPayload {
  message?: {
    content?: string;
    sender_email?: string;
    sender_short_name?: string;
    sender_full_name?: string;
  };
  data?: string;
}

function extractZulipMessage(body: ZulipWebhookPayload): string {
  if (typeof body.message?.content === "string") return body.message.content;
  if (typeof body.data === "string") return body.data;
  return "";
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
