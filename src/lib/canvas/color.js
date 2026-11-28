/**
 * Tiny colour helpers for the canvas renderers. Pure functions, no state.
 */

/**
 * Parse a hex colour into an [r, g, b] array of 0-255 integers.
 * Accepts "#rrggbb", "rrggbb", "#rgb" and "rgb". Anything unparseable yields [0, 0, 0].
 * @param {string} h Hex colour string.
 * @returns {[number, number, number]}
 */
export function hex2rgb(h) {
  if (typeof h !== "string") return [0, 0, 0];
  let s = h.trim();
  if (s[0] === "#") s = s.slice(1);
  if (/^[0-9a-fA-F]{3}$/.test(s)) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
  if (!/^[0-9a-fA-F]{6}$/.test(s)) return [0, 0, 0];
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
}

/**
 * Linearly blend two hex colours.
 * @param {string} h1 Start colour (t = 0).
 * @param {string} h2 End colour (t = 1).
 * @param {number} t Blend factor, normally 0-1.
 * @returns {string} A CSS "rgb(r,g,b)" string.
 */
export function mix(h1, h2, t) {
  const a = hex2rgb(h1);
  const b = hex2rgb(h2);
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(",")})`;
}

/**
 * Hex colour plus alpha as a CSS rgba() string.
 * @param {string} h Hex colour.
 * @param {number} a Alpha, 0-1.
 * @returns {string}
 */
export function rgba(h, a) {
  const [r, g, b] = hex2rgb(h);
  return `rgba(${r},${g},${b},${a})`;
}
