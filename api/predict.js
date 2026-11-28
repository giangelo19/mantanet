import {
  preflight,
  lookup,
  envelope,
  fail,
  CHECKPOINT,
  INFERENCE_URL,
  INPUT_DESCRIPTOR,
} from "./_lib/store.js";

/**
 * POST /api/predict
 *
 * Request body (JSON):
 *   { frameId: string, threshold?: number }   ask for a stored demo frame
 *   { upload: true, threshold?: number }      ask about a user-uploaded image
 *
 * Responses:
 *   200 { ok: true, source, frameId, model, input, segmentation, instances, simulated, notice }
 *   400 { ok: false, code: "BAD_REQUEST" | "BAD_THRESHOLD" }
 *   404 { ok: false, code: "UNKNOWN_FRAME" }
 *   503 { ok: false, code: "NO_CHECKPOINT" }   upload with no model attached
 *   502 { ok: false, code: "INFERENCE_FAILED" } configured GPU endpoint misbehaved
 *
 * `instances` is always an array of
 *   { cls: number, conf: number, box: [x, y, w, h] as fractions, share: number, shape?: string }
 * so the client renders stored and real predictions through the same path.
 */
export default async function handler(req, res) {
  if (preflight(req, res, ["POST"])) return;

  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body || "{}");
    } catch {
      res.status(400).json(fail("BAD_REQUEST", "Body is not valid JSON."));
      return;
    }
  }
  if (!body || typeof body !== "object") body = {};

  // Threshold is advisory: the client filters too, but a real backend can use it to skip
  // post-processing work. Validate rather than silently coercing a bad value.
  let threshold = 0;
  if (body.threshold !== undefined) {
    const t = Number(body.threshold);
    if (!Number.isFinite(t) || t < 0 || t > 1) {
      res.status(400).json(fail("BAD_THRESHOLD", "threshold must be a number between 0 and 1."));
      return;
    }
    threshold = t;
  }

  // --- Uploaded image -------------------------------------------------------
  if (body.upload === true) {
    if (INFERENCE_URL) {
      try {
        const upstream = await fetch(`${INFERENCE_URL.replace(/\/$/, "")}/predict`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ image: body.image, threshold }),
        });
        if (!upstream.ok) {
          res
            .status(502)
            .json(fail("INFERENCE_FAILED", `Inference endpoint returned ${upstream.status}.`));
          return;
        }
        const data = await upstream.json();
        // Pass the segmentation layer and the image's own pixel size through. Dropping
        // them loses the mask overlay entirely and leaves the canvas with the wrong
        // aspect ratio, since boxes are fractions of the uploaded image.
        res.status(200).json(
          envelope(null, Array.isArray(data.instances) ? data.instances : [], {
            simulated: false,
            source: "model",
            semantic: Array.isArray(data.semantic) ? data.semantic : [],
            size: data.size ?? null,
          })
        );
        return;
      } catch (err) {
        res
          .status(502)
          .json(fail("INFERENCE_FAILED", `Could not reach the inference endpoint: ${err.message}`));
        return;
      }
    }

    res.status(503).json(
      fail(
        "NO_CHECKPOINT",
        "No checkpoint is attached, so uploaded images cannot be predicted. Set MANTANET_INFERENCE_URL to a running MantaNet inference service — see docs/MODEL-SETUP.md.",
        { input: INPUT_DESCRIPTOR }
      )
    );
    return;
  }

  // --- Stored demo frame ----------------------------------------------------
  const frameId = typeof body.frameId === "string" ? body.frameId.trim() : "";
  if (!frameId) {
    res.status(400).json(fail("BAD_REQUEST", "Provide either frameId or upload: true."));
    return;
  }

  const hit = lookup(frameId);
  if (!hit) {
    res.status(404).json(fail("UNKNOWN_FRAME", `No stored frame with id "${frameId}".`));
    return;
  }

  const instances = threshold > 0 ? hit.instances.filter((i) => i.conf >= threshold) : hit.instances;

  res.setHeader("Cache-Control", "no-store");
  res.status(200).json(
    envelope(frameId, instances, {
      simulated: hit.simulated,
      source: CHECKPOINT === null ? "stored" : "model",
      semantic: hit.semantic,
      size: hit.size,
    })
  );
}
