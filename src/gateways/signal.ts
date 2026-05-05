import WebSocket from "ws";
import { Agent } from "../core/agent.js";
import { chunkText } from "./chunk.js";

export interface SignalOptions {
  agentName: string;
  /**
   * Base URL of signal-cli-rest-api, e.g. http://127.0.0.1:8080
   * @see https://github.com/bbernhard/signal-cli-rest-api
   */
  restUrl: string;
  /** Registered account number, e.g. +491234567890 */
  account: string;
  /** Prefer "websocket" (json-rpc mode) or "poll" (native /v1/receive GET). */
  receiveMode?: "websocket" | "poll";
  /** Long-poll timeout seconds for HTTP mode */
  pollTimeoutSec?: number;
}

export interface SignalHandle {
  stop(): Promise<void>;
}

/**
 * Relays messages through bbernhard/signal-cli-rest-api (run via Docker).
 * JSON-RPC mode: WebSocket to /v1/receive/<account>.
 * Native mode: periodic GET /v1/receive/<account>?timeout=...
 */
export async function startSignal(opts: SignalOptions): Promise<SignalHandle> {
  const agent = new Agent(opts.agentName);
  const sessions = new Map<string, string>();
  const mode = opts.receiveMode ?? "websocket";

  let abort = false;
  const stoppers: Array<() => void | Promise<void>> = [];

  if (mode === "poll") {
    void (async () => {
      while (!abort) {
        await pollOnce();
      }
    })();
  } else {
    const wsUrl = toWs(`${opts.restUrl.replace(/\/$/, "")}/v1/receive/${encodeURIComponent(opts.account)}`);
    const ws = new WebSocket(wsUrl);
    stoppers.push(() => ws.close());

    ws.on("message", async (data) => {
      const chunks = String(data).split(/\n+/).filter(Boolean);
      for (const line of chunks) {
        try {
          const parsed = JSON.parse(line) as unknown;
          const ex = extractSignalInbound(parsed);
          if (!ex || !ex.text.trim()) continue;

          const peer = ex.from ?? "unknown";
          let sid = sessions.get(peer);
          if (!sid) {
            sid = `signal-${peer}`;
            sessions.set(peer, sid);
          }

          try {
            const result = await agent.chat({
              sessionId: sid,
              source: "signal",
              userMessage: ex.text,
              allowShell: false,
            });
            const reply = result.reply.trim() || "(no response)";
            for (const part of chunkText(reply, 5000)) {
              await signalSend(opts.restUrl, opts.account, peer, part);
            }
          } catch (e) {
            await signalSend(
              opts.restUrl,
              opts.account,
              peer,
              `Error: ${(e as Error).message}`.slice(0, 5000),
            );
          }
        } catch {
          // ignore bad lines
        }
      }
    });

    ws.on("error", (e) => {
      console.error(`[signal] websocket error: ${(e as Error).message}`);
    });
  }

  async function pollOnce(): Promise<void> {
    if (abort) return;
    const url = `${opts.restUrl.replace(/\/$/, "")}/v1/receive/${encodeURIComponent(opts.account)}?timeout=${opts.pollTimeoutSec ?? 25}`;
    try {
      const res = await fetch(url);
      if (!res.ok) return;
      const text = await res.text();
      const lines = text.split(/\n+/).filter(Boolean);
      for (const line of lines) {
        if (abort) return;
        try {
          const parsed = JSON.parse(line) as unknown;
          const ex = extractSignalInbound(parsed);
          if (!ex || !ex.text.trim()) continue;
          const peer = ex.from ?? "unknown";
          let sid = sessions.get(peer);
          if (!sid) {
            sid = `signal-${peer}`;
            sessions.set(peer, sid);
          }
          const result = await agent.chat({
            sessionId: sid,
            source: "signal",
            userMessage: ex.text,
            allowShell: false,
          });
          const reply = result.reply.trim() || "(no response)";
          for (const part of chunkText(reply, 5000)) {
            await signalSend(opts.restUrl, opts.account, peer, part);
          }
        } catch {
          // ignore
        }
      }
    } catch {
      // network blip
    }
  }

  console.log(
    `[signal] gateway (${mode}) for agent "${opts.agentName}" · account ${opts.account}`,
  );

  return {
    async stop() {
      abort = true;
      for (const s of stoppers) await s();
    },
  };
}

function toWs(httpUrl: string): string {
  if (httpUrl.startsWith("https://")) return "wss://" + httpUrl.slice("https://".length);
  if (httpUrl.startsWith("http://")) return "ws://" + httpUrl.slice("http://".length);
  return httpUrl;
}

interface Extracted {
  from?: string;
  text: string;
}

function extractSignalInbound(obj: unknown): Extracted | null {
  if (!obj || typeof obj !== "object") return null;
  const root = obj as Record<string, unknown>;

  // Direct shapes
  if (typeof root.message === "string") {
    return { text: root.message, from: stringOrUndefined(root.source) };
  }

  const env = root.envelope as Record<string, unknown> | undefined;
  if (env) {
    const source = stringOrUndefined(env.source);
    const dm = env.dataMessage as Record<string, unknown> | undefined;
    if (dm && typeof dm.message === "string") {
      return { text: dm.message, from: source ?? stringOrUndefined(dm.source) };
    }
  }

  const result = root.result as Record<string, unknown> | undefined;
  if (result?.envelope) {
    return extractSignalInbound({ envelope: result.envelope });
  }

  return null;
}

function stringOrUndefined(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

async function signalSend(
  restUrl: string,
  account: string,
  recipient: string,
  message: string,
): Promise<void> {
  const url = `${restUrl.replace(/\/$/, "")}/v2/send`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message,
      number: account,
      recipients: [recipient],
    }),
  });
  if (!res.ok) {
    console.error(`[signal] send failed: ${res.status} ${await res.text()}`);
  }
}
