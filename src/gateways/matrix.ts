import { createClient, ClientEvent, EventType, RoomEvent, type MatrixClient } from "matrix-js-sdk";
import { Agent } from "../core/agent.js";
import { chunkText } from "./chunk.js";

export interface MatrixOptions {
  agentName: string;
  /** e.g. https://matrix.org or your Synapse URL */
  homeserverUrl: string;
  /** Matrix access token (device login) */
  accessToken: string;
  /** Full MXID, e.g. @bot:matrix.org */
  userId: string;
}

export interface MatrixHandle {
  stop(): Promise<void>;
}

/**
 * Matrix gateway (unencrypted rooms recommended for MVP).
 * Create a bot user, log in once, and copy access token + user id.
 */
export async function startMatrix(opts: MatrixOptions): Promise<MatrixHandle> {
  const agent = new Agent(opts.agentName);
  const sessions = new Map<string, string>();

  const client: MatrixClient = createClient({
    baseUrl: opts.homeserverUrl,
    accessToken: opts.accessToken,
    userId: opts.userId,
  });

  client.on(RoomEvent.Timeline, (event, room, toStartOfTimeline) => {
    if (toStartOfTimeline || !room) return;
    if (event.getType() !== EventType.RoomMessage) return;
    if (event.getSender() === opts.userId) return;
    const c = event.getContent() as { msgtype?: string; body?: string };
    if (c?.msgtype !== "m.text" || typeof c.body !== "string") return;
    const text = c.body.trim();
    if (!text) return;

    const roomId = room.roomId;
    void (async () => {
      let sid = sessions.get(roomId);
      if (!sid) {
        sid = `matrix-${roomId}`;
        sessions.set(roomId, sid);
      }
      try {
        const result = await agent.chat({
          sessionId: sid,
          source: "matrix",
          userMessage: text,
          allowShell: false,
        });
        const reply = result.reply.trim() || "(no response)";
        for (const part of chunkText(reply, 16000)) {
          await client.sendTextMessage(roomId, part);
        }
      } catch (e) {
        await client
          .sendTextMessage(
            roomId,
            `CloterAgent error: ${(e as Error).message}`.slice(0, 16000),
          )
          .catch(() => {});
      }
    })();
  });

  await client.startClient({ initialSyncLimit: 20 });

  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("Matrix sync timeout")), 60_000);
    client.once(ClientEvent.Sync, (state) => {
      if (state !== "PREPARED") return;
      clearTimeout(t);
      resolve();
    });
  });

  console.log(
    `[matrix] gateway running for agent "${opts.agentName}" as ${opts.userId}`,
  );

  return {
    async stop() {
      client.stopClient();
    },
  };
}
