import { preflight, CHECKPOINT, INFERENCE_URL, MODEL_DESCRIPTOR } from "./_lib/store.js";

/**
 * Configured and reachable are different questions, and the console was answering the
 * wrong one. `inferenceUrlConfigured` says only that an environment variable is set; with
 * the SSH forward closed it stayed true, so the page claimed live inference while every
 * upload came back 502. `inferenceReachable` asks the service itself.
 *
 * Cached briefly because every page load calls this and a dead forward costs the full
 * timeout. `null` means there is nothing to probe.
 */
const PROBE_TIMEOUT_MS = 2500;
const PROBE_CACHE_MS = 4000;
let probe = { at: 0, result: null };

/**
 * Also carry back WHICH service answered. "Something is listening on the forwarded port"
 * is not the same claim as "the trained model is attached": a stand-in that replays
 * src/data/predictions.json answers identically and reproduces the stored export exactly,
 * because the export is what it replays. One ran unnoticed on that port for a session.
 * The service names itself in `device` and `version`, so the console can show it.
 */
async function inferenceProbe() {
  if (INFERENCE_URL === null) return { reachable: null, service: null };
  const now = Date.now();
  if (probe.result && now - probe.at < PROBE_CACHE_MS) return probe.result;
  let result = { reachable: false, service: null };
  try {
    const r = await fetch(`${INFERENCE_URL}/health`, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    if (r.ok) {
      const body = await r.json().catch(() => null);
      result = {
        reachable: true,
        service: body
          ? {
              device: body.device ?? null,
              version: body.version ?? null,
              modelAvailable: body.model_available ?? null,
            }
          : null,
      };
    }
  } catch {
    result = { reachable: false, service: null };
  }
  probe = { at: now, result };
  return result;
}

/** GET /api/health — is the API up, and can it actually reach an inference service? */
export default async function handler(req, res) {
  if (preflight(req, res, ["GET"])) return;

  const { reachable, service } = await inferenceProbe();
  res.status(200).json({
    ok: true,
    service: "mantanet-console-api",
    checkpointAttached: CHECKPOINT !== null,
    inferenceUrlConfigured: INFERENCE_URL !== null,
    inferenceReachable: reachable,
    inferenceService: service,
    mode: CHECKPOINT === null ? "stored-simulated" : "model",
    model: MODEL_DESCRIPTOR,
    time: new Date().toISOString(),
  });
}
