/**
 * Shared `.env` loading for the local development scripts.
 *
 * Extracted from `dev-api.mjs` once the tunnel supervisor needed the same values: the API
 * reads MANTANET_INFERENCE_URL and the tunnel reads the SSH settings, and both are in the
 * same file. Two copies of a parser that silently differ is how a variable comes out set
 * in one process and unset in the other.
 */
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Load KEY=VALUE lines from an env file, the way `vercel dev` does: a variable already
 * present in the real environment always wins, so `MANTANET_INFERENCE_URL=... node
 * scripts/dev-api.mjs` overrides the file without editing it.
 *
 * Deliberately minimal — no interpolation, no multi-line values, no `export` semantics
 * beyond stripping the keyword. Returns the names it set, for a startup banner.
 */
export function loadEnvFile(file) {
  const path = resolve(ROOT, file);
  if (!existsSync(path)) return [];
  const names = [];
  for (const raw of readFileSync(path, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim().replace(/^export\s+/, "");
    let value = line.slice(eq + 1).trim();
    const quoted = (q) => value.length >= 2 && value.startsWith(q) && value.endsWith(q);
    if (quoted('"') || quoted("'")) value = value.slice(1, -1);
    if (process.env[key] === undefined) {
      process.env[key] = value;
      names.push(`${key} (${file})`);
    }
  }
  return names;
}

/** `.env.local` first so it wins over `.env`. */
export function loadEnv() {
  return [...loadEnvFile(".env.local"), ...loadEnvFile(".env")];
}
