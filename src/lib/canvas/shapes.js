/**
 * Procedural silhouettes for the synthetic demo frames. Each builder only constructs a
 * canvas path; the caller fills and/or strokes it. Randomness comes solely from the `rnd`
 * function passed in, so the same seed always produces the same outline.
 */

const TAU = Math.PI * 2;

/** Names of every shape `shapePath` understands. Unknown names fall back to "blob". */
export const SHAPES = [
  "fish",
  "star",
  "fan",
  "anemone",
  "blob",
  "cucumber",
  "jelly",
  "shrimp",
  "crab",
  "lattice",
  "worm",
];

function cucumber(ctx, x, y, w, h, rnd) {
  const phase = rnd() * TAU;
  const dir = rnd() < 0.5 ? -1 : 1;
  const N = 28;
  const cy = y + h / 2;
  const th = h * 0.34;
  const bend = h * 0.14;
  const pt = (t, side) => {
    const prof = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(2 * t - 1), 3)), 1 / 3);
    const wob = 1 + 0.05 * Math.sin(t * 13 + phase);
    const yc = cy + dir * bend * (1 - 2 * Math.sin(Math.PI * t));
    return [x + w * t, yc + side * th * prof * wob];
  };
  for (let i = 0; i <= N; i++) {
    const [px, py] = pt(i / N, -1);
    i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  }
  for (let i = N; i >= 0; i--) {
    const [px, py] = pt(i / N, 1);
    ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function jelly(ctx, x, y, w, h, rnd) {
  const n = 4 + Math.floor(rnd() * 3); // 4-6 strands
  const rimY = y + h * 0.45;
  ctx.moveTo(x + w * 0.04, rimY);
  ctx.bezierCurveTo(x + w * 0.02, y - h * 0.15, x + w * 0.98, y - h * 0.15, x + w * 0.96, rimY);
  for (let k = n - 1; k >= 0; k--) {
    const sx = x + w * (0.16 + (0.68 * k) / (n - 1));
    const hw = w * 0.03;
    const wob = (rnd() - 0.5) * w * 0.06;
    const tipX = sx + wob;
    const tipY = y + h * (0.88 + rnd() * 0.12);
    ctx.lineTo(sx + hw, rimY + h * 0.02);
    ctx.quadraticCurveTo(sx + hw + wob * 1.5, y + h * 0.7, tipX, tipY);
    ctx.quadraticCurveTo(sx - hw + wob * 0.5, y + h * 0.7, sx - hw, rimY + h * 0.02);
  }
  ctx.closePath();
}

function shrimp(ctx, x, y, w, h, rnd) {
  const phase = rnd() * TAU;
  const N = 24;
  const pt = (t, side) => {
    const px = x + w * (0.1 + 0.8 * t);
    const py = y + h * (0.62 - 0.3 * Math.sin(Math.PI * t * 0.9));
    const th = h * (0.2 * Math.pow(1 - t, 0.8) + 0.04) * (1 + 0.06 * Math.sin(t * 22 + phase));
    return [px, py + side * th];
  };
  for (let i = 0; i <= N; i++) {
    const [px, py] = pt(i / N, -1);
    i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  }
  for (let i = N; i >= 0; i--) {
    const [px, py] = pt(i / N, 1);
    ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function crab(ctx, x, y, w, h, rnd) {
  const cx = x + w / 2;
  const cy = y + h * 0.45;
  const rxc = w * 0.3;
  const ryc = h * 0.28;
  const D = Math.PI / 180;
  const pt = (deg, side) => [cx + side * Math.cos(deg * D) * rxc, cy + Math.sin(deg * D) * ryc];
  const arc = (a0, a1, side) => {
    const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / 12));
    for (let i = 1; i <= n; i++) {
      const [px, py] = pt(a0 + ((a1 - a0) * i) / n, side);
      ctx.lineTo(px, py);
    }
  };
  const leg = (deg, side, k) => {
    const [bx, by] = pt(deg, side);
    const ex = bx + side * w * 0.1 * k;
    const ey = by - h * 0.1 * k;
    ctx.lineTo(ex, ey);
    ctx.lineTo(bx + side * w * 0.17 * k, by + h * 0.18 * k);
    ctx.lineTo(ex - side * w * 0.02, ey + h * 0.07);
  };
  const anchors = [-35, 5, 45];
  const ks = anchors.map(() => 0.9 + rnd() * 0.1);
  const [sx, sy] = pt(-90, 1);
  ctx.moveTo(sx, sy);
  let cur = -90;
  anchors.forEach((a, i) => {
    arc(cur, a - 7, 1);
    leg(a, 1, ks[i]);
    cur = a + 7;
    ctx.lineTo(...pt(cur, 1));
  });
  arc(cur, 90, 1);
  cur = 90;
  for (let i = anchors.length - 1; i >= 0; i--) {
    const a = anchors[i];
    arc(cur, a + 7, -1);
    leg(a, -1, ks[i]);
    cur = a - 7;
    ctx.lineTo(...pt(cur, -1));
  }
  arc(cur, -90, -1);
  ctx.closePath();
}

function lattice(ctx, x, y, w, h) {
  // A seabed lander: an upright frame on splayed legs.
  //
  // The previous version drew two corner-to-corner diagonals inside a hollow rectangle,
  // which is precisely the glyph browsers use for a broken image. On screen it read as a
  // failed asset rather than as equipment. Bracing is now vertical and horizontal, and
  // the legs splay outward, so the silhouette is unmistakably a built object.
  const t = Math.min(w, h) * 0.085;        // member thickness
  const bodyH = h * 0.72;                  // frame height; the rest is legs
  const x0 = x;
  const x1 = x + w;
  const y0 = y;
  const y1 = y + bodyH;
  const cx = x + w / 2;

  // Outer frame, clockwise.
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y0);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x0, y1);
  ctx.closePath();

  // Window, counter-clockwise: a hole under the non-zero fill rule.
  ctx.moveTo(x0 + t, y0 + t);
  ctx.lineTo(x0 + t, y1 - t);
  ctx.lineTo(x1 - t, y1 - t);
  ctx.lineTo(x1 - t, y0 + t);
  ctx.closePath();

  // Centre post, clockwise so it fills inside the window.
  ctx.moveTo(cx - t / 2, y0 + t);
  ctx.lineTo(cx + t / 2, y0 + t);
  ctx.lineTo(cx + t / 2, y1 - t);
  ctx.lineTo(cx - t / 2, y1 - t);
  ctx.closePath();

  // Horizontal cross rail at mid height.
  const ry = y0 + bodyH * 0.52;
  ctx.moveTo(x0 + t, ry - t / 2);
  ctx.lineTo(x1 - t, ry - t / 2);
  ctx.lineTo(x1 - t, ry + t / 2);
  ctx.lineTo(x0 + t, ry + t / 2);
  ctx.closePath();

  // Two legs, splayed outward to the sediment.
  const footY = y + h;
  const spread = w * 0.12;
  for (const side of [-1, 1]) {
    const topX = cx + side * (w * 0.3);
    const botX = topX + side * spread;
    ctx.moveTo(topX - t / 2, y1);
    ctx.lineTo(topX + t / 2, y1);
    ctx.lineTo(botX + t / 2, footY);
    ctx.lineTo(botX - t / 2, footY);
    ctx.closePath();
  }
}

