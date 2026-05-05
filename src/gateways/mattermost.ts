import WebSocket from "ws";
import { Agent } from "../core/agent.js";
import { chunkText } from "./chunk.js";

export interface MattermostOptions {
  agentName: string;
  /** Server base URL, e.g. https://chat.example.com */
  baseUrl: string;
  /** Personal access token or bot token with post permissions */
  token: string;
}

export interface MattermostHandle {
  stop(): Promise<void>;
}

interface Me {
  id: string;
}

interface MmPost {
  id: string;
  channel_id: string;
  user_id: string;
  message: string;
  root_id?: string;
}

/**
 * Mattermost: WebSocket stream for `posted` events, REST API to send replies.
 */
export async function startMattermost(opts: MattermostOptions): Promise<MattermostHandle> {
  const agent = new Agent(opts.agentName);
  const base = opts.baseUrl.replace(/\/$/, "");
  const sessions = new Map<string, string>();

  const meRes = await fetch(`${base}/api/v4/users/me`, {
    headers: { Authorization: `Bearer ${opts.token}` },
  });
  if (!meRes.ok) {
    throw new Error(`Mattermost /users/me failed: ${meRes.status} ${await meRes.text()}`);
  }
  const me = (await meRes.json()) as Me;

  const wsUrl = mmWebSocketUrl(base, opts.token);
  const ws = new WebSocket(wsUrl);

  return await new Promise((resolve, reject) => {
    const to = setTimeout(() => {
      try {
        ws.close();
      } catch {
        // ignore
      }
      reject(new Error("Mattermost WebSocket connection timeout (check MATTERMOST_URL / token)"));
    }, 20_000);

    ws.once("error", (e) => {
      clearTimeout(to);
      reject(e);
    });

    ws.once("open", () => {
      clearTimeout(to);
      console.log(
        `[mattermost] websocket connected for agent "${opts.agentName}" (${me.id})`,
      );

      ws.on("message", async (buf) => {
        let ev: MmWsEvent;
        try {
          ev = JSON.parse(String(buf)) as MmWsEvent;
        } catch {
          return;
        }
        if (ev.event !== "posted" || !ev.data?.post) return;
        let post: MmPost;
        try {
          post =
            typeof ev.data.post === "string"
              ? (JSON.parse(ev.data.post) as MmPost)
              : (ev.data.post as MmPost);
        } catch {
          return;
        }
        if (post.user_id === me.id) return;
        const text = (post.message ?? "").replace(/\r\n/g, "\n").trim();
        if (!text) return;

        const threadKey = post.channel_id + ":" + (post.root_id || post.id);
        let sid = sessions.get(threadKey);
        if (!sid) {
          sid = `mm-${threadKey}`;
          sessions.set(threadKey, sid);
        }

        try {
          const result = await agent.chat({
            sessionId: sid,
            source: "mattermost",
            userMessage: text,
            allowShell: false,
          });
          const reply = result.reply.trim() || "(no response)";
          const rootId = post.root_id ? post.root_id : post.id;
          for (const part of chunkText(reply, 16383)) {
            await mmPost(base, opts.token, {
              channel_id: post.channel_id,
              message: part,
              root_id: rootId,
            });
          }
        } catch (e) {
          await mmPost(base, opts.token, {
            channel_id: post.channel_id,
            message: `Error: ${(e as Error).message}`.slice(0, 16383),
            root_id: post.root_id ? post.root_id : post.id,
          }).catch(() => {});
        }
      });

      const handle: MattermostHandle = {
        async stop() {
          ws.close();
        },
      };
      resolve(handle);
    });
  });
}

interface MmWsEvent {
  event?: string;
  data?: { post?: string | MmPost };
}

function mmWebSocketUrl(baseHttp: string, token: string): string {
  const u = new URL(baseHttp);
  u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
  u.pathname = "/api/v4/websocket";
  u.search = "";
  u.hash = "";
  const out = new URL(u.toString());
  out.searchParams.set("token", token);
  out.searchParams.set("sequence_number", "1");
  return out.toString();
}

async function mmPost(
  base: string,
  token: string,
  body: { channel_id: string; message: string; root_id?: string },
): Promise<void> {
  const res = await fetch(`${base}/api/v4/posts`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    console.error(`[mattermost] post failed: ${res.status} ${await res.text()}`);
  }
}
