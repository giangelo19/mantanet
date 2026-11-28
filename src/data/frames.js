/**
 * Demo frames — REAL model output.
 *
 * These are eight JODD test-split frames run through the trained checkpoint
 * (`best.pth`, epoch 35, seed 1) on 2026-11-21. They are not simulated and the instances
 * are not hand-authored. The export reused the notebook's own evaluation path, and its
 * sanity gate reproduced the reported AP 0.529701 / mIoU 0.583451 on the full test split
 * to within 1e-6, so what the console shows comes from the same code that measured the
 * thesis number.
 *
 * Shape notes that matter:
 *   - Frames are NOT one aspect ratio. These eight are 480x360 and 480x270. Every box and
 *     polygon coordinate is a fraction of the frame's OWN native size, never of the
 *     model's 640x480 canvas.
 *   - There are NO per-instance masks. The segmentation head is Semantic FPN, so
 *     `instances` carries boxes and `semantic` carries one entry per predicted CLASS.
 *   - `semantic` shares and polygons are independent of the score threshold, because
 *     segmentation labels pixels rather than objects.
 *   - Detections are capped at 100 per frame by the evaluation code's `max_dets`, so the
 *     two crowded frames stop at the cap rather than at the 0.05 score floor.
 *
 * Frames remain the property of JAMSTEC and carry a visible copyright watermark. They
 * also carry the ROV's own burned-in telemetry — date, time, depth, heading — which is in
 * the source footage and is not an annotation this project added.
 *
 * To re-export, see docs/GPU-EXPORT-BRIEF.txt. Replacing predictions.json and the files in
 * public/frames/ is the only change needed; nothing in the UI depends on these values.
 */

// The import attribute is required, not optional: Vite would accept a bare JSON
// import, but plain Node ESM refuses one, and `scripts/dev-api.mjs` imports this
// module through api/_lib/store.js without a bundler in front of it.
import real from "./predictions.json" with { type: "json" };

/** What the model sees. Frames are resized to this, aspect ratio NOT preserved. */
export const MODEL_CANVAS = { width: 640, height: 480 };

/** Stable per-frame seed, so a procedural fallback cannot produce NaN if an image 404s. */
function seedFor(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h % 10000;
}

/**
 * A frame:
 *   id          string   e.g. "JODD-01"
 *   scene       string   two or three words, shown as a caption
 *   image       string   path under public/, or null for a procedural scene
 *   sourceFile  string   the frame's file_name in the JODD test annotations
 *   width       int      NATIVE width in pixels
 *   height      int      NATIVE height in pixels
 *   synthetic   bool     false for every frame here
 *   seed, bg    -        only used if the image fails to load
 *
 * An instance (detection), sorted by conf descending, every conf >= SCORE_FLOOR:
 *   cls   int    JODD COCO category id, 1-20
 *   conf  float  0-1
 *   box   array  [x, y, w, h] as fractions of the native frame, origin top-left
 *
 * A semantic entry (segmentation), one per class present, sorted by share descending:
 *   cls       int    JODD COCO category id, 1-20 (background excluded)
 *   share     float  percent of the frame predicted as this class
 *   polygons  array  outer contours of that class's region, same fractions
 */
export const FRAMES = real.map((f) => ({
  ...f,
  image: `/frames/${f.image}`,
  seed: seedFor(f.id),
  bg: "sediment",
}));

/**
 * Stage durations for the console's run animation, in milliseconds.
 *
 * THESE ARE UI ANIMATION TIMINGS, NOT MEASUREMENTS. The thesis reports no latency for the
 * model or for the deployed system (future work, p. 53), so the console shows no timing
 * figure anywhere, and these values say nothing about how long inference takes.
 */
export const SIM_STAGE_MS = [
  { key: "preprocess", label: "preprocess", ms: 240 },
  { key: "forward", label: "forward", ms: 560 },
  { key: "postprocess", label: "postprocess", ms: 180 },
];

export const SIM_TOTAL_MS = SIM_STAGE_MS.reduce((a, s) => a + s.ms, 0); // 980

/** The evaluation code's own `score_thr`. Nothing below this was exported. */
export const SCORE_FLOOR = 0.05;
/** The evaluation code's `max_dets`. Crowded frames stop here, not at the floor. */
export const MAX_DETS = 100;

export const DEFAULT_THRESHOLD = 0.5;
export const DEFAULT_OPACITY = 0.45;

/**
 * Display floor for a semantic entry's share, in percent.
 *
 * The live inference service reports shares to four decimals, so a class the segmentation
 * head touched with a handful of stray pixels comes back at e.g. 0.0046% with an empty
 * `polygons` array. `pct` renders one decimal, so such an entry reads "0.0%" beside an
 * invisible bar and the legend fills up with classes that are not visibly in the frame.
 *
 * This is a DISPLAY threshold and nothing else. The API response is unchanged, and
 * `organismShare` still sums every entry, so the "Organism pixels" total and the
 * Background remainder stay exact. The stored export never showed these because it
 * rounded shares to two decimals; the service keeps four so the contract's
 * "shares sum to <= 100.01" can be checked honestly.
 */
export const SHARE_DISPLAY_FLOOR = 0.01;

/**
 * The semantic entries worth giving a legend row and a colour band. Display only — see
 * SHARE_DISPLAY_FLOOR. Returns a new array; the input is never mutated.
 */
export function visibleShares(semantic) {
  if (!Array.isArray(semantic)) return [];
  return semantic.filter((s) => (Number(s?.share) || 0) >= SHARE_DISPLAY_FLOOR);
}

export function frameById(id) {
  return FRAMES.find((f) => f.id === id) ?? FRAMES[0];
}

/** Aspect ratio as a CSS-ready string, e.g. "480 / 270". Frames are not all 4:3. */
export function frameAspect(frame) {
  const w = frame?.width || MODEL_CANVAS.width;
  const h = frame?.height || MODEL_CANVAS.height;
  return `${w} / ${h}`;
}

/** Total share of the frame covered by predicted organism classes. */
export function organismShare(semantic) {
  if (!Array.isArray(semantic)) return 0;
  return semantic.reduce((a, s) => a + (Number(s.share) || 0), 0);
}

/** True when a frame hit the detector's per-frame cap, so its tail is truncated. */
export function hitDetectionCap(frame) {
  return Array.isArray(frame?.instances) && frame.instances.length >= MAX_DETS;
}
