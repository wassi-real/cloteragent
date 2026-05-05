#!/usr/bin/env node
/**
 * Copy non-TS assets from src/ to dist/ after tsc compile.
 * Currently: src/db/schema.sql -> dist/db/schema.sql
 */
import { mkdirSync, copyFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";

const ROOT = resolve(process.cwd());

const assets = [
  ["src/db/schema.sql", "dist/db/schema.sql"],
];

for (const [from, to] of assets) {
  const src = resolve(ROOT, from);
  const dst = resolve(ROOT, to);
  if (!existsSync(src)) {
    console.warn(`[copy-assets] skip (missing): ${from}`);
    continue;
  }
  mkdirSync(dirname(dst), { recursive: true });
  copyFileSync(src, dst);
  console.log(`[copy-assets] ${from} -> ${to}`);
}
