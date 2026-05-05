import { z } from "zod";
import type { Tool } from "../core/tools.js";

const requestSchema = z.object({
  url: z.string().url(),
  method: z
    .enum(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"])
    .default("GET"),
  headers: z.record(z.string()).optional(),
  body: z.union([z.string(), z.record(z.unknown())]).optional(),
  timeoutMs: z.number().int().positive().max(60_000).default(20_000),
});

const MAX_RESPONSE_BYTES = 256 * 1024;

export const httpRequest: Tool = {
  name: "http.request",
  description:
    "Make an HTTP(S) request. Returns status, headers, and (truncated) body. Body can be a JSON object (will be sent as application/json) or a raw string.",
  parameters: {
    type: "object",
    properties: {
      url: { type: "string" },
      method: {
        type: "string",
        enum: ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"],
        default: "GET",
      },
      headers: { type: "object", additionalProperties: { type: "string" } },
      body: {
        description: "JSON object or raw string body.",
      },
      timeoutMs: { type: "integer", default: 20000 },
    },
    required: ["url"],
  },
  async run(args) {
    const parsed = requestSchema.parse(args);
    const headers = { ...(parsed.headers ?? {}) };
    let body: string | undefined;
    if (parsed.body !== undefined) {
      if (typeof parsed.body === "string") {
        body = parsed.body;
      } else {
        body = JSON.stringify(parsed.body);
        if (!Object.keys(headers).some((h) => h.toLowerCase() === "content-type")) {
          headers["Content-Type"] = "application/json";
        }
      }
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), parsed.timeoutMs);
    try {
      const res = await fetch(parsed.url, {
        method: parsed.method,
        headers,
        body,
        signal: ctrl.signal,
      });
      const reader = res.body;
      let text = "";
      let truncated = false;
      if (reader) {
        const buf = await readWithCap(reader, MAX_RESPONSE_BYTES);
        text = buf.text;
        truncated = buf.truncated;
      }
      return {
        ok: res.ok,
        status: res.status,
        statusText: res.statusText,
        headers: Object.fromEntries(res.headers.entries()),
        body: text,
        truncated,
      };
    } catch (e) {
      return { ok: false, error: String(e) };
    } finally {
      clearTimeout(timer);
    }
  },
};

async function readWithCap(
  body: ReadableStream<Uint8Array>,
  cap: number,
): Promise<{ text: string; truncated: boolean }> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (!value) continue;
    if (total + value.byteLength > cap) {
      const remaining = cap - total;
      if (remaining > 0) {
        const slice = value.slice(0, remaining);
        chunks.push(slice);
        total += slice.byteLength;
      }
      truncated = true;
      try {
        await reader.cancel();
      } catch {
        // ignore
      }
      break;
    }
    chunks.push(value);
    total += value.byteLength;
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return { text: new TextDecoder().decode(merged), truncated };
}
