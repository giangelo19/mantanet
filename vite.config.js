import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Something must serve /api on 3000. Prefer `npm run dev:api`
    // (scripts/dev-api.mjs), which runs the real api/ handlers on plain Node with no
    // CLI, no login and no network; `vercel dev` also works. With nothing there, the
    // client falls back to bundled fixtures (see src/lib/api.js).
    proxy: {
      "/api": {
        target: "http://localhost:3000",
        changeOrigin: true,
        // A local API is optional. Without one nothing listens on 3000 and the proxy
        // would emit a 500 HTML page, which Chrome logs as a console error on every
        // run even though the client falls back to bundled data correctly.
        //
        // Answer with the client's own "not available" envelope instead. src/lib/api.js
        // already treats `ok: false` as a signal to fall back, so the console behaves
        // identically and the dev console stays clean. In production the real Vercel
        // function answers and this never runs.
        configure(proxy) {
          proxy.on("error", (_err, _req, res) => {
            if (!res || res.headersSent) return;
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                ok: false,
                code: "API_OFFLINE",
                message:
                  "No API is running in this dev session. Start `npm run dev:api` to exercise /api, or ignore this: the console falls back to bundled frame data.",
              })
            );
          });
        },
      },
    },
  },
  build: {
    outDir: "dist",
    sourcemap: false,
  },
});
