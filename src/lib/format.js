/** Small display helpers. Keep formatting out of components. */

export const DASH = "\u2014"; // em dash, for "the thesis does not tabulate this"

/** A metric value, or an em dash when the thesis does not report it. */
export function metric(v, digits = 2) {
  if (v === null || v === undefined || !Number.isFinite(v)) return DASH;
  return v.toFixed(digits);
}

/** A detection score, three decimals, matching the prototype's instance table. */
export function score(v) {
  return Number.isFinite(v) ? v.toFixed(3) : DASH;
}

/** A score for an overlay label, two decimals. */
export function scoreShort(v) {
  return Number.isFinite(v) ? v.toFixed(2) : DASH;
}

/** A percentage with one decimal, e.g. "5.8%". */
export function pct(v, digits = 1) {
  return Number.isFinite(v) ? `${v.toFixed(digits)}%` : DASH;
}

/** Thousands separators, e.g. 8151 -> "8,151". */
export function count(v) {
  return Number.isFinite(v) ? v.toLocaleString("en-US") : DASH;
}

/**
 * Fractional box -> pixel box on a given canvas size.
 * @param {number[]} box [x, y, w, h] as fractions
 * @returns {{x:number,y:number,w:number,h:number}} rounded pixels
 */
export function boxToPixels(box, width, height) {
  const [x, y, w, h] = box;
  return {
    x: Math.round(x * width),
    y: Math.round(y * height),
    w: Math.round(w * width),
    h: Math.round(h * height),
  };
}

/** "82, 180, 149, 83" for the instance table. */
export function boxLabel(box, width, height) {
  const p = boxToPixels(box, width, height);
  return `${p.x}, ${p.y}, ${p.w}, ${p.h}`;
}

/** Signed delta, e.g. +1.30 / -0.03. Used in the ablation tables. */
export function delta(v, digits = 2) {
  if (!Number.isFinite(v)) return DASH;
  const s = v.toFixed(digits);
  return v > 0 ? `+${s}` : s;
}
