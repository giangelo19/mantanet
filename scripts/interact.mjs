/**
 * Drive the console for real: pick a frame, run detection, check the results appear,
 * move the threshold, switch display modes, and try an upload.
 *
 * This is the only check that exercises behaviour rather than shape. The render and
 * contract suites cannot catch a run that produces nothing or a slider wired to nothing.
 *
 * Run: node scripts/interact.mjs   (needs the dev server up)
 */
import puppeteer from "puppeteer-core";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const BASE = process.env.SHOOT_BASE || "http://localhost:5173";
// A session scratchpad is deleted when that session ends, so this used to write
// screenshots into a directory that no longer existed.
const OUT = process.env.SHOOT_OUT || join(tmpdir(), "mantanet-shots");
mkdirSync(OUT, { recursive: true });

let fails = 0;
const check = (name, cond, detail = "") => {
  console.log(`${cond ? "ok  " : "FAIL"}  ${name}${cond ? "" : "  " + detail}`);
  if (!cond) fails++;
};

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: "new",
  args: ["--no-sandbox"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000 });

const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
// An upload with no service reachable is SUPPOSED to fail: the API answers 503 when none
// is configured and 502 when one is configured but the SSH forward is down, and the
// console reports that properly. Chrome logs the response status as a console error
// either way, which is not a page error and must not fail the suite — the branch below
// asserts the refusal is handled.
const HANDLED = /Failed to load resource.*\b(502|503)\b/;
page.on("console", (m) => {
  if (m.type() !== "error") return;
  const text = m.text();
  if (HANDLED.test(text)) return;
  errors.push(text);
});

await page.goto(`${BASE}/console`, { waitUntil: "networkidle2" });
await new Promise((r) => setTimeout(r, 600));

const text = () => page.evaluate(() => document.body.innerText);
const clickButton = (label) =>
  page.evaluate((l) => {
    const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === l);
    if (b) b.click();
    return !!b;
  }, label);

// --- precondition --------------------------------------------------------------
// A blank root means the app never mounted, and every check below would fail for the same
// reason, burying the cause. The usual culprit is a dev server that has been up across a
// file being rewritten: Vite then serves a stale module and the page errors with
// "does not provide an export named 'default'". Restarting `npm run dev` fixes it.
const mounted = await page.evaluate(() => document.getElementById("root")?.innerHTML.length ?? 0);
if (mounted < 500) {
  console.log(`\nABORTED  the app did not mount at ${BASE}/console (root is ${mounted} chars).`);
  console.log("         Check the browser console. If the dev server has been running across");
  console.log("         an edit, restart it: that serves a stale module and breaks the page.");
  await browser.close();
  process.exit(1);
}

// --- idle state ---------------------------------------------------------------
check("idle shows the empty state", (await text()).includes("Results appear here"));
check("no instance table before a run", (await page.$$("table.data")).length === 0);

// --- layout -------------------------------------------------------------------
// The frame is the one thing worth looking at, so it has to be on screen when the page
// opens. It used to sit below a drop zone and a strip of eight thumbnails, which pushed
// it past the fold on a laptop and was the first thing a reader complained about.
const layout = await page.evaluate(() => {
  const r = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return { top: b.top, bottom: b.bottom, left: b.left, width: b.width };
  };
  const predict = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Predict");
  return {
    canvas: r(".canvas-box"),
    guide: r(".rail-guide"),
    tune: r(".rail-tune"),
    predict: predict ? predict.getBoundingClientRect().top : null,
    viewport: window.innerHeight,
    scrolls: document.documentElement.scrollHeight > window.innerHeight,
    thumbs: document.querySelectorAll(".thumb").length,
    steps: document.querySelectorAll(".steps li").length,
  };
});
check(
  "the frame is fully visible without scrolling",
  layout.canvas && layout.canvas.bottom <= layout.viewport,
  `canvas bottom ${Math.round(layout.canvas?.bottom ?? -1)} vs viewport ${layout.viewport}`
);
check(
  "three columns, instructions left and controls right",
  layout.guide && layout.tune && layout.canvas &&
    layout.guide.left < layout.canvas.left && layout.canvas.left < layout.tune.left,
  JSON.stringify([layout.guide?.left, layout.canvas?.left, layout.tune?.left])
);
check("the instructions are on the page", layout.steps >= 3, `${layout.steps} steps`);
check(
  "Predict sits below the frame",
  layout.predict !== null && layout.canvas && layout.predict >= layout.canvas.bottom,
  `predict top ${Math.round(layout.predict ?? -1)} vs canvas bottom ${Math.round(layout.canvas?.bottom ?? -1)}`
);
check("demo frames are not shown until asked for", layout.thumbs === 0, `${layout.thumbs} thumbs`);

