/**
 * Seeded pseudo-random number generator.
 */

/**
 * mulberry32. Returns a function that yields deterministic floats in [0, 1).
 * @param {number} seed Integer seed (coerced to a 32-bit int).
 * @returns {() => number}
 */
export function mulberry(seed) {
  let a = seed | 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
