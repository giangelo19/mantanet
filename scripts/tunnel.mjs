/**
 * The SSH forward to the inference service, supervised.
 *
 * WHY THIS EXISTS. The inference service binds 8001 INSIDE the container and is never
 * published, because it has no authentication — the GPU brief's one hard rule. The only
 * way to reach it is an SSH local forward, which until now meant remembering
 *
 *     ssh -o ServerAliveInterval=30 -L 8001:172.17.0.2:8001 <user>@<box>
 *
 * in a separate window, and noticing when it died. This runs the same forward as a
 * supervised child: it reconnects when the link drops, and it tells you which of those
 * things is broken when the service cannot be reached.
 *
 * WHAT IT CANNOT DO. It cannot make the service reachable when it is not. The forward
 * needs the box reachable on this network, the container running, and uvicorn running
 * inside it — and uvicorn does NOT survive a container restart. This automates the step
 * that was yours to remember; the other three are still the box's to provide.
 *
 * CONFIGURATION lives in `.env.local`, which is git-ignored, because the box's addresses
 * and account name are not something to commit:
 *
 *     MANTANET_SSH_USER=...
 *     MANTANET_SSH_HOSTS=<lan-address>,<wan-address>    # tried in order
 *     MANTANET_TUNNEL_REMOTE=172.17.0.2:8001            # the container, from the box
 *     MANTANET_TUNNEL_PORT=8001                         # the local end
 *
 * Two or more hosts means it tries each one: the LAN address works on campus, the WAN
 * address works off it, and you should not have to edit a file when you walk out.
 *
 * PASSWORDS. ssh inherits this terminal, so a password or passphrase prompt appears here
 * and you answer it here. Set up a key and there is no prompt at all; see
 * docs/MODEL-SETUP.md, route B2a.
 *
 * Run: node scripts/tunnel.mjs          (or as part of `npm start`)
 */
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { loadEnv } from "./_env.mjs";

const RECONNECT_MS = 4000;
const READY_TIMEOUT_MS = 45000;

export function tunnelConfig() {
  const hosts = (process.env.MANTANET_SSH_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean);
  return {
    user: process.env.MANTANET_SSH_USER ?? null,
    hosts,
    remote: process.env.MANTANET_TUNNEL_REMOTE ?? "172.17.0.2:8001",
    port: Number(process.env.MANTANET_TUNNEL_PORT) || 8001,
    key: process.env.MANTANET_SSH_KEY ?? null,
  };
}

/**
 * Ask whatever is answering on the local end what it is.
 *
 * Returns the service's own /health body, or null when nothing answers. Callers must not
 * treat "something answered" as "the model is attached": a stand-in that replays
 * src/data/predictions.json answers this identically and matches the stored export
 * perfectly, because the export is what it is replaying. One was left running on this
 * port and went unnoticed for a whole session. The service names itself in `device` and
 * `version`, so pass that on and let it be seen.
 */
export async function probeLocal(port, ms = 2500) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(ms) });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

/** True only when a service answers. Says nothing about WHICH service — see probeLocal. */
export async function tunnelUp(port, ms = 2500) {
  return (await probeLocal(port, ms)) !== null;
}

/** A short "who answered" line for a banner. */
export function describeService(health) {
  if (!health) return "nothing answering";
  const bits = [];
  if (health.device) bits.push(`device=${health.device}`);
  if (health.version) bits.push(`version=${health.version}`);
  if (health.model_available === false) bits.push("model NOT available");
  return bits.length ? bits.join("  ") : "answered, but named nothing";
}

/** Does this health body look like a test double rather than the real service? */
export function looksLikeStandIn(health) {
  const text = `${health?.device ?? ""} ${health?.version ?? ""}`.toLowerCase();
  return /stand-?in|fake|mock|dummy/.test(text);
}

/**
 * Can ssh ask for a password here?
 *
 * Only if this process has a real terminal. Under `npm start` in your own window it does,
 * and the prompt appears inline. Spawned by a script, a scheduler or a hidden window it
 * does not, and a password prompt then writes to nothing and waits forever — which looks
 * exactly like a network hang and wasted a long time being diagnosed as one. BatchMode
 * turns that silent hang into "Permission denied" in under a second.
 */
function interactive() {
  return Boolean(process.stdin.isTTY);
}

function sshArgs(cfg, host, batch) {
  return [
    "-N", // forward only, no remote shell
    "-T",
    ...(cfg.key ? ["-i", cfg.key, "-o", "IdentitiesOnly=yes"] : []),
    ...(batch ? ["-o", "BatchMode=yes"] : []),
    "-o", "ServerAliveInterval=30",
    "-o", "ServerAliveCountMax=3",
    "-o", "ConnectTimeout=8",
    // Without this, ssh happily connects when the forward fails and you get a session
    // that looks fine and forwards nothing.
    "-o", "ExitOnForwardFailure=yes",
    "-L", `${cfg.port}:${cfg.remote}`,
    `${cfg.user}@${host}`,
  ];
}

