/**
 * API contract guards.
 *
 * These protect the chain between the inference service and the browser:
 *
 *   inference/app.py  ->  api/predict.js  ->  src/lib/api.js  ->  Console
 *
 * The specific regression this exists for: the upload branch of api/predict.js once built
 * its envelope from `data.instances` alone, silently dropping `semantic` and `size`. The
 * result rendered boxes with no segmentation mask and the wrong aspect ratio, with no
 * error anywhere. A shape mismatch in this chain is invisible at runtime, so it is tested.
 *
 * Run with: npm run api-check
 */
import { envelope, lookup, listFrames } from "../api/_lib/store.js";

let fails = 0;
const check = (name, cond, detail = "") => {
  console.log(`${cond ? "ok  " : "FAIL"}  ${name}${cond ? "" : `  ${detail}`}`);
  if (!cond) fails++;
};

// --- The envelope must carry every layer the console renders from -----------------
const instances = [{ cls: 14, conf: 0.94, box: [0.17, 0.5, 0.31, 0.23] }];
const semantic = [{ cls: 14, share: 5.8, polygons: [[[0.18, 0.51], [0.22, 0.5], [0.27, 0.53]]] }];
const size = { width: 480, height: 270 };

const env = envelope(null, instances, { simulated: false, source: "model", semantic, size });

check("envelope keeps instances", env.instances?.length === 1);
check("envelope keeps semantic", env.semantic?.length === 1, `got ${JSON.stringify(env.semantic)}`);
check("envelope keeps polygons", env.semantic?.[0]?.polygons?.length === 1);
check("envelope keeps native size", env.size?.width === 480 && env.size?.height === 270, `got ${JSON.stringify(env.size)}`);
check("envelope marks source", env.source === "model");
check("a real model result is not flagged simulated", env.simulated === false);
check("no notice on a real result", env.notice === null);

// Omitting the optional layers must not produce `undefined` fields the UI would read.
const bare = envelope("SIM-01", instances, { simulated: true, source: "stored" });
check("a simulated result is still labelled as such", bare.simulated === true);
check("semantic defaults to an array, not undefined", Array.isArray(bare.semantic), `got ${typeof bare.semantic}`);
check("size defaults to null, not undefined", bare.size === null, `got ${bare.size}`);
check("a simulated result carries a notice", typeof bare.notice === "string");

// --- Stored frames must expose the same shape as the service -----------------------
// Take the id from the listing: frame ids change whenever the export is regenerated.
const firstId = listFrames()[0]?.id;
check("at least one frame is listed", !!firstId, "no frames");
const hit = lookup(firstId);
check("lookup returns instances", Array.isArray(hit?.instances) && hit.instances.length > 0);
check("lookup returns semantic", Array.isArray(hit?.semantic));
check("lookup returns native size", Number.isFinite(hit?.size?.width) && Number.isFinite(hit?.size?.height));
check("unknown frame id returns null", lookup("NOPE-99") === null);

// --- Every stored frame must be renderable ----------------------------------------
const frames = listFrames();
check("frames are listed", frames.length >= 1);
for (const f of frames) {
  const l = lookup(f.id);
  const boxesOk = l.instances.every(
    (i) => Array.isArray(i.box) && i.box.length === 4 && i.box.every((v) => v >= 0 && v <= 1.001)
  );
  const idsOk = l.instances.every((i) => Number.isInteger(i.cls) && i.cls >= 1 && i.cls <= 20);
  const sortedOk = l.instances.every((i, n, a) => n === 0 || a[n - 1].conf >= i.conf);
  const shareOk = l.semantic.reduce((a, s) => a + s.share, 0) <= 100.01;
  check(`${f.id}: boxes are fractions`, boxesOk);
  check(`${f.id}: class ids in 1-20`, idsOk);
  check(`${f.id}: instances sorted by score`, sortedOk);
  check(`${f.id}: semantic shares sum <= 100`, shareOk);
  check(`${f.id}: native size present`, Number.isFinite(f.width) && Number.isFinite(f.height));
}

console.log(fails === 0 ? "\nALL PASS" : `\n${fails} FAILURE(S)`);
process.exit(fails ? 1 : 0);
