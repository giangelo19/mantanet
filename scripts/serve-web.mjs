/**
 * Production server for the shared GPU box: the built `dist/` and the `api/` handlers on
 * ONE port, so a laptop forwards exactly one SSH port.
 *
 * WHY THIS EXISTS. The box is shared and has no authentication, so this binds loopback
 * only and is reached through an SSH forward. Serving the UI and the API from one origin
 * means the browser sees no cross-origin request (no CORS) and nothing else has to be
 * forwarded. The API side imports the REAL handlers from `api/` rather than reimplementing
 * them in Python, so there is one code path with the Vercel deployment.
 *
 * Usage, on the box:
 *     node scripts/serve-web.mjs
 * On the laptop:
 *     ssh -N -L 3200:127.0.0.1:3200 <user>@<box>
 *
 * Needs Node 22 or newer (src/data/frames.js uses import attributes). No dependencies.
 */

import { createServer } from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { resolve, sep, extname, join, basename } from "node:path";
import { loadEnv, ROOT } from "./_env.mjs";
import { adapt, handleApi, loadApiRoutes } from "./_http.mjs";

const PORT = Number(process.env.PORT) || 3200;
const BIND = "127.0.0.1";

// Binding is deliberately not configurable: neither this server nor the inference service
// has authentication, and the box is shared. Refuse loudly rather than quietly ignoring.
for (const name of ["HOST", "MANTANET_WEB_HOST"]) {
  const v = process.env[name];
  if (v && v !== "127.0.0.1" && v !== "localhost") {
    console.error(
      `\n  Refusing to start: ${name}=${v}.\n  This box is shared and neither server has ` +
        `authentication, so it only ever listens on 127.0.0.1.\n  Reach it through an SSH ` +
        `forward instead.\n`
    );
    process.exit(1);
  }
}

const DIST = resolve(process.env.MANTANET_DIST || join(ROOT, "dist"));
if (!existsSync(DIST) || !existsSync(join(DIST, "index.html"))) {
  console.error(
    `\n  No built site at ${DIST} (missing directory or index.html).\n  Run \`npm run build\` ` +
      `on the laptop and copy dist/ across, or point MANTANET_DIST at it.\n`
  );
  process.exit(1);
}

// Env files must be read before the handlers are imported, see _http.mjs.
const fromFiles = loadEnv();

let ROUTES;
try {
  ROUTES = await loadApiRoutes();
} catch (err) {
  console.error("\n  Could not load the api handlers:", err);
  console.error(
    "\n  If this is a SyntaxError about `with`, the box needs Node 22 or newer for import " +
      `attributes (this is ${process.version}).\n`
  );
  process.exit(1);
}

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
};

function plain(res, code, text, extra = {}) {
  res.statusCode = code;
  for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.end(text);
}

function fileStat(path) {
  try {
    return statSync(path);
  } catch {
    return null;
  }
}

function sendFile(req, res, file, size) {
  const rel = file.slice(DIST.length).split(sep).join("/");
  res.statusCode = 200;
  res.setHeader("Content-Type", TYPES[extname(file).toLowerCase()] ?? "application/octet-stream");
  res.setHeader("Content-Length", size);
  // Vite fingerprints /assets/ filenames, so they never change under one name. The HTML
  // shell must not be cached: a stale one keeps pointing at deleted asset hashes.
  if (rel.startsWith("/assets/")) {
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  } else if (basename(file) === "index.html") {
    res.setHeader("Cache-Control", "no-store");
  } else {
    res.setHeader("Cache-Control", "public, max-age=3600");
  }
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  const stream = createReadStream(file);
  stream.on("error", () => res.destroy());
  stream.pipe(res);
}

function serveStatic(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    plain(res, 405, "Method Not Allowed", { Allow: "GET, HEAD" });
    return;
  }
  const { pathname } = new URL(req.url ?? "/", "http://localhost");
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    plain(res, 400, "Bad Request");
    return;
  }
  if (decoded.includes("\0")) {
    plain(res, 400, "Bad Request");
    return;
  }

  // Decode first, then resolve, then check containment: checking the raw string would miss
  // %2e%2e. The trailing separator stops /dist-evil matching a /dist prefix.
  let target = resolve(DIST, "." + decoded);
  if (target !== DIST && !target.startsWith(DIST + sep)) {
    plain(res, 403, "Forbidden");
    return;
  }

  let st = fileStat(target);
  if (st?.isDirectory()) {
    target = join(target, "index.html");
    st = fileStat(target);
  }
  if (st?.isFile()) {
    sendFile(req, res, target, st.size);
    return;
  }

  // Mirrors the vercel.json rewrite: client-side routes get the shell, but a missing file
  // (has an extension) is a real 404 so a mistyped asset is not masked by HTML.
  const last = decoded.split("/").pop() ?? "";
  if (extname(last)) {
    plain(res, 404, "Not Found");
    return;
  }
  const index = join(DIST, "index.html");
  sendFile(req, res, index, statSync(index).size);
}

const server = createServer(async (req, res) => {
  adapt(res);
  try {
    if (await handleApi(req, res, ROUTES, "serve-web")) return;
    serveStatic(req, res);
  } catch (err) {
    console.error(`[serve-web] ${req.method} ${req.url} threw:`, err);
    if (!res.headersSent) plain(res, 500, "Internal Server Error");
    else res.destroy();
  }
});

server.listen(PORT, BIND, () => {
  const url = process.env.MANTANET_INFERENCE_URL ?? null;
  const ckpt = process.env.MANTANET_CHECKPOINT ?? null;
  console.log(`\n  mantanet web       http://127.0.0.1:${PORT}`);
  console.log(`  static root        ${DIST}`);
  console.log(`  routes             ${Object.keys(ROUTES).join("   ")}`);
  console.log(
    `  inference url      ${url ?? "not set - uploads will answer 503 NO_CHECKPOINT"}`
  );
  console.log(`  checkpoint name    ${ckpt ?? "not set (descriptor only; uploads do not need it)"}`);
  if (fromFiles.length) console.log(`  loaded from file   ${fromFiles.join(", ")}`);
  console.log(`\n  Loopback only. From the laptop:`);
  console.log(`    ssh -N -L ${PORT}:127.0.0.1:${PORT} <user>@<box>`);
  console.log(`  then open http://localhost:${PORT}\n`);
});

server.on("error", (err) => {
  if (err?.code === "EADDRINUSE") {
    console.error(
      `\n  Port ${PORT} is already in use.\n  See what holds it with \`ss -ltnp | grep ${PORT}\`, ` +
        `or run this on another port with PORT=3201.\n`
    );
    process.exit(1);
  }
  throw err;
});

// The supervising shell script must be able to stop this and find nothing left listening.
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    server.close(() => process.exit(0));
    server.closeAllConnections?.();
  });
}
