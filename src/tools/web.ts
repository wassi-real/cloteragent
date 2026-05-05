import { z } from "zod";
import {
  effectiveBraveKey,
  effectiveSerperKey,
  effectiveTavilyKey,
} from "../core/settings.js";
import type { Tool } from "../core/tools.js";

const searchSchema = z.object({
  query: z.string().min(1),
  limit: z.number().int().min(1).max(10).default(5),
});

interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export const webSearch: Tool = {
  name: "web.search",
  description:
    "Search the web. Uses Tavily, Brave, or Serper when configured (cloter config / env). Falls back to DuckDuckGo without keys.",
  parameters: {
    type: "object",
    properties: {
      query: { type: "string" },
      limit: { type: "integer", default: 5, minimum: 1, maximum: 10 },
    },
    required: ["query"],
  },
  async run(args) {
    const { query, limit } = searchSchema.parse(args);

    const tavily = effectiveTavilyKey();
    const brave = effectiveBraveKey();
    const serper = effectiveSerperKey();
    if (tavily) {
      return await tavilySearch(query, limit, tavily);
    }
    if (brave) {
      return await braveSearch(query, limit, brave);
    }
    if (serper) {
      return await serperSearch(query, limit, serper);
    }
    return await duckduckgo(query, limit);
  },
};

async function tavilySearch(query: string, limit: number, apiKey: string) {
  const res = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      max_results: limit,
    }),
  });
  if (!res.ok) return { ok: false, error: `tavily ${res.status}` };
  const data = (await res.json()) as {
    results?: Array<{ title: string; url: string; content?: string }>;
  };
  const results: SearchResult[] = (data.results ?? []).map((r) => ({
    title: r.title,
    url: r.url,
    snippet: r.content ?? "",
  }));
  return { provider: "tavily", query, results };
}

async function braveSearch(query: string, limit: number, apiKey: string) {
  const url = new URL("https://api.search.brave.com/res/v1/web/search");
  url.searchParams.set("q", query);
  url.searchParams.set("count", String(limit));
  const res = await fetch(url, {
    headers: {
      Accept: "application/json",
      "X-Subscription-Token": apiKey,
    },
  });
  if (!res.ok) return { ok: false, error: `brave ${res.status}` };
  const data = (await res.json()) as {
    web?: { results?: Array<{ title: string; url: string; description?: string }> };
  };
  const results: SearchResult[] = (data.web?.results ?? []).map((r) => ({
    title: r.title,
    url: r.url,
    snippet: r.description ?? "",
  }));
  return { provider: "brave", query, results };
}

async function serperSearch(query: string, limit: number, apiKey: string) {
  const res = await fetch("https://google.serper.dev/search", {
    method: "POST",
    headers: {
      "X-API-KEY": apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ q: query, num: limit }),
  });
  if (!res.ok) return { ok: false, error: `serper ${res.status}` };
  const data = (await res.json()) as {
    organic?: Array<{ title: string; link: string; snippet?: string }>;
  };
  const results: SearchResult[] = (data.organic ?? []).slice(0, limit).map((r) => ({
    title: r.title,
    url: r.link,
    snippet: r.snippet ?? "",
  }));
  return { provider: "serper", query, results };
}

async function duckduckgo(query: string, limit: number) {
  // DuckDuckGo Instant Answer API is rate-limited and not a true SERP, but it
  // works without keys. Good enough as a baseline fallback.
  const url = new URL("https://api.duckduckgo.com/");
  url.searchParams.set("q", query);
  url.searchParams.set("format", "json");
  url.searchParams.set("no_redirect", "1");
  url.searchParams.set("no_html", "1");
  const res = await fetch(url);
  if (!res.ok) return { ok: false, error: `ddg ${res.status}` };
  const data = (await res.json()) as {
    AbstractText?: string;
    AbstractURL?: string;
    Heading?: string;
    RelatedTopics?: Array<{ Text?: string; FirstURL?: string }>;
  };
  const results: SearchResult[] = [];
  if (data.AbstractText && data.AbstractURL) {
    results.push({
      title: data.Heading ?? query,
      url: data.AbstractURL,
      snippet: data.AbstractText,
    });
  }
  for (const t of data.RelatedTopics ?? []) {
    if (results.length >= limit) break;
    if (t.Text && t.FirstURL) {
      results.push({ title: t.Text.split(" - ")[0], url: t.FirstURL, snippet: t.Text });
    }
  }
  return {
    provider: "duckduckgo",
    query,
    results: results.slice(0, limit),
    note: "Configure web search keys with: cloter config set webSearch.tavilyApiKey … (or env vars).",
  };
}
