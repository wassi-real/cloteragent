import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { cloterHome, ensureDir } from "./paths.js";

/**
 * Global user settings (~/.cloter/settings.json).
 * Replaces hand-edited .env for normal users. Priority: process.env →
 * settings file → defaults (env wins for CI and overrides).
 */

const SETTINGS_VERSION = 1;

const SettingsSchema = z.object({
  version: z.number().default(SETTINGS_VERSION),
  llm: z
    .object({
      baseUrl: z.string().optional(),
      apiKey: z.string().optional(),
      model: z.string().optional(),
      provider: z.string().optional(),
    })
    .optional(),
  webSearch: z
    .object({
      tavilyApiKey: z.string().optional(),
      braveApiKey: z.string().optional(),
      serperApiKey: z.string().optional(),
    })
    .optional(),
  gateways: z
    .object({
      telegram: z.object({ token: z.string().optional() }).optional(),
      discord: z.object({ token: z.string().optional() }).optional(),
      slack: z
        .object({
          botToken: z.string().optional(),
          appToken: z.string().optional(),
          respondToAll: z.boolean().optional(),
        })
        .optional(),
      whatsapp: z
        .object({
          cloudAccessToken: z.string().optional(),
          phoneNumberId: z.string().optional(),
          verifyToken: z.string().optional(),
          appSecret: z.string().optional(),
          webhookPath: z.string().optional(),
          webhookHost: z.string().optional(),
          webhookPort: z.number().int().optional(),
        })
        .optional(),
      signal: z
        .object({
          restUrl: z.string().optional(),
          account: z.string().optional(),
          receiveMode: z.enum(["websocket", "poll"]).optional(),
          pollTimeoutSec: z.number().int().optional(),
        })
        .optional(),
      matrix: z
        .object({
          homeserverUrl: z.string().optional(),
          accessToken: z.string().optional(),
          userId: z.string().optional(),
        })
        .optional(),
      line: z
        .object({
          channelSecret: z.string().optional(),
          channelAccessToken: z.string().optional(),
          webhookHost: z.string().optional(),
          webhookPort: z.number().int().optional(),
        })
        .optional(),
      mattermost: z
        .object({
          url: z.string().optional(),
          botToken: z.string().optional(),
        })
        .optional(),
      zulip: z
        .object({
          outgoingWebhookEnabled: z.boolean().optional(),
          webhookHost: z.string().optional(),
          webhookPort: z.number().int().optional(),
        })
        .optional(),
    })
    .optional(),
});

export type CloterSettings = z.infer<typeof SettingsSchema>;

let cache: CloterSettings | null = null;

export function settingsPath(): string {
  return path.join(cloterHome(), "settings.json");
}

export function invalidateSettingsCache(): void {
  cache = null;
}

export function readSettings(): CloterSettings {
  if (cache) return cache;
  const p = settingsPath();
  if (!fs.existsSync(p)) {
    cache = SettingsSchema.parse({});
    return cache;
  }
  try {
    const raw = fs.readFileSync(p, "utf8");
    const data = JSON.parse(raw);
    cache = SettingsSchema.parse(data);
  } catch {
    cache = SettingsSchema.parse({});
  }
  return cache;
}

function writeSettingsFile(s: CloterSettings): void {
  ensureDir(cloterHome());
  const p = settingsPath();
  const body = JSON.stringify(s, null, 2);
  fs.writeFileSync(p, body, "utf8");
  try {
    fs.chmodSync(p, 0o600);
  } catch {
    // Windows or permission quirks — ignore
  }
  invalidateSettingsCache();
}

export function writeSettings(s: CloterSettings): void {
  writeSettingsFile(SettingsSchema.parse(s));
}

export function patchSettings(partial: Partial<CloterSettings>): void {
  const cur = readSettings();
  const merged = deepMerge(cur, partial as CloterSettings);
  writeSettings(SettingsSchema.parse(merged));
}

function deepMerge(a: CloterSettings, b: Partial<CloterSettings>): CloterSettings {
  return {
    ...a,
    ...b,
    llm: { ...a.llm, ...b.llm },
    webSearch: { ...a.webSearch, ...b.webSearch },
    gateways: {
      ...a.gateways,
      ...b.gateways,
      telegram: { ...a.gateways?.telegram, ...b.gateways?.telegram },
      discord: { ...a.gateways?.discord, ...b.gateways?.discord },
      slack: { ...a.gateways?.slack, ...b.gateways?.slack },
      whatsapp: { ...a.gateways?.whatsapp, ...b.gateways?.whatsapp },
      signal: { ...a.gateways?.signal, ...b.gateways?.signal },
      matrix: { ...a.gateways?.matrix, ...b.gateways?.matrix },
      line: { ...a.gateways?.line, ...b.gateways?.line },
      mattermost: { ...a.gateways?.mattermost, ...b.gateways?.mattermost },
      zulip: { ...a.gateways?.zulip, ...b.gateways?.zulip },
    },
  };
}

