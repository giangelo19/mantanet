import { classColor, classLabel } from "../../data/classes.js";
import { rgba } from "./color.js";
import { mulberry } from "./prng.js";
import { shapePath } from "./shapes.js";

let warnedPolygonRange = false;

/**
 * Decide whether a single polygon (one entry of a `semantic[].polygons` array) is usable. Valid means: an array of 3 or more
 * `[x, y]` pairs of finite numbers, all within 0-1 (fractions of the frame). Out-of-range
 * values are NOT clamped: they mean the exporter emitted pixels, so the polygon is rejected
 * and a single console warning is emitted per module load.
 * @param {unknown} polygon Candidate polygon.
 * @returns {boolean} True when the polygon can be drawn.
 */
/**
 * Tolerance on the 0-1 range. An exporter that rounds to 4 decimals can legitimately emit
 * 1.0001, and rejecting that would discard a perfectly good mask. Pixel coordinates are
 * orders of magnitude outside this, so the check still catches the failure it is for.
 */
const FRACTION_EPS = 0.005;

function isValidPolygon(polygon) {
  if (!Array.isArray(polygon) || polygon.length < 3) return false;
  let outOfRange = false;
  for (const p of polygon) {
    if (!Array.isArray(p) || p.length !== 2) return false;
    const [x, y] = p;
    if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) return false;
    const lo = -FRACTION_EPS;
    const hi = 1 + FRACTION_EPS;
    if (x < lo || x > hi || y < lo || y > hi) outOfRange = true;
  }
  if (outOfRange) {
    if (!warnedPolygonRange) {
      warnedPolygonRange = true;
      console.warn("[overlay] polygon coordinates outside 0-1; expected fractions of the frame, got pixels?");
    }
    return false;
  }
  return true;
}

/**
 * Build a closed path from a polygon of fractional `[x, y]` points. Does not fill or stroke.
 * Callers should validate first; points are scaled by `W` and `H` as given.
 * @param {CanvasRenderingContext2D} ctx Target 2D context.
 * @param {Array<[number, number]>} polygon Points as fractions of the frame, origin top-left.
 * @param {number} W Canvas width in pixels.
 * @param {number} H Canvas height in pixels.
 * @returns {void}
 */
/**
 * Do these label bounds overlap any already-placed label?
 * A small gutter keeps adjacent tags from touching.
 * @returns {boolean}
 */
function overlapsDrawn(placed, x, y, w, h, gutter = 2) {
  for (const r of placed) {
    if (
      x < r.x + r.w + gutter &&
      x + w + gutter > r.x &&
      y < r.y + r.h + gutter &&
      y + h + gutter > r.y
    ) {
      return true;
    }
  }
  return false;
}

export function polygonPath(ctx, polygon, W, H) {
  ctx.beginPath();
  polygon.forEach(([x, y], i) => {
    if (i === 0) ctx.moveTo(x * W, y * H);
    else ctx.lineTo(x * W, y * H);
  });
  ctx.closePath();
}

/**
 * Draw the two prediction layers over an already-painted frame.
 *
 * Box layer (detection): `frame.instances`, each `{cls, conf, box}`, stroked in the class
 * colour with a `class conf` tag. Hidden when `mode` is "segmentation".
 *
 * Mask layer (segmentation): one class label per pixel, so masks are per CLASS, not per
 * instance. Hidden when `mode` is "detection". Source, in order:
 *   1. `frame.semantic[].polygons` (real output): every valid polygon of every class is
 *      filled in that class's colour at `opacity`. Invalid polygons are skipped singly.
 *   2. else, on a simulated frame (`synthetic !== false`): `shapePath` per instance from
 *      `inst.shape`.
 *   3. else no mask is drawn. A silhouette is never invented over a real frame.
 *
 * Hover isolation (`hot` is an instance `_i`): boxes of other instances dim to 0.4. Simulated
 * per-instance masks dim to 0.45x. Real per-class masks are NOT dimmed: there is no
 * per-instance mask to isolate, and dimming a whole class would misrepresent the output.
 * @param {CanvasRenderingContext2D} ctx Target 2D context.
 * @param {number} W Canvas width in pixels.
 * @param {number} H Canvas height in pixels.
 * @param {{seed?:number, synthetic?:boolean,
 *   instances?:Array<{cls:number, conf:number, box:number[], shape?:string, _i?:number}>,
 *   semantic?:Array<{cls:number, share:number, polygons?:Array<Array<[number,number]>>}>}} frame
 *   Frame data. Instances may carry `_i`, their index in the unfiltered list.
 * @param {{showMasks?:boolean, showBoxes?:boolean, showLabels?:boolean, opacity?:number,
 *   hot?:number|null, mode?:"combined"|"detection"|"segmentation"}} opts Display options.
 * @returns {void}
 */
