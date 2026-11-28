/**
 * Shared Vercel-shaped request adapter for the local Node servers.
 *
 * Two servers now need the same machinery: `dev-api.mjs` (development) and
 * `serve-web.mjs` (the shared GPU box). Each has to turn Node's `(req, res)` into what the
 * `api/` handlers expect, and two copies that silently drift is how a request succeeds on
 * one port and fails on the other.
 */

/**
 * Upload bodies are base64 data URLs, so a 4K JPEG arrives at several megabytes. Cap the
 * buffer rather than letting a bad request grow without limit; the inference service has
 * its own, smaller limit behind this one.
 */
export const MAX_BODY_BYTES = 24 * 1024 * 1024;

/**
 * Give Node's ServerResponse the Express-style helpers the Vercel runtime provides and
 * the handlers use: `status()` chained into `json()` or `end()`. `setHeader` and `end` are
 * already native.
 */
export function adapt(res) {
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (payload) => {
    if (!res.hasHeader("Content-Type")) {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
    }
    res.end(JSON.stringify(payload));
    return res;
  };
  res.send = (payload) => {
    res.end(typeof payload === "string" ? payload : JSON.stringify(payload));
    return res;
  };
  return res;
}

/** Buffer the request body as text, refusing anything over the cap. */
export function readBody(req) {
  return new Promise((done, failed) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        failed(Object.assign(new Error("Request body too large."), { tooLarge: true }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => done(Buffer.concat(chunks).toString("utf8")));
    req.on("error", failed);
  });
}

/**
 * Import the real handlers. Dynamic on purpose: `api/_lib/store.js` reads process.env in
 * top-level `export const`s, so a static import would freeze the values before the env
 * files were parsed. Callers must run `loadEnv()` first.
 */
export async function loadApiRoutes() {
  const [predict, frames, health] = await Promise.all([
    import("../api/predict.js"),
    import("../api/frames.js"),
    import("../api/health.js"),
  ]);
  return {
    "/api/predict": predict.default,
    "/api/frames": frames.default,
    "/api/health": health.default,
  };
}

/**
 * Dispatch one request to an API route. Returns true when the request was fully handled
 * and false when it is not an API path, so the caller can fall through to static files.
 * An unknown path under /api/ is still answered here: letting it reach the SPA fallback
 * would return HTML with status 200 to a client expecting JSON.
 */
export async function handleApi(req, res, routes, label = "api") {
  const url = new URL(req.url ?? "/", "http://localhost");
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
  const route = routes[path];

  if (!route) {
    if (!path.startsWith("/api/")) return false;
    res.status(404).json({
      ok: false,
      code: "NOT_FOUND",
      message: `No local API route for ${path}. Served: ${Object.keys(routes).join(", ")}.`,
    });
    return true;
  }

  req.query = Object.fromEntries(url.searchParams);

  if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") {
    let raw;
    try {
      raw = await readBody(req);
    } catch (err) {
      if (err?.tooLarge) {
        res.status(413).json({
          ok: false,
          code: "PAYLOAD_TOO_LARGE",
          message: `Body exceeds ${Math.round(MAX_BODY_BYTES / (1024 * 1024))} MB.`,
        });
        return true;
      }
      res.status(400).json({ ok: false, code: "BAD_REQUEST", message: "Could not read the request body." });
      return true;
    }
    // Vercel parses a JSON body before the handler runs, so match that. On a parse
    // failure hand over the raw string instead of answering here: the handler has its own
    // BAD_REQUEST path for exactly that, and it should be the one to use it.
    const isJson = (req.headers["content-type"] ?? "").includes("application/json");
    if (raw && isJson) {
      try {
        req.body = JSON.parse(raw);
      } catch {
        req.body = raw;
      }
    } else {
      req.body = raw || undefined;
    }
  }

  try {
    await route(req, res);
  } catch (err) {
    console.error(`[${label}] ${req.method} ${path} threw:`, err);
    if (!res.headersSent) {
      res.status(500).json({
        ok: false,
        code: "DEV_API_ERROR",
        message: String(err?.message ?? err),
      });
    }
  }
  return true;
}
