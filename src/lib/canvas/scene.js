import { classColor } from "../../data/classes.js";
import { mix, rgba } from "./color.js";
import { mulberry } from "./prng.js";
import { shapePath } from "./shapes.js";

// Particle and seabed-ellipse counts were tuned at 480x360; scale them by area from there.
const REF_AREA = 480 * 360;
const REF_PARTICLES = 340;
const REF_ELLIPSES = 26;
const TAU = Math.PI * 2;

function drawRocks(ctx, W, H, rnd) {
  const n = 2 + Math.floor(rnd() * 2); // 2-3 masses
  for (let i = 0; i < n; i++) {
    const wk = W * (0.28 + rnd() * 0.14);
    const hk = H * (0.3 + rnd() * 0.18);
    const cx = W * ((i + 0.5) / n) + (rnd() - 0.5) * W * 0.1;
    const left = cx - wk / 2;
    const m = 8;
    ctx.beginPath();
    ctx.moveTo(left, H * 1.02);
    const top = [];
    for (let j = 0; j <= m; j++) {
      const u = j / m;
      const prof = Math.pow(Math.sin(Math.PI * u), 0.8);
      const py = H * 1.02 - (H * 0.02 + hk * prof * (0.75 + rnd() * 0.25));
      top.push([left + u * wk, py]);
    }
    top.forEach(([px, py]) => ctx.lineTo(px, py));
    ctx.lineTo(left + wk, H * 1.02);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, H - hk, 0, H);
    g.addColorStop(0, "#143444");
    g.addColorStop(1, "#071820");
    ctx.fillStyle = g;
    ctx.fill();
    ctx.beginPath();
    top.forEach(([px, py], j) => (j ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.lineWidth = Math.max(1, W * 0.002);
    ctx.strokeStyle = rgba("#3a6a80", 0.35);
    ctx.stroke();
  }
}

/**
 * Paint a synthetic deep-sea frame: water gradient, seabed (and rock masses for "rock"),
 * lamp glow, instance silhouettes, suspended particles and a vignette. Deterministic for a
 * given `frame.seed`. Counts scale with canvas area so the look is size independent.
 * Draws the background even when `instances` is empty or missing.
 * @param {CanvasRenderingContext2D} ctx Target 2D context.
 * @param {number} W Canvas width in pixels (e.g. 640).
 * @param {number} H Canvas height in pixels (e.g. 480).
 * @param {{seed:number, bg:"sediment"|"open"|"rock", instances?:Array<{cls:number, box:number[], shape?:string}>}} frame Frame data.
 * @returns {void}
 */
export function drawScene(ctx, W, H, frame) {
  if (!ctx || !frame || !(W > 0) || !(H > 0)) return;
  const seed = Number(frame.seed) || 0;
  const rnd = mulberry(seed);
  const scale = (W * H) / REF_AREA;
  const instances = Array.isArray(frame.instances) ? frame.instances : [];

  ctx.save();

  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "#0a2a38");
  g.addColorStop(0.55, "#07202c");
  g.addColorStop(1, "#05161f");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  if (frame.bg === "rock") drawRocks(ctx, W, H, rnd);

  if (frame.bg !== "open") {
    ctx.fillStyle = "#123040";
    ctx.beginPath();
    ctx.moveTo(0, H * 0.72);
    for (let i = 0; i <= 8; i++) ctx.lineTo((W * i) / 8, H * (0.7 + rnd() * 0.06));
    ctx.lineTo(W, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    ctx.fill();
    const ellipses = Math.max(1, Math.round(REF_ELLIPSES * scale));
    for (let i = 0; i < ellipses; i++) {
      const rx = W * (0.02 + rnd() * 0.05);
      ctx.fillStyle = rgba("#1c3c4c", 0.5 + rnd() * 0.4);
      ctx.beginPath();
      ctx.ellipse(rnd() * W, H * (0.74 + rnd() * 0.26), rx, rx * 0.5, 0, 0, TAU);
      ctx.fill();
    }
  }

  const lamp = ctx.createRadialGradient(W * 0.5, H * 0.1, 10, W * 0.5, H * 0.55, W * 0.72);
  lamp.addColorStop(0, "rgba(190,230,240,.17)");
  lamp.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = lamp;
  ctx.fillRect(0, 0, W, H);

  instances.forEach((inst) => {
    if (!inst || !Array.isArray(inst.box) || !inst.shape) return; // real frames carry no shape
    const color = classColor(inst.cls);
    const [bx, by, bw, bh] = inst.box;
    const x = bx * W;
    const y = by * H;
    const w = bw * W;
    const h = bh * H;
    // Same per-class seed the overlay uses, so masks match the drawn silhouette exactly.
    const shapeSeed = () => mulberry(seed + inst.cls * 13);

    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,.55)";
    ctx.shadowBlur = W * 0.015;
    ctx.shadowOffsetY = H * 0.008;
    shapePath(ctx, inst.shape, x, y, w, h, shapeSeed());
    const og = ctx.createLinearGradient(x, y, x, y + h);
    og.addColorStop(0, mix(color, "#dceaf0", 0.34));
    og.addColorStop(1, mix(color, "#06161f", 0.52));
    ctx.fillStyle = og;
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.lineWidth = Math.max(1, W * 0.0016);
    ctx.strokeStyle = rgba("#dff0f6", 0.22);
    shapePath(ctx, inst.shape, x, y, w, h, shapeSeed());
    ctx.stroke();
    ctx.restore();
  });

  const particles = Math.max(1, Math.round(REF_PARTICLES * scale));
  for (let i = 0; i < particles; i++) {
    const s = rnd() * W * 0.004 + W * 0.0008;
    ctx.fillStyle = `rgba(226,241,247,${0.04 + rnd() * 0.14})`;
    ctx.beginPath();
    ctx.arc(rnd() * W, rnd() * H, s, 0, TAU);
    ctx.fill();
  }

  const v = ctx.createRadialGradient(W * 0.5, H * 0.5, H * 0.3, W * 0.5, H * 0.5, H * 0.95);
  v.addColorStop(0, "rgba(0,0,0,0)");
  v.addColorStop(1, "rgba(2,9,14,.62)");
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);

  ctx.restore();
}
