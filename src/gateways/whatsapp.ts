import * as http from "node:http";
import * as crypto from "node:crypto";
import { Agent } from "../core/agent.js";
import { chunkText } from "./chunk.js";

export interface WhatsAppOptions {
  agentName: string;
  /** Long-lived Cloud API token from Meta */
  accessToken: string;
  /** WhatsApp Business phone number ID (Graph API) */
  phoneNumberId: string;
  /** verify_token you set in the Meta webhook dashboard */
  verifyToken: string;
  /** Optional: for X-Hub-Signature-256 verification */
  appSecret?: string;
  /** Must match the path configured in Meta (e.g. / or /webhook) */
  webhookPath?: string;
  /** Local bind address */
  host?: string;
  /** Default 8765 */
  port?: number;
}

export interface WhatsAppHandle {
  stop(): Promise<void>;
}

interface WaSession {
  id: string;
  from: string;
}

/**
 * Meta WhatsApp Cloud API: GET webhook verification, POST message events.
 * Expose the port publicly (ngrok, Caddy, etc.) and register that URL in
 * developers.facebook.com.
 */
export async function startWhatsApp(opts: WhatsAppOptions): Promise<WhatsAppHandle> {
  const agent = new Agent(opts.agentName);
  const sessions = new Map<string, WaSession>();

  const host = opts.host ?? "0.0.0.0";
  const port = opts.port ?? 8765;
  const hookPath = normalizePath(opts.webhookPath ?? "/");

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    if (!pathsMatch(url.pathname, hookPath)) {
      res.writeHead(404).end();
      return;
    }

    if (req.method === "GET") {
      const mode = url.searchParams.get("hub.mode");
      const token = url.searchParams.get("hub.verify_token");
      const challenge = url.searchParams.get("hub.challenge");
      if (mode === "subscribe" && token === opts.verifyToken && challenge) {
        res.writeHead(200, { "Content-Type": "text/plain" });
        res.end(challenge);
        return;
      }
      res.writeHead(403).end();
      return;
    }

    if (req.method !== "POST") {
      res.writeHead(404).end();
      return;
    }

    const raw = await readBody(req);
    if (opts.appSecret) {
      const sig = req.headers["x-hub-signature-256"] as string | undefined;
      if (!verifyMetaSignature(raw, sig, opts.appSecret)) {
        res.writeHead(401).end();
        return;
      }
    }

    try {
      const body = JSON.parse(raw) as WaWebhook;
      const msgs = extractInboundMessages(body);
      for (const m of msgs) {
        if (!m.from || !m.text || m.phoneNumberId !== opts.phoneNumberId) continue;
        const key = m.from;
        let s = sessions.get(key);
        if (!s) {
          s = { id: `wa-${m.from}`, from: m.from };
          sessions.set(key, s);
        }
        try {
          const result = await agent.chat({
            sessionId: s.id,
            source: "whatsapp",
            userMessage: m.text,
            allowShell: false,
          });
          const reply = result.reply.trim() || "(no response)";
          for (const part of chunkText(reply, 3500)) {
            await sendWaText(opts.accessToken, opts.phoneNumberId, m.from, part);
          }
        } catch (e) {
          await sendWaText(
            opts.accessToken,
            opts.phoneNumberId,
            m.from,
            `Error: ${(e as Error).message}`.slice(0, 3500),
          );
        }
      }
    } catch {
      // Ignore JSON errors; still 200 to avoid retries storm
    }

    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ success: true }));
  });

  await listen(server, host, port);
  console.log(
    `[whatsapp] webhook http://${host}:${port}${hookPath} (Meta Cloud API)`,
  );

  return {
    async stop() {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}

function listen(srv: http.Server, host: string, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    srv.once("error", reject);
    srv.listen(port, host, () => resolve());
  });
}

async function readBody(req: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const ch of req) {
    chunks.push(typeof ch === "string" ? Buffer.from(ch) : ch);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function verifyMetaSignature(body: string, sigHeader: string | undefined, secret: string): boolean {
  if (!sigHeader?.startsWith("sha256=")) return false;
  const expected =
    "sha256=" +
    crypto.createHmac("sha256", secret).update(body).digest("hex");
  try {
    return crypto.timingSafeEqual(Buffer.from(sigHeader), Buffer.from(expected));
  } catch {
    return false;
  }
}

interface WaWebhook {
  object?: string;
  entry?: Array<{
    changes?: Array<{
      value?: {
        metadata?: { phone_number_id?: string };
        messages?: Array<{
          from?: string;
          type?: string;
          text?: { body?: string };
        }>;
      };
    }>;
  }>;
}

function extractInboundMessages(
  body: WaWebhook,
): Array<{ from: string; text: string; phoneNumberId: string }> {
  const out: Array<{ from: string; text: string; phoneNumberId: string }> = [];
  if (body.object !== "whatsapp_business_account") return out;
  for (const e of body.entry ?? []) {
    for (const c of e.changes ?? []) {
      const v = c.value;
      const pid = v?.metadata?.phone_number_id ?? "";
      for (const m of v?.messages ?? []) {
        if (m.type !== "text" || !m.from) continue;
        const t = m.text?.body ?? "";
        if (!t) continue;
        out.push({ from: m.from, text: t, phoneNumberId: pid });
      }
    }
  }
  return out;
}

function normalizePath(p: string): string {
  if (!p.startsWith("/")) return "/" + p;
  return p.length > 1 && p.endsWith("/") ? p.slice(0, -1) : p;
}

function pathsMatch(a: string, b: string): boolean {
  return normalizePath(a) === normalizePath(b);
}

async function sendWaText(
  token: string,
  phoneNumberId: string,
  to: string,
  text: string,
): Promise<void> {
  const url = `https://graph.facebook.com/v21.0/${phoneNumberId}/messages`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to,
      type: "text",
      text: { body: text },
    }),
  });
  if (!res.ok) {
    const err = await res.text();
    console.error(`[whatsapp] send failed: ${res.status} ${err}`);
  }
}