/**
 * Start the forward and keep it up. Returns { stop(), ready } where `ready` resolves true
 * once the service answers through the forward, or false if it never does.
 */
export function startTunnel({ log = console.log } = {}) {
  const cfg = tunnelConfig();
  if (!cfg.user || cfg.hosts.length === 0) {
    throw new Error(
      "No SSH target configured. Set MANTANET_SSH_USER and MANTANET_SSH_HOSTS in .env.local " +
        "(see the header of scripts/tunnel.mjs)."
    );
  }

  let stopping = false;
  let child = null;
  let hostIdx = 0;
  let settled = false;
  let resolveReady;
  const ready = new Promise((r) => {
    resolveReady = r;
  });

  /**
   * Key auth first, always, with BatchMode: it either works unattended or it fails in
   * about a second with "Permission denied", which is the one diagnostic that matters.
   * Only then, and only if a terminal exists to type into, retry the same host with the
   * password prompt allowed.
   *
   * Guessing this from `process.stdin.isTTY` alone was wrong: a hidden console window
   * still reports a TTY, so ssh sat at a prompt nobody could see and the whole thing
   * looked like a network hang for 45 seconds.
   */
  const connect = (allowPrompt = false) => {
    if (stopping) return;
    const host = cfg.hosts[hostIdx % cfg.hosts.length];
    const batch = !allowPrompt;
    const startedAt = Date.now();
    log(
      `  tunnel            ssh -L ${cfg.port}:${cfg.remote} ${cfg.user}@${host}` +
        (batch ? "  (key auth)" : "  (password)")
    );
    child = spawn("ssh", sshArgs(cfg, host, batch), { stdio: "inherit" });

    child.on("exit", (code, signal) => {
      child = null;
      if (stopping) return;
      // An auth refusal comes back in about a second; a connection timeout cannot
      // return before ConnectTimeout. 6s separates the two, so a password is only
      // offered for the failure a password can actually fix.
      const quick = Date.now() - startedAt < 6000;
      // Failed on the key alone, fast, and there is a terminal: ask for the password on
      // this same host rather than walking off to the next one.
      if (batch && quick && interactive()) {
        log(`  tunnel            no key accepted by ${host}; trying with a password`);
        connect(true);
        return;
      }
      log(`  tunnel            ssh exited (${signal ?? code}); next host in ${RECONNECT_MS / 1000}s`);
      // A dead link and a wrong host look the same from here, so move to the next host on
      // every failure. With one host configured this is simply a retry.
      hostIdx += 1;
      setTimeout(() => connect(false), RECONNECT_MS);
    });
    child.on("error", (err) => {
      log(`  tunnel            could not run ssh: ${err.message}`);
    });
  };

  connect(false);

  // Poll the local end rather than trusting ssh's exit status: a forward can be
  // established to a container where nothing is listening, and that is the failure most
  // worth telling apart.
  (async () => {
    const deadline = Date.now() + READY_TIMEOUT_MS;
    while (!stopping && Date.now() < deadline) {
      const health = await probeLocal(cfg.port, 2000);
      if (health) {
        settled = true;
        log(`  tunnel            up on http://localhost:${cfg.port}  ${describeService(health)}`);
        if (looksLikeStandIn(health)) {
          log("  tunnel            WARNING: that is a STAND-IN, not the trained model.");
        }
        resolveReady(true);
        return;
      }
      await new Promise((r) => setTimeout(r, 1500));
    }
    if (!settled && !stopping) {
      log("");
      log(`  tunnel            NOT up after ${READY_TIMEOUT_MS / 1000}s.`);
      log("                    The forward is only one of four things that must be true:");
      log("                      1. this machine can reach the box (LAN on campus, WAN off it)");
      log("                      2. ssh could authenticate. With no key installed on the box");
      log("                         it falls back to a password, and a password prompt needs");
      log("                         a terminal: run `npm start` in your own window, or");
      log("                         install a key and set MANTANET_SSH_KEY. See");
      log("                         docs/MODEL-SETUP.md, route B2a.");
      log("                      3. the container is running on the box");
      log("                      4. uvicorn is running inside it - it does NOT survive a");
      log("                         container restart. See docs/GPU-INFERENCE-BRIEF.md.");
      log("                    Stored demo frames work regardless; only uploads need this.");
      log("");
      resolveReady(false);
    }
  })();

  return {
    ready,
    stop() {
      stopping = true;
      if (child) child.kill();
    },
  };
}

// CLI
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  loadEnv();
  const t = startTunnel();
  const bye = () => {
    t.stop();
    process.exit(0);
  };
  process.on("SIGINT", bye);
  process.on("SIGTERM", bye);
}