function worm(ctx, x, y, w, h, rnd) {
  const u = 2 + (rnd() > 0.5 ? 1 : 0); // 2-3 undulations
  const phase = rnd() * Math.PI;
  const cy = y + h / 2;
  const amp = h * 0.34;
  const N = 48;
  const pt = (t, side) => {
    const px = x + w * t;
    const a = TAU * u * t + phase;
    const py = cy + amp * Math.sin(a);
    const dy = ((amp * Math.cos(a) * TAU * u) / w) || 0;
    const len = Math.hypot(dy, 1);
    const th = h * 0.075 * (0.35 + 0.65 * Math.pow(Math.sin(Math.PI * t), 0.6));
    return [px + (side * th * -dy) / len, py + (side * th * 1) / len];
  };
  for (let i = 0; i <= N; i++) {
    const [px, py] = pt(i / N, -1);
    i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  }
  for (let i = N; i >= 0; i--) {
    const [px, py] = pt(i / N, 1);
    ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/**
 * Build a closed canvas path for a named silhouette inside a box. Does NOT fill or stroke.
 * Calls ctx.beginPath() first. Deterministic for a given `rnd` sequence.
 * @param {CanvasRenderingContext2D} ctx Target 2D context.
 * @param {string} shape One of SHAPES; unknown names draw as "blob".
 * @param {number} x Box left, in pixels.
 * @param {number} y Box top, in pixels.
 * @param {number} w Box width, in pixels.
 * @param {number} h Box height, in pixels.
 * @param {() => number} [rnd] Random source returning [0,1), e.g. mulberry(seed). Defaults to a constant 0.5.
 * @returns {void}
 */
export function shapePath(ctx, shape, x, y, w, h, rnd) {
  const r = typeof rnd === "function" ? rnd : () => 0.5;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const rx = w / 2;
  const ry = h / 2;
  ctx.beginPath();

  if (shape === "fish") {
    ctx.moveTo(x + w * 0.08, cy);
    ctx.quadraticCurveTo(x + w * 0.3, y + h * 0.04, x + w * 0.68, y + h * 0.26);
    ctx.quadraticCurveTo(x + w * 0.86, y + h * 0.4, x + w, cy - h * 0.02);
    ctx.lineTo(x + w * 0.84, y + h * 0.62);
    ctx.quadraticCurveTo(x + w * 0.6, y + h, x + w * 0.26, y + h * 0.78);
    ctx.quadraticCurveTo(x + w * 0.1, y + h * 0.66, x + w * 0.08, cy);
    ctx.closePath();
    return;
  }
  if (shape === "star") {
    const arms = 5;
    const rot = r() * Math.PI;
    for (let i = 0; i < arms; i++) {
      const a0 = rot + (i * 2 * Math.PI) / arms;
      const a1 = a0 + Math.PI / arms;
      const tipX = cx + Math.cos(a0) * rx;
      const tipY = cy + Math.sin(a0) * ry;
      const vX = cx + Math.cos(a1) * rx * 0.33;
      const vY = cy + Math.sin(a1) * ry * 0.33;
      if (i === 0) ctx.moveTo(tipX, tipY);
      else
        ctx.quadraticCurveTo(
          cx + Math.cos(a0 - Math.PI / arms) * rx * 0.4,
          cy + Math.sin(a0 - Math.PI / arms) * ry * 0.4,
          tipX,
          tipY,
        );
      ctx.lineTo(vX, vY);
    }
    ctx.closePath();
    return;
  }
  if (shape === "fan") {
    ctx.moveTo(cx, y + h);
    ctx.lineTo(cx - w * 0.06, y + h * 0.62);
    ctx.quadraticCurveTo(x, y + h * 0.3, cx - w * 0.22, y + h * 0.02);
    ctx.quadraticCurveTo(cx, y - h * 0.06, cx + w * 0.22, y + h * 0.02);
    ctx.quadraticCurveTo(x + w, y + h * 0.3, cx + w * 0.06, y + h * 0.62);
    ctx.closePath();
    return;
  }
  if (shape === "cucumber") return cucumber(ctx, x, y, w, h, r);
  if (shape === "jelly") return jelly(ctx, x, y, w, h, r);
  if (shape === "shrimp") return shrimp(ctx, x, y, w, h, r);
  if (shape === "crab") return crab(ctx, x, y, w, h, r);
  if (shape === "lattice") return lattice(ctx, x, y, w, h);
  if (shape === "worm") return worm(ctx, x, y, w, h, r);

  // "anemone" and the default blob.
  const pts = shape === "anemone" ? 16 : 11;
  const amp = shape === "anemone" ? 0.3 : 0.16;
  const phase = r() * 6.28;
  for (let i = 0; i <= pts; i++) {
    const a = (i / pts) * Math.PI * 2;
    const k = 1 + Math.sin(a * 3 + phase) * amp * 0.6 + Math.sin(a * 5 + phase * 2) * amp * 0.4;
    const px = cx + Math.cos(a) * rx * k;
    const py = cy + Math.sin(a) * ry * k;
    i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  }
  ctx.closePath();
}
