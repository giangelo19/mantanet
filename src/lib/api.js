/**
 * Client for the console's API.
 *
 * Every call degrades gracefully: if /api is unreachable (plain `npm run dev` without
 * `vercel dev`, or a static-only deploy), the bundled frame data answers instead and the
 * result is flagged `source: "bundled"`. The console therefore always renders, and the UI
 * can still tell the user where the numbers came from.
 */

import { FRAMES } from "../data/frames.js";
import { MODEL } from "../data/model.js";
import { CLASS_COUNT, SEG_LOGIT_COUNT, BACKGROUND_ID } from "../data/classes.js";

const TIMEOUT_MS = 8000;

/** A frame's native pixel size, or null. Frames are not a single aspect ratio. */
function frameSize(frame) {
  return frame ? { width: frame.width, height: frame.height } : null;
}


function localEnvelope(frameId, instances, semantic = [], size = null) {
  return {
    ok: true,
    source: "bundled",
    frameId,
    size,
    semantic,
    model: {
      name: MODEL.name,
      backbone: MODEL.backbone,
      params: MODEL.params,
      checkpoint: null,
      scoreDefinition: MODEL.scoreDefinition,
    },
    input: { width: MODEL.input.width, height: MODEL.input.height },
    segmentation: { logits: SEG_LOGIT_COUNT, classes: CLASS_COUNT, background: BACKGROUND_ID },
    instances,
    // Bundled frame data is the same real export the API would serve; only the transport
    // differs. It is not simulated.
    simulated: false,
    notice:
      "Real model output, precomputed from the trained checkpoint and read from the bundled export. No API is reachable, so uploads are unavailable.",
  };
}

async function postJSON(path, payload) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      // A static host serves index.html for unmatched routes, so a 200 of HTML means
      // "no API here" rather than a real answer.
      return { unreachable: true };
    }
    return { status: res.status, data };
  } catch {
    return { unreachable: true };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Ask for predictions on a stored demo frame.
 * Always resolves to a success envelope — never throws, never rejects.
 */
export async function predictFrame(frameId, threshold = 0) {
  const result = await postJSON("/api/predict", { frameId, threshold });

  if (result.unreachable) {
    const frame = FRAMES.find((f) => f.id === frameId);
    const instances = frame ? frame.instances.filter((i) => i.conf >= threshold) : [];
    return localEnvelope(frameId, instances, frame?.semantic ?? [], frameSize(frame));
  }
  if (result.data?.ok) return result.data;

  // The API answered but refused. Fall back so the console still shows something, and
  // keep the server's message for display.
  const frame = FRAMES.find((f) => f.id === frameId);
  const fallback = localEnvelope(
    frameId,
    frame ? frame.instances.filter((i) => i.conf >= threshold) : [],
    frame?.semantic ?? [],
    frameSize(frame)
  );
  return { ...fallback, serverMessage: result.data?.message ?? null, serverCode: result.data?.code ?? null };
}

/**
 * Ask for predictions on a user-uploaded image.
 *
 * `image` is a data URL from FileReader. It is forwarded to the inference service, which
 * is the only component that can predict on an arbitrary image — there is no stored answer
 * for a frame the model has never seen.
 *
 * Resolves to either a success envelope or a failure envelope with a `code`.
 * `NO_CHECKPOINT` is the expected answer until an inference service is configured.
 */
export async function predictUpload(image, threshold = 0) {
  if (!image) {
    return {
      ok: false,
      code: "NO_IMAGE",
      message: "No image data was read from the file. Try choosing it again.",
    };
  }
  const result = await postJSON("/api/predict", { upload: true, image, threshold });

  if (result.unreachable) {
    return {
      ok: false,
      code: "NO_CHECKPOINT",
      simulated: true,
      message:
        "No inference service is reachable, so uploaded images cannot be predicted. The demo frames below still work.",
    };
  }
  return result.data;
}

/** Health probe. Returns null when the API is not reachable. */
export async function getHealth() {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch("/api/health", { signal: ctrl.signal });
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