function pick(envVal: string | undefined, fileVal: string | undefined): string | undefined {
  const e = envVal?.trim();
  if (e) return e;
  const f = fileVal?.trim();
  if (f) return f;
  return undefined;
}

function pickNum(envVal: string | undefined, fileVal: number | undefined): number | undefined {
  if (envVal !== undefined && envVal.trim() !== "") {
    const n = parseInt(envVal, 10);
    if (!Number.isNaN(n)) return n;
  }
  return fileVal;
}

function pickBool(envVal: string | undefined, fileVal: boolean | undefined): boolean | undefined {
  if (envVal === "true") return true;
  if (envVal === "false") return false;
  return fileVal;
}

/* ─── Resolved values for runtime (env overrides file) ───────────────── */

export function effectiveLlmBaseUrl(): string {
  const s = readSettings();
  return pick(process.env.CLOTER_LLM_BASE_URL, s.llm?.baseUrl) ?? "https://openrouter.ai/api/v1";
}

export function effectiveLlmApiKey(): string {
  const s = readSettings();
  return pick(process.env.CLOTER_LLM_API_KEY, s.llm?.apiKey) ?? "";
}

export function effectiveLlmModel(): string {
  const s = readSettings();
  return pick(process.env.CLOTER_MODEL, s.llm?.model) ?? "openai/gpt-4o-mini";
}

export function effectiveLlmProvider(): string | undefined {
  const s = readSettings();
  return pick(process.env.CLOTER_LLM_PROVIDER, s.llm?.provider);
}

export function effectiveTavilyKey(): string | undefined {
  const s = readSettings();
  return pick(process.env.TAVILY_API_KEY, s.webSearch?.tavilyApiKey);
}

export function effectiveBraveKey(): string | undefined {
  const s = readSettings();
  return pick(process.env.BRAVE_API_KEY, s.webSearch?.braveApiKey);
}

export function effectiveSerperKey(): string | undefined {
  const s = readSettings();
  return pick(process.env.SERPER_API_KEY, s.webSearch?.serperApiKey);
}

export function effectiveTelegramToken(): string | undefined {
  const s = readSettings();
  return pick(process.env.TELEGRAM_BOT_TOKEN, s.gateways?.telegram?.token);
}

export function effectiveDiscordToken(): string | undefined {
  const s = readSettings();
  return pick(process.env.DISCORD_BOT_TOKEN, s.gateways?.discord?.token);
}

export function effectiveSlackBotToken(): string | undefined {
  const s = readSettings();
  return pick(process.env.SLACK_BOT_TOKEN, s.gateways?.slack?.botToken);
}

export function effectiveSlackAppToken(): string | undefined {
  const s = readSettings();
  return pick(process.env.SLACK_APP_TOKEN, s.gateways?.slack?.appToken);
}

export function effectiveSlackRespondToAll(): boolean {
  const s = readSettings();
  return (
    pickBool(process.env.SLACK_RESPOND_TO_ALL, s.gateways?.slack?.respondToAll) ??
    false
  );
}

export function effectiveWhatsapp(): {
  accessToken?: string;
  phoneNumberId?: string;
  verifyToken?: string;
  appSecret?: string;
  webhookPath?: string;
  webhookHost?: string;
  webhookPort?: number;
} {
  const s = readSettings();
  const g = s.gateways?.whatsapp;
  return {
    accessToken: pick(process.env.WHATSAPP_CLOUD_ACCESS_TOKEN, g?.cloudAccessToken),
    phoneNumberId: pick(process.env.WHATSAPP_PHONE_NUMBER_ID, g?.phoneNumberId),
    verifyToken: pick(process.env.WHATSAPP_VERIFY_TOKEN, g?.verifyToken),
    appSecret: pick(process.env.WHATSAPP_APP_SECRET, g?.appSecret),
    webhookPath: pick(process.env.WHATSAPP_WEBHOOK_PATH, g?.webhookPath),
    webhookHost: pick(process.env.WHATSAPP_WEBHOOK_HOST, g?.webhookHost),
    webhookPort: pickNum(process.env.WHATSAPP_WEBHOOK_PORT, g?.webhookPort),
  };
}