// The chooser is a dialog precisely so that opening it costs no layout: the frame behind
// it must not move by a pixel. An inline picker did, which is why this is asserted.
check("the Choose photo button exists", await clickButton("Choose photo"));
await new Promise((r) => setTimeout(r, 350));
const dialog = await page.evaluate(() => {
  const c = document.querySelector(".canvas-box")?.getBoundingClientRect();
  return {
    thumbs: document.querySelectorAll(".thumb").length,
    role: document.querySelector("[role=dialog]")?.getAttribute("aria-modal") ?? null,
    file: document.querySelectorAll("input[type=file]").length,
    canvasTop: c ? Math.round(c.top) : null,
  };
});
check("it opens a modal dialog", dialog.role === "true", `aria-modal=${dialog.role}`);
check("the dialog offers the demo frames", dialog.thumbs > 0, `${dialog.thumbs} thumbs`);
check("exactly one file input, outside the dialog", dialog.file === 1, `${dialog.file} inputs`);
check(
  "opening it does not move the frame",
  dialog.canvasTop === Math.round(layout.canvas?.top ?? -1),
  `${dialog.canvasTop} vs ${Math.round(layout.canvas?.top ?? -1)}`
);
await page.keyboard.press("Escape");
await new Promise((r) => setTimeout(r, 350));
check("Escape closes it", (await page.$$eval(".thumb", (t) => t.length)) === 0);

// --- run detection -------------------------------------------------------------
check("Predict button exists", await clickButton("Predict"));
await new Promise((r) => setTimeout(r, 1900)); // the staged animation runs 980ms

const after = await text();
check("results replace the empty state", !after.includes("Results appear here"), "still idle");
check("top classes panel appears", after.includes("Top classes in frame"));
check("mask composition appears", after.includes("Mask composition"));
check("instance table appears", (await page.$$("table.data")).length > 0);

const rows = await page.$$eval("table.data tbody tr", (t) => t.length);
check("instance table has rows", rows > 0, `rows=${rows}`);

const shown = await page.$$eval("table.data tbody tr", (t) =>
  t.map((r) => r.children[0].innerText.trim())
);
console.log(`      classes at threshold 0.50: ${shown.join(", ")}`);
check(
  "class names are real JODD names, not placeholders",
  shown.length > 0 && shown.every((n) => !/^Class \d+$/.test(n)),
  shown.join(",")
);

await page.screenshot({ path: `${OUT}/desktop-console-after-run.png`, fullPage: true });

// --- threshold slider ------------------------------------------------------------
await page.evaluate(() => {
  const el = document.querySelector("#conf") || document.querySelector("input[type=range]");
  const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  set.call(el, "0.05");
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
});
await new Promise((r) => setTimeout(r, 400));
const rowsLow = await page.$$eval("table.data tbody tr", (t) => t.length);
check("lowering the threshold reveals more instances", rowsLow > rows, `${rows} -> ${rowsLow}`);

// --- display modes -----------------------------------------------------------------
for (const mode of ["Detection", "Segmentation", "Combined"]) {
  await page.evaluate((m) => {
    const b = [...document.querySelectorAll(".seg button")].find(
      (x) => x.textContent.trim() === m
    );
    if (b) b.click();
  }, mode);
  await new Promise((r) => setTimeout(r, 250));
}
check("display modes switch cleanly", errors.length === 0, errors.slice(0, 2).join(" | "));

// --- upload path ---------------------------------------------------------------------
const tiny = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);
const tmp = `${OUT}/tiny-upload.png`;
writeFileSync(tmp, tiny);

const input = await page.$("input[type=file]");
check("file input exists", !!input);
if (input) {
  await input.uploadFile(tmp);
  await new Promise((r) => setTimeout(r, 700));
  await clickButton("Predict");
  await new Promise((r) => setTimeout(r, 2400));
  const up = await text();
  // Which assertion applies depends on whether a service is attached. "inference service"
  // used to be in this regex, which also matched the old notice bar's live-service text,
  // so with a tunnel open this passed for the wrong reason. Ask the API instead of
  // pattern-matching the page, and leave the success path to scripts/upload-check.mjs.
  // Reachability, not configuration: a configured URL with a closed forward cannot
  // serve an upload, so the polite-refusal branch is the correct one to assert there.
  let serviceAttached = false;
  try {
    const h = await (await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(5000) })).json();
    serviceAttached = h?.ok === true && h.inferenceReachable === true;
  } catch {
    serviceAttached = false;
  }
  if (serviceAttached) {
    console.log("      a service is attached; the success path is scripts/upload-check.mjs");
    check(
      "upload was not refused while a service is attached",
      !/NO_CHECKPOINT|cannot be predicted/i.test(up),
      up.slice(0, 200).replace(/\s+/g, " ")
    );
  } else {
    check(
      "upload reports no checkpoint rather than crashing",
      /no checkpoint|cannot be predicted|NO_CHECKPOINT/i.test(up),
      up.slice(0, 200).replace(/\s+/g, " ")
    );
  }
  await page.screenshot({ path: `${OUT}/desktop-console-upload.png`, fullPage: true });
}

check("no page errors overall", errors.length === 0, errors.slice(0, 3).join(" | "));

await browser.close();
console.log(fails === 0 ? "\nALL PASS" : `\n${fails} FAILURE(S)`);
process.exit(fails ? 1 : 0);
