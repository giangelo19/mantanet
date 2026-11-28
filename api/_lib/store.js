/**
 * The stored-prediction store.
 *
 * This is the seam between the console and a real model. Right now it answers from the
 * stored predictions in src/data/frames.js, which are real output from the trained
 * checkpoint, exported offline. When a live service is attached, this module is the ONLY
 * place that changes: forward to a GPU inference endpoint. The response shape stays
 * identical, so the React app needs no changes at all.
 *
 * See docs/MODEL-SETUP.md for both routes.
 */

import { FRAMES } from "../../src/data/frames.js";
import { MODEL } from "../../src/data/model.js";
import { CLASS_COUNT, SEG_LOGIT_COUNT, BACKGROUND_ID } from "../../src/data/classes.js";

/** Set once a checkpoint is actually being served. Drives `simulated` in every response. */
export const CHECKPOINT = process.env.MANTANET_CHECKPOINT ?? null;
export const INFERENCE_URL = process.env.MANTANET_INFERENCE_URL ?? null;

export const MODEL_DESCRIPTOR = {
  name: MODEL.name,
  backbone: MODEL.backbone,
  params: MODEL.params,
  checkpoint: CHECKPOINT,
  scoreDefinition: MODEL.scoreDefinition,
};

/**
 * The canvas the MODEL sees. Frames are resized to this without preserving aspect ratio.
 * It is NOT a display size — use each frame's own `size` for rendering.
 */
export const INPUT_DESCRIPTOR = {
  width: MODEL.input.width,
  height: MODEL.input.height,
};

export const SEG_DESCRIPTOR = {
  logits: SEG_LOGIT_COUNT,
  classes: CLASS_COUNT,
  background: BACKGROUND_ID,
};

/**
 * The stored frames are REAL model output, exported offline from the trained checkpoint,
 * so they are not flagged simulated. What is still unavailable is live inference on an
 * arbitrary uploaded image, which needs a running service.
 */
const STORED_NOTICE =
  "Precomputed from the trained checkpoint (best.pth, seed 1) on the JODD test split. Real model output, computed offline rather than live.";

/** If output ever is simulated again, it must say so loudly. Silence is not an option. */
const SIMULATED_NOTICE =
  "Simulated output. These instances are hand-authored, not model predictions.";

/** Frames the console can ask for, without their instance payloads. */
export function listFrames() {
  return FRAMES.map((f) => ({
    id: f.id,
    scene: f.scene,
    seed: f.seed,
    bg: f.bg,
    synthetic: f.synthetic === true,
    width: f.width,
    height: f.height,
    instanceCount: f.instances.length,
  }));
}

/**
 * Resolve stored predictions for a frame id.
 * @returns {{instances: Array, simulated: boolean}|null} null when the id is unknown.
 */
export function lookup(frameId) {
  const frame = FRAMES.find((f) => f.id === frameId);
  if (!frame) return null;
  return {
    instances: frame.instances.map((i) => ({ ...i })),
    semantic: (frame.semantic ?? []).map((s) => ({ ...s })),
    size: { width: frame.width, height: frame.height },
    // Stored frames carry real predictions regardless of whether a live checkpoint is
    // configured; `simulated` describes the output, not the deployment.
    simulated: frame.synthetic === true,
  };
}

/**
 * Wrap a frame's output in the canonical success envelope.
 *
 * Two separate layers, because that is what the model produces:
 *   instances — detections: { cls, conf, box }. One per detected object.
 *   semantic  — segmentation: { cls, share, polygons? }. One per predicted CLASS.
 *
 * The segmentation head is Semantic FPN, so there is no per-object mask and no
 * per-instance area. `size` carries the frame's native pixel dimensions, since JODD
 * frames are not a single aspect ratio: the exported eight are 480x360 and 480x270.
 */
export function envelope(frameId, instances, { simulated, source, semantic = [], size = null }) {
  return {
    ok: true,
    source,
    frameId,
    model: MODEL_DESCRIPTOR,
    input: INPUT_DESCRIPTOR,
    segmentation: SEG_DESCRIPTOR,
    size,
    instances,
    semantic,
    simulated,
    notice: simulated ? SIMULATED_NOTICE : source === "stored" ? STORED_NOTICE : null,
  };
}

export function fail(code, message, extra = {}) {
  return { ok: false, code, message, simulated: CHECKPOINT === null, ...extra };
}

/** Shared CORS + method guard. Returns true when the request has been fully handled. */
export function preflight(req, res, allowed) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", `${allowed.join(", ")}, OPTIONS`);
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return true;
  }
  if (!allowed.includes(req.method)) {
    res.setHeader("Allow", allowed.join(", "));
    res.status(405).json(fail("METHOD_NOT_ALLOWED", `Use ${allowed.join(" or ")}.`));
    return true;
  }
  return false;
}