export function effectiveSignal(): {
  restUrl?: string;
  account?: string;
  receiveMode: "websocket" | "poll";
  pollTimeoutSec?: number;
} {
  const s = readSettings();
  const g = s.gateways?.signal;
  const mode =
    process.env.SIGNAL_RECEIVE_MODE === "poll" || g?.receiveMode === "poll"
      ? "poll"
      : "websocket";
  return {
    restUrl: pick(process.env.SIGNAL_REST_URL, g?.restUrl),
    account: pick(process.env.SIGNAL_ACCOUNT, g?.account),
    receiveMode: mode,
    pollTimeoutSec:
      pickNum(process.env.SIGNAL_POLL_TIMEOUT_SEC, g?.pollTimeoutSec) ?? 25,
  };
}

export function effectiveMatrix(): {
  homeserverUrl?: string;
  accessToken?: string;
  userId?: string;
} {
  const s = readSettings();
  const g = s.gateways?.matrix;
  return {
    homeserverUrl: pick(process.env.MATRIX_HOMESERVER_URL, g?.homeserverUrl),
    accessToken: pick(process.env.MATRIX_ACCESS_TOKEN, g?.accessToken),
    userId: pick(process.env.MATRIX_USER_ID, g?.userId),
  };
}

export function effectiveLine(): {
  channelSecret?: string;
  channelAccessToken?: string;
  webhookHost?: string;
  webhookPort?: number;
} {
  const s = readSettings();
  const g = s.gateways?.line;
  return {
    channelSecret: pick(process.env.LINE_CHANNEL_SECRET, g?.channelSecret),
    channelAccessToken: pick(
      process.env.LINE_CHANNEL_ACCESS_TOKEN,
      g?.channelAccessToken,
    ),
    webhookHost: pick(process.env.LINE_WEBHOOK_HOST, g?.webhookHost),
    webhookPort: pickNum(process.env.LINE_WEBHOOK_PORT, g?.webhookPort),
  };
}

export function effectiveMattermost(): { url?: string; botToken?: string } {
  const s = readSettings();
  const g = s.gateways?.mattermost;
  return {
    url: pick(process.env.MATTERMOST_URL, g?.url),
    botToken: pick(process.env.MATTERMOST_BOT_TOKEN, g?.botToken),
  };
}

export function effectiveZulip(): {
  outgoingWebhookEnabled: boolean;
  webhookHost?: string;
  webhookPort?: number;
} {
  const s = readSettings();
  const g = s.gateways?.zulip;
  const fromEnv = process.env.ZULIP_OUTGOING_WEBHOOK_ENABLE === "true";
  const fromFile = g?.outgoingWebhookEnabled === true;
  return {
    outgoingWebhookEnabled: fromEnv || fromFile,
    webhookHost: pick(process.env.ZULIP_WEBHOOK_HOST, g?.webhookHost),
    webhookPort: pickNum(process.env.ZULIP_WEBHOOK_PORT, g?.webhookPort),
  };
}

export function isLlmConfigured(): boolean {
  const base = effectiveLlmBaseUrl();
  const key = effectiveLlmApiKey();
  if (base.includes("localhost") || base.includes("127.0.0.1")) return true;
  return Boolean(key);
}

/** Dot-path set, e.g. "llm.apiKey", "gateways.telegram.token" */
export function setByPath(pathStr: string, value: string | number | boolean | null): void {
  const parts = pathStr.split(".").filter(Boolean);
  if (parts.length === 0) throw new Error("Empty path");
  const cur = readSettings() as Record<string, unknown>;
  const next = structuredClone(cur) as Record<string, unknown>;
  let target: Record<string, unknown> = next;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i]!;
    const sub = target[k];
    if (sub === undefined || typeof sub !== "object" || sub === null) {
      target[k] = {};
    }
    target = target[k] as Record<string, unknown>;
  }
  const last = parts[parts.length - 1]!;
  if (value === null || value === "") {
    delete target[last];
  } else {
    target[last] = value;
  }
  writeSettings(SettingsSchema.parse(cleanEmpty(next)));
}

/** Dot-path get */
export function getByPath(pathStr: string): unknown {
  const parts = pathStr.split(".").filter(Boolean);
  let obj: unknown = readSettings() as unknown;
  for (const p of parts) {
    if (obj === null || typeof obj !== "object") return undefined;
    obj = (obj as Record<string, unknown>)[p];
  }
  return obj;
}

function cleanEmpty(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (v !== null && typeof v === "object" && !Array.isArray(v)) {
      const inner = cleanEmpty(v as Record<string, unknown>);
      if (Object.keys(inner).length > 0) out[k] = inner;
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function maskSecret(s: string | undefined, visible = 4): string {
  if (!s) return "(not set)";
  if (s.length <= visible * 2) return "****";
  return `${s.slice(0, visible)}…${s.slice(-visible)} (${s.length} chars)`;
}
