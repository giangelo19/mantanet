/**
 * The upload path, end to end, against a live inference service.
 *
 * `interact.mjs` drives the console but can only assert that an upload FAILS politely,
 * because it runs with no service attached. This covers the other half: an upload that
 * succeeds, through the whole chain — browser, /api/predict, and whatever
 * MANTANET_INFERENCE_URL points at, normally an SSH forward to the GPU box.
 *
 * The trick that makes it an assertion rather than a smoke test: it uploads one of the
 * STORED JODD frames, so the correct answer is already in src/data/predictions.json. Any
 * drift between the live service and the export shows up as a numeric mismatch, and the
 * display checks catch the geometry bugs that no numeric check can see.
 *
 * Expected values are imported from src/data/, never written here (project rule). That
 * import works in plain Node only because frames.js declares `with { type: "json" }`.
 *
 * Needs, in three terminals:
 *     npm run dev:api      MANTANET_INFERENCE_URL set, e.g. via .env.local
 *     npm run dev          the UI on 5173
 *     ssh -L 8001:<container-ip>:8001 <user>@<box>
 *
 * SKIPS (exit 0) when the UI or the API is not running, or no service is configured:
 * nobody without GPU access should see this fail. It FAILS when a service IS configured
 * but does not answer, because that is a broken tunnel and worth knowing about.
 *
 * Run: node scripts/upload-check.mjs [FRAME-ID]     (default JODD-07, the 16:9 one)
 */
import puppeteer from "puppeteer-core";
import { readFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FRAMES, visibleShares, SHARE_DISPLAY_FLOOR, DEFAULT_THRESHOLD } from "../src/data/frames.js";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const BASE = process.env.SHOOT_BASE || "http://localhost:5173";
const OUT = process.env.SHOOT_OUT || join(tmpdir(), "mantanet-shots");
mkdirSync(OUT, { recursive: true });

// Default to a 16:9 frame. A 4:3 one cannot catch the canvas taking the selected frame's
// aspect ratio instead of the upload's, because the two would agree.
const WANT_ID = process.argv[2] || "JODD-07";
const want = FRAMES.find((f) => f.id === WANT_ID);
if (!want) {
  console.log(`No such frame: ${WANT_ID}. Have: ${FRAMES.map((f) => f.id).join(", ")}`);
  process.exit(1);
}
const FILE = join(process.cwd(), "public", "frames", want.image.replace(/^\/frames\//, ""));

let fails = 0;
const check = (name, cond, detail = "") => {
  console.log(`${cond ? "ok  " : "FAIL"}  ${name}${cond ? "" : "   " + detail}`);
  if (!cond) fails++;
};
const skip = (why) => {
  console.log(`\nSKIPPED  ${why}`);
  console.log("         Start: `npm run dev:api` and `npm run dev`, with an SSH forward");
  console.log("         open and MANTANET_INFERENCE_URL set (docs/MODEL-SETUP.md B2).");
  process.exit(0);
};

// --- preconditions ---------------------------------------------------------
let health;
try {
  const r = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(8000) });
  health = await r.json();
} catch {
  skip(`No UI or API at ${BASE}.`);
}
if (!health?.ok) skip(`${BASE}/api/health did not answer ok. Is anything serving port 3000?`);
if (health.inferenceUrlConfigured !== true) skip("No MANTANET_INFERENCE_URL is configured.");

// WHICH service answered, not just that one did. This suite's whole method is to upload a
// stored frame and compare the answer against src/data/predictions.json -- which a
// stand-in that REPLAYS that file satisfies perfectly, because it is handing back the
// expected answer. One ran on the forwarded port for a session and every "verified
// against the GPU" claim made in that time was false. Set MANTANET_ALLOW_STANDIN=1 to run
// this against a double deliberately, for UI work with no GPU in reach.
const svc = health.inferenceService ?? null;
const svcName = [svc?.device, svc?.version].filter(Boolean).join("  ") || "unnamed";
console.log("");
console.log(`service ${svcName}`);
if (/stand-?in|fake|mock|dummy/.test(svcName.toLowerCase()) && !process.env.MANTANET_ALLOW_STANDIN) {
  console.log("");
  console.log("REFUSED  That is a stand-in, not the trained model. It replays");
  console.log("         src/data/predictions.json, so every comparison below would pass");
  console.log("         by construction and prove nothing.");
  console.log("         Stop it and open the real forward, or set MANTANET_ALLOW_STANDIN=1");
  console.log("         to check the UI against the double on purpose.");
  process.exit(1);
}