export function drawOverlay(ctx, W, H, frame, opts) {
  if (!ctx || !frame || !(W > 0) || !(H > 0)) return;
  const instances = Array.isArray(frame.instances) ? frame.instances : [];
  const semantic = Array.isArray(frame.semantic) ? frame.semantic : [];
  const { showMasks, showBoxes, showLabels, opacity = 0.45, hot = null, mode = "combined" } = opts || {};
  const seed = Number(frame.seed) || 0;
  const idOf = (inst, i) => (inst._i != null ? inst._i : i);
  const lineW = Math.max(1.4, W * 0.0026);

  if (showMasks && mode !== "detection") {
    const hasPolygons = semantic.some((s) => s && Array.isArray(s.polygons) && s.polygons.length > 0);
    if (hasPolygons) {
      // Real segmentation output: per class, no hover dimming.
      semantic.forEach((s) => {
        if (!s || !Array.isArray(s.polygons)) return;
        const color = classColor(s.cls);
        s.polygons.forEach((poly) => {
          if (!isValidPolygon(poly)) return;
          ctx.save();
          polygonPath(ctx, poly, W, H);
          ctx.fillStyle = rgba(color, opacity);
          ctx.fill();
          ctx.lineWidth = lineW;
          ctx.strokeStyle = rgba(color, 0.95);
          ctx.stroke();
          ctx.restore();
        });
      });
    } else if (frame.synthetic !== false) {
      // Simulated frame: per-instance procedural silhouettes.
      instances.forEach((inst, i) => {
        if (!inst || !Array.isArray(inst.box) || !inst.shape) return;
        const color = classColor(inst.cls);
        const [bx, by, bw, bh] = inst.box;
        const dim = hot != null && hot !== idOf(inst, i);
        ctx.save();
        shapePath(ctx, inst.shape, bx * W, by * H, bw * W, bh * H, mulberry(seed + inst.cls * 13));
        ctx.fillStyle = rgba(color, opacity * (dim ? 0.45 : 1));
        ctx.fill();
        ctx.lineWidth = lineW;
        ctx.strokeStyle = rgba(color, 0.95);
        ctx.stroke();
        ctx.restore();
      });
    }
    // Real frame without polygons: no mask data, draw none.
  }

  // Labels placed so far this draw, used to avoid stacking them.
  const placed = [];
  if (showBoxes && mode !== "segmentation") {
    instances.forEach((inst, i) => {
      if (!inst || !Array.isArray(inst.box)) return;
      const color = classColor(inst.cls);
      const [bx, by, bw, bh] = inst.box;
      const x = bx * W;
      const y = by * H;
      const w = bw * W;
      const h = bh * H;
      const isHot = hot != null && hot === idOf(inst, i);
      const dim = hot != null && !isHot;
      ctx.save();
      ctx.globalAlpha = dim ? 0.4 : 1;
      ctx.lineWidth = Math.max(2, W * (isHot ? 0.005 : 0.0033));
      ctx.strokeStyle = color;
      ctx.strokeRect(x, y, w, h);
      if (showLabels) {
        const label = `${classLabel(inst.cls)} ${Number(inst.conf).toFixed(2)}`;
        const fs = Math.max(11, W * 0.023);
        ctx.font = `500 ${fs}px "IBM Plex Mono", monospace`;
        const tagW = ctx.measureText(label).width + fs * 0.7;
        const tagH = fs * 1.5;

        // Try above the box, then below, then inside the top. A crowded frame (JODD-01
        // has ten detections) otherwise stacks eight tags over each other and none of
        // them can be read.
        const candidates = [y - tagH - 2, y + h + 2, y + 2];
        const lx = Math.min(Math.max(0, x), Math.max(0, W - tagW));
        let ly = null;
        for (const c of candidates) {
          const cy = Math.min(Math.max(0, c), Math.max(0, H - tagH));
          if (!overlapsDrawn(placed, lx, cy, tagW, tagH)) {
            ly = cy;
            break;
          }
        }

        // Still colliding: drop this label rather than add to the pile. Instances arrive
        // sorted by score, so the labels that survive are the confident ones, and the
        // box and mask still identify the object.
        if (ly !== null) {
          placed.push({ x: lx, y: ly, w: tagW, h: tagH });
          ctx.fillStyle = color;
          ctx.fillRect(lx, ly, tagW, tagH);
          ctx.fillStyle = "#06131b";
          ctx.fillText(label, lx + fs * 0.35, ly + fs * 1.08);
        }
      }
      ctx.restore();
    });
  }
}

/**
 * Fill the canvas with #04101a and draw an image centred, scaled to fit with its aspect
 * ratio preserved (letterboxed).
 * @param {CanvasRenderingContext2D} ctx Target 2D context.
 * @param {number} W Canvas width in pixels.
 * @param {number} H Canvas height in pixels.
 * @param {HTMLImageElement} img Loaded image.
 * @returns {void}
 */
export function drawImageLetterboxed(ctx, W, H, img) {
  if (!ctx || !img || !(W > 0) || !(H > 0)) return;
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!(iw > 0) || !(ih > 0)) return;
  ctx.save();
  ctx.fillStyle = "#04101a";
  ctx.fillRect(0, 0, W, H);
  const s = Math.min(W / iw, H / ih);
  const dw = iw * s;
  const dh = ih * s;
  ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
  ctx.restore();
}
