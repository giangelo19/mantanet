/**
 * One command for the whole local stack: SSH forward, API, UI.
 *
 * WHY THIS EXISTS. Running the console against the real model used to mean three things
 * in three windows, in the right order, and remembering the ssh line. Forgetting the
 * forward did not produce an obvious error either — the page loaded, the demo frames
 * worked, and only an upload failed, with a 502 from somewhere deep in the chain.
 *
 *     node scripts/dev-all.mjs        # or: npm start
 *
 * It starts the forward first and waits for the service to answer before the API comes
 * up, so by the time the UI is reachable the console's own health check reports the truth.
 * Ctrl-C stops all three.
 *
 * `npm run dev:api` and `npm run dev` still exist and still work on their own. Use those
 * when there is no GPU to reach: everything except uploads works without a forward, and
 * the verification suites are written to skip rather than fail in that state.
 *
 * No dependencies. Children are spawned as `node <script>` rather than through a shell or
 * an `.npm`/`.cmd` shim, which on Windows leaves a wrapper process that survives Ctrl-C.
 */
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { loadEnv } from "./_env.mjs";
import { ROOT } from "./_env.mjs";
import { startTunnel, tunnelConfig, probeLocal, describeService, looksLikeStandIn } from "./tunnel.mjs";

const fromFiles = loadEnv();
// Lets the children know they are part of the stack, so their banners agree with reality.
process.env.MANTANET_DEV_STACK = "1";
const children = [];
let shuttingDown = false;

function run(label, scriptPath, args = []) {
  const child = spawn(process.execPath, [resolve(ROOT, scriptPath), ...args], {
    stdio: "inherit",
    cwd: ROOT,
  });
  child.on("exit", (code, signal) => {
    if (shuttingDown) return;
    console.log(`\n  ${label} exited (${signal ?? code}). Stopping the rest.\n`);
    shutdown(typeof code === "number" ? code : 1);
  });
  children.push(child);
  return child;
}

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  tunnel?.stop();
  for (const c of children) {
    if (!c.killed) c.kill();
  }
  setTimeout(() => process.exit(code), 250);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

const cfg = tunnelConfig();
console.log("\n  mantanet dev stack");
console.log(`  inference url     ${process.env.MANTANET_INFERENCE_URL ?? "not set - uploads will answer 503"}`);
if (fromFiles.length) console.log(`  loaded from file  ${fromFiles.join(", ")}`);

let tunnel = null;

// An already-open forward — the ssh window you left running — is not something to fight
// with. A second forward on the same local port would fail anyway.
//
// But print WHAT answered, never just that something did. A stand-in replaying
// src/data/predictions.json answers this check exactly like the real service and matches
// the stored export perfectly, because the export is what it replays. One sat on this
// port unnoticed for a session, and every "verified against the GPU" claim made in that
// time was false.
const existing = await probeLocal(cfg.port, 1500);
if (existing) {
  console.log(`  tunnel            already up on port ${cfg.port}: ${describeService(existing)}`);
  console.log("                    leaving it alone");
  if (looksLikeStandIn(existing)) {
    console.log("");
    console.log("  !!                That is a STAND-IN, not the trained model. Uploads will");
    console.log(`  !!                return replayed data. Stop it to use the real service.`);
    console.log("");
  }
} else if (!cfg.user || cfg.hosts.length === 0) {
  console.log("  tunnel            not configured (MANTANET_SSH_USER / MANTANET_SSH_HOSTS)");
  console.log("                    Stored demo frames will work; uploads will not.");
} else {
  tunnel = startTunnel();
  await tunnel.ready;
}

console.log("");
run("api", "scripts/dev-api.mjs");
// Vite's own entry point, run directly by Node: no shell, no .cmd shim, one process to kill.
run("ui", "node_modules/vite/bin/vite.js");
