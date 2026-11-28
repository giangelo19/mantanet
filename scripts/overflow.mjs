/** Find the elements wider than the viewport. Run: node scripts/overflow.mjs */
import puppeteer from "puppeteer-core";
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const BASE = process.env.SHOOT_BASE || "http://localhost:5173";
const ROUTES = ["/", "/console"];

const browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox"] });
for (const path of ROUTES) {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844 });
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle2", timeout: 30000 });
  await new Promise((r) => setTimeout(r, 400));
  const bad = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const out = [];
    for (const el of document.querySelectorAll("*")) {
      const r = el.getBoundingClientRect();
      if (r.width > vw + 1 || r.right > vw + 1) {
        // Only report the element if no ancestor is already reported wider.
        out.push({
          tag: el.tagName.toLowerCase(),
          cls: (el.className && typeof el.className === "string" ? el.className : "").slice(0, 44),
          w: Math.round(r.width),
          right: Math.round(r.right),
          scrollW: el.scrollWidth,
          text: (el.textContent || "").trim().slice(0, 38).replace(/\s+/g, " "),
        });
      }
    }
    return { vw, out };
  });
  // Keep the widest few, deepest-first, so the real culprit surfaces.
  const top = bad.out.sort((a, b) => b.w - a.w).slice(0, 6);
  console.log(`\n=== ${path}  (viewport ${bad.vw}) — ${bad.out.length} overflowing elements`);
  for (const b of top) console.log(`  ${String(b.w).padStart(5)}px  <${b.tag}${b.cls ? " ." + b.cls.split(" ").join(".") : ""}>  "${b.text}"`);
  await page.close();
}
await browser.close();
