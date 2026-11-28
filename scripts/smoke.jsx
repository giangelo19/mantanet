/**
 * Render smoke test. Renders every page to a string with react-dom/server, which catches
 * missing exports, bad prop access and render-time crashes without needing a browser.
 *
 * Canvas drawing lives in useEffect, so it does not run here — that path still needs a
 * real browser check.
 *
 * Run with: npm run smoke
 */
import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router-dom/server";
import Overview from "../src/pages/Overview.jsx";
import Console from "../src/pages/Console.jsx";
import App from "../src/App.jsx";

const cases = [
  ["Overview", <Overview />, "/"],
  ["Console", <Console />, "/console"],
  ["App /", <App />, "/"],
  ["App /console", <App />, "/console"],
];

/**
 * Strings that must never reach the page.
 *
 * Most are either unmeasured in the thesis (a fabricated latency) or come from the old
 * HTML sketch's wrong claims (ConvNeXt-T as the backbone, Latin class names, a fabricated
 * depth reading).

 *
 * "ConvNeXt-T" is right only as a row label in the backbone ablation, and "480 × 360" only
 * as a native JODD frame size. The pages that showed those in context are gone, so both
 * are now forbidden everywhere.
 */
const FORBIDDEN = [
  "68 ms",
  "1,174 m",
  "Actiniaria",
  "Holothuroidea",
  "Ophiuroidea",
  "Crinoidea",
  "Porifera",
  "Teleostei",
  "undefined",
  "NaN",
  "Mask area",          // column removed: this model has no per-instance mask
  "Class 10",           // all 20 classes are named now; a placeholder is a regression
  "Class 11",
  "Class 15",
  "ConvNeXt-T",
  "480 × 360",
];

let failed = 0;

for (const [name, el, path] of cases) {
  let html;
  try {
    html = renderToString(<StaticRouter location={path}>{el}</StaticRouter>);
  } catch (err) {
    console.log(`FAIL  ${name}  threw during render`);
    console.log(`      ${err.message}`);
    failed++;
    continue;
  }

  const hits = FORBIDDEN.filter((f) => html.includes(f));
  if (hits.length) {
    console.log(`FAIL  ${name}  contains forbidden text: ${hits.join(", ")}`);
    failed++;
    continue;
  }
  if (html.length < 400) {
    console.log(`FAIL  ${name}  rendered only ${html.length} chars — probably empty`);
    failed++;
    continue;
  }
  console.log(`ok    ${name}  ${html.length} chars`);
}

// Spot-check that the real headline numbers actually appear on the pages that claim them.
const overviewHtml = renderToString(
  <StaticRouter location="/">
    <Overview />
  </StaticRouter>
);
for (const expect of ["52.98", "58.78", "ConvNeXt-S", "8,151"]) {
  if (overviewHtml.includes(expect)) {
    console.log(`ok    Overview shows ${expect}`);
  } else {
    console.log(`FAIL  Overview is missing ${expect}`);
    failed++;
  }
}

// The corrected stream name must be present, not merely the wrong one absent.
for (const expect of ["Shades of Gray", "red compensation"]) {
  if (overviewHtml.toLowerCase().includes(expect.toLowerCase())) {
    console.log(`ok    Overview names the stream ${expect}`);
  } else {
    console.log(`FAIL  Overview does not name the stream ${expect}`);
    failed++;
  }
}

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILURE(S)`);
process.exit(failed === 0 ? 0 : 1);