console.log(`\nframe ${want.id}  ${want.width}x${want.height}  ${FILE}`);
console.log(`base  ${BASE}\n`);

// --- A. numeric fidelity through the chain ---------------------------------
// Uploading a stored frame means predictions.json IS the expected answer.
const dataUrl = `data:image/jpeg;base64,${readFileSync(FILE).toString("base64")}`;
let got;
try {
  const r = await fetch(`${BASE}/api/predict`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ upload: true, image: dataUrl, threshold: 0 }),
    signal: AbortSignal.timeout(120000),
  });
  got = await r.json();
} catch (err) {
  check("service answered", false, String(err?.message ?? err));
  process.exit(1);
}
if (!got.ok) {
  // Configured but not answering is a real failure, not a reason to skip.
  check("service answered ok", false, `${got.code}: ${got.message}`);
  process.exit(1);
}

check("source is the model, not stored data", got.source === "model", `got ${got.source}`);
check("not flagged simulated", got.simulated === false);
check(
  "service reports the upload's own size",
  got.size?.width === want.width && got.size?.height === want.height,
  `got ${got.size?.width}x${got.size?.height}`
);
check(
  "instance count matches the export",
  got.instances.length === want.instances.length,
  `${got.instances.length} vs ${want.instances.length}`
);

const worst = { conf: 0, box: 0, share: 0 };
const confident = (list) => list.filter((i) => i.conf >= 0.3);
const gi = confident(got.instances);
const wi = confident(want.instances);
check("confident instance count matches", gi.length === wi.length, `${gi.length} vs ${wi.length}`);
for (let k = 0; k < Math.min(gi.length, wi.length); k++) {
  const scale = [want.width, want.height, want.width, want.height];
  const dc = Math.abs(gi[k].conf - wi[k].conf);
  const db = Math.max(...gi[k].box.map((v, j) => Math.abs(v - wi[k].box[j]) * scale[j]));
  worst.conf = Math.max(worst.conf, dc);
  worst.box = Math.max(worst.box, db);
  check(
    `instance ${k}: cls ${wi[k].cls}, conf ${wi[k].conf.toFixed(4)}`,
    gi[k].cls === wi[k].cls && dc < 0.01 && db < 2.0,
    `cls ${gi[k].cls} conf ${gi[k].conf.toFixed(4)} boxerr ${db.toFixed(2)}px`
  );
}
const shareOf = (list) => Object.fromEntries(list.map((s) => [s.cls, s.share]));
const gs = shareOf(got.semantic);
const ws = shareOf(want.semantic);
for (const cls of [...new Set([...Object.keys(gs), ...Object.keys(ws)])]) {
  const d = Math.abs((gs[cls] ?? 0) - (ws[cls] ?? 0));
  worst.share = Math.max(worst.share, d);
  // The export rounded shares to 2 decimals and the service keeps 4, so a class present
  // only in the service's output at ~0 is expected, not a mismatch.
  check(`semantic cls ${cls} share within 0.5`, d < 0.5, `delta ${d.toFixed(4)}`);
}
console.log(
  `      worst: conf ${worst.conf.toExponential(1)}  box ${worst.box.toFixed(3)}px  share ${worst.share.toFixed(4)}\n`
);

// --- B. display ------------------------------------------------------------
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: "new",
  args: ["--no-sandbox"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1200 });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});

await page.goto(`${BASE}/console`, { waitUntil: "networkidle2" });
await new Promise((r) => setTimeout(r, 1200));

