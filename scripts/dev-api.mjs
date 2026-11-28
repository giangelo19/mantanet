/**
 * Local /api server — the Vercel functions, served by plain Node.
 *
 * WHY THIS EXISTS. `vite.config.js` proxies /api to localhost:3000, which in development
 * is normally `vercel dev`. That brings a dependency chain nobody wants on defence day:
 * the Vercel CLI must be installed, the project must be linked, and startup reaches out
 * to Vercel's API for project settings. On unfamiliar wifi, or with no internet at all,
 * it can simply refuse to start — leaving a working GPU tunnel with no API in front of it.
 *
 * Anything can serve port 3000. This imports the REAL handlers from `api/` and adapts
 * Node's `(req, res)` to the shape they expect, so the code path is the deployed one:
 * same validation, same error envelopes, same forwarding to MANTANET_INFERENCE_URL. It is
 * a development and demo server, not a production one — no TLS, no auth, no clustering.
 *
 * Usage:
 *     node scripts/dev-api.mjs          # or: npm run dev:api
 *     npm run dev                       # in a second terminal, port 5173
 *
 * With an SSH forward open to the inference box, put this in `.env.local`:
 *     MANTANET_INFERENCE_URL=http://localhost:8001
 *
 * No dependencies. Node's standard library only.
 */

import { createServer } from "node:http";
import { loadEnv } from "./_env.mjs";
import { adapt, handleApi, loadApiRoutes } from "./_http.mjs";

const PORT = Number(process.env.PORT) || 3000;

// `.env.local` first so it wins over `.env`. Both must be read BEFORE the handlers are
// imported: `api/_lib/store.js` reads process.env in top-level `export const`s, so a
// static import here would freeze the values before the files were parsed. The parser
// itself lives in `_env.mjs` because scripts/tunnel.mjs reads the same file.
const fromFiles = loadEnv();

const ROUTES = await loadApiRoutes();

const server = createServer(async (req, res) => {
  adapt(res);
  // handleApi declines non-/api/ paths so serve-web can fall through to static files.
  // This server has no static files, so it keeps answering them with the old 404.
  if (await handleApi(req, res, ROUTES, "dev-api")) return;
  const { pathname } = new URL(req.url ?? "/", "http://localhost");
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  res.status(404).json({
    ok: false,
    code: "NOT_FOUND",
    message: `No local API route for ${path}. Served: ${Object.keys(ROUTES).join(", ")}.`,
  });
});

server.listen(PORT, () => {
  const url = process.env.MANTANET_INFERENCE_URL ?? null;
  const ckpt = process.env.MANTANET_CHECKPOINT ?? null;
  console.log(`\n  mantanet dev api   http://localhost:${PORT}`);
  console.log(`  routes             ${Object.keys(ROUTES).join("   ")}`);
  console.log(
    `  inference url      ${url ?? "not set - uploads will answer 503 NO_CHECKPOINT"}`
  );
  console.log(`  checkpoint name    ${ckpt ?? "not set (descriptor only; uploads do not need it)"}`);
  if (fromFiles.length) console.log(`  loaded from file   ${fromFiles.join(", ")}`);
  console.log(`\n  Stored frames work with nothing set. Uploads need the inference url.`);
  // Under `npm start` the UI and the forward are already being started for you, so an
  // instruction to start them by hand would be wrong.
  if (process.env.MANTANET_DEV_STACK) {
    console.log(`  Open http://localhost:5173\n`);
  } else {
    console.log(`  Start the UI with \`npm run dev\` and open http://localhost:5173\n`);
  }
});

server.on("error", (err) => {
  if (err?.code === "EADDRINUSE") {
    console.error(
      `\n  Port ${PORT} is already in use. Something else is serving /api, possibly ` +
        `\`vercel dev\`.\n  Stop it, or run this on another port with PORT=3001 and update ` +
        `the proxy target in vite.config.js.\n`
    );
    process.exit(1);
  }
  throw err;
});
