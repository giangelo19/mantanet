/**
 * Canvas overlay guards.
 *
 * Protects the honesty invariant above all: the console must never draw an invented mask
 * silhouette over a real photograph. A procedural shape is honest over a procedural scene;
 * over a real exported frame it would show a mask the model never predicted.
 *
 * The data model these cases exercise (see src/data/frames.js):
 *   instances — detections: { cls, conf, box }, plus `shape` on SIMULATED frames only
 *   semantic  — segmentation: { cls, share, polygons? }, one entry per predicted CLASS
 *
 * There are no per-instance masks: the head is Semantic FPN, which labels pixels by class.
 *
 * Run with: npm run canvas-check
 */
import { drawOverlay } from "file:///c:/xampp/htdocs/mantanet/src/lib/canvas/overlay.js";

function mockCtx() {
  const calls = [];
  const rec = (n) => (...a) => calls.push([n, ...a]);
  return { calls, save: rec("save"), restore: rec("restore"), beginPath: rec("beginPath"),
    moveTo: rec("moveTo"), lineTo: rec("lineTo"), closePath: rec("closePath"), fill: rec("fill"),
    stroke: rec("stroke"), strokeRect: rec("strokeRect"), fillRect: rec("fillRect"),
    fillText: rec("fillText"), measureText: () => ({ width: 40 }), setTransform: rec("setTransform"),
    translate: rec("translate"), rotate: rec("rotate"), scale: rec("scale"), quadraticCurveTo: rec("q"),
    bezierCurveTo: rec("b"), arc: rec("arc"), ellipse: rec("ellipse"), clip: rec("clip"),
    createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }) };
}
const count = (c, n) => c.calls.filter((x) => x[0] === n).length;

const opts = { showMasks: true, showBoxes: true, showLabels: true, opacity: 0.45, hot: null, mode: "combined" };
const poly = [[0.2, 0.5], [0.3, 0.48], [0.38, 0.55], [0.3, 0.66], [0.21, 0.62]];
const poly2 = [[0.6, 0.3], [0.7, 0.32], [0.68, 0.45], [0.58, 0.4]];
const box = [0.2, 0.48, 0.18, 0.18];
const det = (extra = {}) => ({ cls: 14, conf: 0.9, box, _i: 0, ...extra });

/** [name, frame, opts override, expected fill calls, expected strokeRect calls] */
const cases = [
  ["real frame + semantic polygon -> mask drawn",
    { synthetic: false, instances: [det()], semantic: [{ cls: 14, share: 5, polygons: [poly] }] }, {}, 1, 1],

  ["real frame + TWO polygons in one class -> both filled",
    { synthetic: false, instances: [det()], semantic: [{ cls: 14, share: 8, polygons: [poly, poly2] }] }, {}, 2, 1],

  ["real frame + instance shape, no semantic -> NO mask (never invent)",
    { synthetic: false, instances: [det({ shape: "cucumber" })], semantic: [] }, {}, 0, 1],

  ["real frame + neither -> NO mask",
    { synthetic: false, instances: [det()], semantic: [] }, {}, 0, 1],

  ["simulated frame + shape -> mask drawn procedurally",
    { synthetic: true, seed: 1, bg: "sediment", instances: [det({ shape: "cucumber" })] }, {}, 1, 1],

  ["rounded 1.0001 coords accepted (exporter rounding)",
    { synthetic: false, instances: [det()],
      semantic: [{ cls: 14, share: 5, polygons: [[[0.2, 0.5], [1.0001, 0.48], [0.38, 1.0002], [0.3, 0.66]]] }] }, {}, 1, 1],

  ["pixel coords rejected, and shape is NOT substituted",
    { synthetic: false, instances: [det({ shape: "cucumber" })],
      semantic: [{ cls: 14, share: 5, polygons: [[[180, 240], [200, 250], [220, 300]]] }] }, {}, 0, 1],

  ["one bad polygon among good ones -> only the bad one is skipped",
    { synthetic: false, instances: [det()],
      semantic: [{ cls: 14, share: 5, polygons: [poly, [[0.1, 0.1], [0.2, 0.2]], poly2] }] }, {}, 2, 1],

  ["mode=detection hides masks",
    { synthetic: false, instances: [det()], semantic: [{ cls: 14, share: 5, polygons: [poly] }] },
    { mode: "detection" }, 0, 1],

  ["mode=segmentation hides boxes",
    { synthetic: false, instances: [det()], semantic: [{ cls: 14, share: 5, polygons: [poly] }] },
    { mode: "segmentation" }, 1, 0],

  ["showMasks=false hides masks",
    { synthetic: false, instances: [det()], semantic: [{ cls: 14, share: 5, polygons: [poly] }] },
    { showMasks: false }, 0, 1],

  ["hot isolation on a real frame still draws the class mask",
    { synthetic: false, instances: [det(), { cls: 6, conf: 0.5, box: [0.6, 0.2, 0.2, 0.2], _i: 1 }],
      semantic: [{ cls: 14, share: 5, polygons: [poly] }] }, { hot: 1 }, 1, 2],
];

let fails = 0;
for (const [name, frameIn, over, wantFills, wantBoxes] of cases) {
  const ctx = mockCtx();
  const frame = { id: "T", seed: 1, bg: "sediment", width: 480, height: 360, ...frameIn };
  try {
    drawOverlay(ctx, 960, 720, frame, { ...opts, ...over });
  } catch (e) {
    console.log(`FAIL  ${name} -> threw ${e.message}`); fails++; continue;
  }
  const fills = count(ctx, "fill");
  const boxes = count(ctx, "strokeRect");
  const saves = count(ctx, "save");
  const restores = count(ctx, "restore");
  const nan = ctx.calls.some((c) => c.slice(1).some((v) => typeof v === "number" && Number.isNaN(v)));
  const ok = fills === wantFills && boxes === wantBoxes && saves === restores && !nan;
  console.log(`${ok ? "ok  " : "FAIL"}  ${name}  fills=${fills}/${wantFills} boxes=${boxes}/${wantBoxes} save-restore=${saves}/${restores}${nan ? " NaN!" : ""}`);
  if (!ok) fails++;
}

console.log(fails === 0 ? "\nALL PASS" : `\n${fails} FAILURE(S)`);
process.exit(fails ? 1 : 0);