const first = FRAMES[0];
const startAspect = await page.evaluate(() => document.querySelector(".canvas-box canvas")?.style.aspectRatio);
check(
  "starts on the selected frame's aspect",
  startAspect === `${first.width} / ${first.height}`,
  `got ${startAspect}`
);

const input = await page.$("input[type=file]");
check("file input exists", Boolean(input));
if (input) {
  await input.uploadFile(FILE);
  await new Promise((r) => setTimeout(r, 700));
  await page.evaluate(() => {
    const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "Predict");
    if (b) b.click();
  });
  await new Promise((r) => setTimeout(r, 8000));

  const o = await page.evaluate(() => {
    const c = document.querySelector(".canvas-box canvas");
    const ctx = c?.getContext("2d");
    const px = ctx?.getImageData(0, 0, c.width, c.height).data;
    const seen = new Set();
    if (px) for (let i = 0; i < px.length; i += 4 * 977) seen.add(`${px[i]},${px[i + 1]},${px[i + 2]}`);
    const t = document.body.innerText;
    return {
      aspect: c?.style.aspectRatio ?? null,
      w: c?.width ?? null,
      h: c?.height ?? null,
      colours: seen.size,
      legend: [...document.querySelectorAll(".legend > div")].map((d) => d.innerText.replace(/\s+/g, " ").trim()),
      bands: document.querySelectorAll(".share > i").length,
      rows: document.querySelectorAll("table.data tbody tr").length,
      source: /Source: (\w+)/.exec(t)?.[1] ?? null,
      checkpoint: /Checkpoint: (.+)/.exec(t)?.[1]?.trim() ?? null,
    };
  });

  // The two bugs a stored-frame upload used to hit: the canvas kept the SELECTED frame's
  // geometry, so a 16:9 upload was letterboxed inside a 4:3 canvas while its boxes were
  // still drawn as fractions of the whole canvas.
  check("canvas takes the upload's aspect", o.aspect === `${want.width} / ${want.height}`, `got ${o.aspect}`);
  check(
    "canvas sized from the upload (2x)",
    o.w === want.width * 2 && o.h === want.height * 2,
    `got ${o.w}x${o.h}`
  );
  check("photo and overlay actually drawn", o.colours > 40, `${o.colours} distinct samples`);

  // Classes under the display floor get no band and no legend row; Background adds one.
  // These expectations come from the LIVE response, not from the export: the export
  // rounded shares to 2 decimals and dropped the negligible classes entirely, while the
  // service keeps 4 and returns them. The UI renders the live array, so that is what the
  // legend has to agree with — and it is the only source that exercises the floor at all.
  const expected = visibleShares(got.semantic);
  const hidden = got.semantic.filter((s) => s.share < SHARE_DISPLAY_FLOOR);
  check(
    `legend shows ${expected.length} class(es) plus Background`,
    o.legend.length === expected.length + 1,
    JSON.stringify(o.legend)
  );
  check("share bands match the legend", o.bands === expected.length + 1, `got ${o.bands}`);
  check(
    `${hidden.length} negligible class(es) stayed out of the legend`,
    !o.legend.some((row) => / 0\.0%$/.test(row)),
    JSON.stringify(o.legend)
  );
  if (hidden.length === 0) {
    console.log(
      `      note: ${want.id} has no class under ${SHARE_DISPLAY_FLOOR}%, so the floor is ` +
        `untested here. JODD-08 has two.`
    );
  }

  const keptCount = want.instances.filter((i) => i.conf >= DEFAULT_THRESHOLD).length;
  check("instance table matches the default threshold", o.rows === keptCount, `${o.rows} vs ${keptCount}`);
  check("source reads model", o.source === "model", `got ${o.source}`);
  check(
    "checkpoint line defers to the service",
    /inference service/.test(o.checkpoint ?? ""),
    `got ${o.checkpoint}`
  );
  console.log(`      legend: ${JSON.stringify(o.legend)}`);
  await page.screenshot({ path: join(OUT, `upload-${want.id}.png`) });
}

check("no console errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
console.log(fails === 0 ? "\nALL PASS" : `\n${fails} FAILURE(S)`);
process.exit(fails ? 1 : 0);
