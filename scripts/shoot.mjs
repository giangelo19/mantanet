/**
 * Screenshot every route at desktop and phone width, and collect console errors.
 *
 * Drives the installed Chrome via puppeteer-core, so there is no Chromium download.
 * Run with: npm run shoot
 */
import puppeteer from "puppeteer-core";
import { mkdirSync } from "node:fs";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const BASE = process.env.SHOOT_BASE || "http://localhost:5173";
const OUT = process.env.SHOOT_OUT || "C:/Users/Gian/AppData/Local/Temp/claude/8752e4b240c1703c/4f5b36d3-19ad-404a-af94-2adc2f3bfd0a/scratchpad/shots";

const ROUTES = [
  ["overview", "/"],
  ["console", "/console"],
];
const VIEWPORTS = [
  ["desktop", 1440, 900],
  ["phone", 390, 844],
];

mkdirSync(OUT, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: "new",
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--force-color-profile=srgb"],
});

const problems = [];

for (const [vpName, width, height] of VIEWPORTS) {
  for (const [name, path] of ROUTES) {
    const page = await browser.newPage();
    await page.setViewport({ width, height, deviceScaleFactor: 1 });

    const msgs = [];
    page.on("console", (m) => {
      if (m.type() === "error" || m.type() === "warning") msgs.push(`[${m.type()}] ${m.text()}`);
    });
    page.on("pageerror", (e) => msgs.push(`[pageerror] ${e.message}`));
    page.on("requestfailed", (r) => msgs.push(`[requestfailed] ${r.url()} ${r.failure()?.errorText}`));

    await page.goto(`${BASE}${path}`, { waitUntil: "networkidle2", timeout: 30000 });
    // Canvases draw in an effect; give them a frame or two.
    await new Promise((r) => setTimeout(r, 700));

    // Measure horizontal overflow, the most common responsive failure.
    const overflow = await page.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
      bodyBg: getComputedStyle(document.body).backgroundColor,
      canvases: [...document.querySelectorAll("canvas")].map((c) => ({
        w: c.width, h: c.height,
        cssW: Math.round(c.getBoundingClientRect().width),
        cssH: Math.round(c.getBoundingClientRect().height),
        blank: (() => { try { const x = c.getContext("2d"); const d = x.getImageData(0,0,Math.min(c.width,8),Math.min(c.height,8)).data; return d.every((v,i)=> i%4===3 ? true : v===0); } catch { return "unreadable"; } })(),
      })),
    }));

    if (overflow.scrollW > overflow.clientW + 1) {
      problems.push(`${vpName}/${name}: horizontal overflow ${overflow.scrollW} > ${overflow.clientW}`);
    }
    if (msgs.length) problems.push(`${vpName}/${name}: ${msgs.slice(0, 4).join(" | ")}`);

    const file = `${OUT}/${vpName}-${name}.png`;
    await page.screenshot({ path: file, fullPage: true });
    console.log(
      `${vpName.padEnd(7)} ${name.padEnd(11)} scroll=${overflow.scrollW}/${overflow.clientW} ` +
      `canvases=${overflow.canvases.length}` +
      (overflow.canvases.length ? ` first=${overflow.canvases[0].w}x${overflow.canvases[0].h}@${overflow.canvases[0].cssW}x${overflow.canvases[0].cssH} blank=${overflow.canvases[0].blank}` : "") +
      ` msgs=${msgs.length}`
    );
    await page.close();
  }
}

await browser.close();
console.log("\n=== PROBLEMS ===");
console.log(problems.length ? problems.join("\n") : "none detected by the automated checks");
console.log(`\nshots in ${OUT}`);
