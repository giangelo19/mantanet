/**
 * make-bundle.mjs: assemble everything that has to travel to cslab01, and nothing else.
 *
 * WHY A SCRIPT AND NOT A LIST IN A DOC. The bundle is not an obvious subset of the repo.
 * `api/_lib/store.js` imports from `src/data/`, so the data files travel even though no
 * page on the box renders them from source; `scripts/serve-web.mjs` imports `_http.mjs`
 * and `_env.mjs`, so those travel too; and the relative layout between `api/` and `src/`
 * has to be preserved exactly or the imports break on arrival. A hand-copied subset gets
 * this wrong once and the failure shows up as a module resolution error on the box, which
 * is the worst place to debug it.
 *
 * WHAT DOES NOT TRAVEL, on purpose:
 *   node_modules        serve-web.mjs is standard library only, so there is nothing to
 *                       install on the box. That is the whole point of writing it that way.
 *   src/ beyond data/   the React sources are already compiled into dist/.
 *   .env.local, box.env secrets and box addresses. box.env is written ON the box.
 *   the pinned notebook it is created on the box by scripts/serve.sh, copied from the
 *                       live training notebook and md5-checked. It is not in this repo and
 *                       must not be, since training rewrites the original.
 *   docs/, local/      notes, the manuscript and the raw export. Nothing on the box reads them.
 *
 * Usage (PowerShell):
 *     npm run bundle
 *     node scripts/make-bundle.mjs --no-archive
 *
 * Output:
 *     bundle/mantanet-box/        the tree, ready to copy
 *     bundle/mantanet-box.tar.gz  the same thing, for scp
 */

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = join(ROOT, "bundle");
const NAME = "mantanet-box";
const OUT = join(OUT_DIR, NAME);
const archive = !process.argv.includes("--no-archive");

const problems = [];
const notes = [];

/**
 * Every path that travels, with the reason it does. `required` entries abort the bundle:
 * a bundle that is quietly missing `src/data/predictions.json` builds fine and then
 * serves a console with no stored frames.
 */
const PARTS = [
  // The built site. serve-web.mjs serves this directly.
  { path: "dist", required: true, why: "the built console" },

  // The real Vercel handlers, so the box runs the same code path as the deployment.
  { path: "api", required: true, why: "the API handlers" },

  // api/_lib/store.js imports ../../src/data/*, so the layout under src/ must be kept.
  { path: "src/data", required: true, why: "all app facts: classes, model, frames, results" },

  // The web server and its two helpers, plus the box-side shell scripts.
  { path: "scripts/serve-web.mjs", required: true, why: "the web server" },
  { path: "scripts/_http.mjs", required: true, why: "shared request adapter" },
  { path: "scripts/_env.mjs", required: true, why: "env file loading" },
  { path: "scripts/serve.sh", required: true, why: "the one-command launcher" },
  { path: "scripts/gpu-guard.sh", required: true, why: "refuses to start during training" },
  { path: "scripts/box-check.sh", required: true, why: "the read-only box survey" },

  // The inference service. app.py and contract.py are do-not-edit; adapter.py is the
  // only model-side file. acceptance/ travels so the parity check can run ON the box
  // rather than through the tunnel.
  { path: "inference/app.py", required: true, why: "FastAPI service (do not edit)" },
  { path: "inference/contract.py", required: true, why: "response contract (do not edit)" },
  { path: "inference/adapter.py", required: true, why: "the model-side adapter" },
  { path: "inference/Dockerfile.box", required: true, why: "the box image" },
  { path: "inference/requirements-box.txt", required: true, why: "pinned, hashed web layer" },
  { path: "inference/requirements-box.in", required: false, why: "source list for the above" },
  { path: "inference/box", required: true, why: "build-time version asserts" },
  { path: "inference/acceptance", required: false, why: "the 8-frame parity test" },
  { path: "inference/README.md", required: false, why: "service notes" },

  // The offline install path. Required only when box.env keeps BOX_PIP_OFFLINE=1, which
  // is the default, so a missing wheelhouse is a warning rather than an abort.
  { path: "wheelhouse", required: false, why: "offline wheels for the web layer" },

  // The template the operator fills in on the box.
  { path: "box.env.example", required: true, why: "the box-specific config template" },
];

// ---------------------------------------------------------------------------
// Is dist/ actually current? A stale dist is the single most confusing failure
// available here: the bundle copies cleanly, the box serves it, and a change made on
// the laptop an hour ago is simply absent with nothing to explain why.
// ---------------------------------------------------------------------------
function newestMtime(target) {
  if (!existsSync(target)) return 0;
  // Accepts a file as readily as a directory, so callers can mix "all of src/" with
  // "the root index.html" without special-casing either.
  if (!statSync(target).isDirectory()) return statSync(target).mtimeMs;
  let newest = 0;
  const walk = (d) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else newest = Math.max(newest, statSync(full).mtimeMs);
    }
  };
  walk(target);
  return newest;
}

function checkDistFreshness() {
  const indexHtml = join(ROOT, "dist", "index.html");
  if (!existsSync(indexHtml)) {
    problems.push("dist/ has no index.html. Run `npm run build` (PowerShell) first.");
    return;
  }
  const built = statSync(indexHtml).mtimeMs;
  const newestSource = Math.max(
    newestMtime(join(ROOT, "src")),
    newestMtime(join(ROOT, "index.html")),
    newestMtime(join(ROOT, "vite.config.js"))
  );
  if (newestSource > built) {
    problems.push(
      "dist/ is older than src/. Run `npm run verify` (PowerShell), which builds and " +
        "then checks for fabricated figures, before bundling."
    );
  }
}

// ---------------------------------------------------------------------------
// Generated files
// ---------------------------------------------------------------------------

/**
 * The build context for Dockerfile.box is the bundle root, because the wheelhouse is a
 * sibling of inference/ and COPY cannot reach outside the context. Without this, every
 * `docker build` would ship dist/ and the whole web tree to the daemon and invalidate
 * the build cache whenever the site changed, which has nothing to do with the image.
 */
const DOCKERIGNORE = `# Generated by scripts/make-bundle.mjs.
#
# docker build is run from the bundle ROOT (see inference/Dockerfile.box), so without
# this file the web half of the bundle would be sent to the daemon as build context and
# would bust the image cache every time the site was rebuilt. The image needs exactly
# two things: inference/ and wheelhouse/.
*
!inference/
!wheelhouse/
inference/acceptance/
inference/mantanet_v20_pinned.ipynb
**/__pycache__/
`;

function bundleReadme() {
  return `# MantaNet on cslab01

Everything in this directory came from \`scripts/make-bundle.mjs\` on the laptop.
Generated ${new Date().toISOString().slice(0, 10)}.

There is **no \`npm install\` step**. The web server is Node standard library only.

## 1. Survey the box first

\`\`\`sh
sh scripts/box-check.sh > box-check.out 2>&1
\`\`\`

Read-only: no installs, no container starts. Paste \`box-check.out\` back to the
session driving this work. It reports the training image name, the container's
Python version, the host path behind \`/workspace/gian\`, the GPU UUIDs, which
ports are taken, and whether pip can reach an index. Every blank in
\`box.env.example\` is annotated with the section that answers it.

## 2. Fill in box.env

\`\`\`sh
cp box.env.example box.env
\${EDITOR:-nano} box.env
\`\`\`

\`box.env\` stays on the box. It holds host paths and GPU UUIDs, which do not
belong in the repo.

## 3. Check everything without starting anything

\`\`\`sh
sh scripts/serve.sh --check
\`\`\`

Runs every precondition, including the GPU guard, and starts nothing.

## 4. Start

\`\`\`sh
sh scripts/serve.sh
\`\`\`

Builds the image if missing, waits for the model to load, confirms it is on a GPU
and bound to loopback, then serves the console. Ctrl-C stops both and removes the
container.

## 5. From a laptop

\`\`\`sh
ssh -N -L 3200:127.0.0.1:3200 <user>@<box>
\`\`\`

Then open <http://localhost:3200>. One port, nothing else needed locally.

\`channel 2: open failed: connect failed\` means the tunnel is fine but nothing is
listening on the box's 3200, so \`serve.sh\` is not running.

## What must never happen here

- **Do not \`pip install torch\`.** The training image ships a CUDA build
  (2.12.1+cu132). A wheel over it breaks GPU access silently.
  \`Dockerfile.box\` installs with \`--no-deps\` and asserts the tensor stack is
  untouched for exactly this reason.
- **Do not publish a port** and do not open a firewall rule. Both servers bind
  \`127.0.0.1\`. The box is shared and neither server has authentication.
- **Do not point adapter.py at the live notebook.** Training rewrites it.
  \`serve.sh\` copies it to \`inference/mantanet_v20_pinned.ipynb\` and verifies
  md5 \`1aa6680a0e1b901cfc3e9f9b4260b0a2\`.
- **One uvicorn worker only.** \`app.py\` serialises inference behind a lock; more
  workers load more copies of the weights onto a shared GPU.

## Verifying it is the real model

\`\`\`sh
python3 inference/acceptance/acceptance_test.py
\`\`\`

Replays the 8 stored frames through the live service. All 8 must pass. A stand-in
that simply replays \`src/data/predictions.json\` reproduces the stored export
exactly, so matching the export is not by itself evidence the checkpoint is
attached: check that \`/health\` reports \`"device":"cuda:0"\`.

## Transfer integrity

\`SHA256SUMS.txt\` covers every file here. After copying:

\`\`\`sh
sha256sum -c SHA256SUMS.txt
\`\`\`
`;
}

function writeChecksums() {
  const lines = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name)
    )) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      const rel = relative(OUT, full).split("\\").join("/");
      if (rel === "SHA256SUMS.txt") continue;
      const sum = createHash("sha256").update(readFileSync(full)).digest("hex");
      lines.push(`${sum}  ${rel}`);
    }
  };
  walk(OUT);
  writeFileSync(join(OUT, "SHA256SUMS.txt"), lines.join("\n") + "\n");
  return lines.length;
}

// ---------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------
console.log("");
checkDistFreshness();

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const copied = [];
for (const part of PARTS) {
  const from = join(ROOT, part.path);
  if (!existsSync(from)) {
    if (part.required) problems.push(`missing required path: ${part.path}`);
    else notes.push(`skipped (not present): ${part.path}  -  ${part.why}`);
    continue;
  }
  const to = join(OUT, part.path);
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to, {
    recursive: true,
    // __pycache__ holds bytecode compiled by the laptop's Python 3.14 for a Windows
    // path layout. On the box it is at best ignored and at worst shadowing.
    filter: (src) => !/__pycache__|\.pyc$|\.DS_Store$/.test(src),
  });
  copied.push(part);
}

if (problems.length) {
  console.error("  BUNDLE NOT BUILT\n");
  for (const p of problems) console.error(`    - ${p}`);
  console.error("");
  rmSync(OUT, { recursive: true, force: true });
  process.exit(1);
}

writeFileSync(join(OUT, ".dockerignore"), DOCKERIGNORE);
writeFileSync(join(OUT, "README.md"), bundleReadme());
const fileCount = writeChecksums();

// Report
let bytes = 0;
const walkSize = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) walkSize(full);
    else bytes += statSync(full).size;
  }
};
walkSize(OUT);

console.log(`  bundle  ${OUT}`);
console.log("");
for (const part of copied) {
  console.log(`    ${part.path.padEnd(34)} ${part.why}`);
}
console.log(`    ${".dockerignore".padEnd(34)} keeps the build context to inference/ + wheelhouse/`);
console.log(`    ${"README.md".padEnd(34)} box-side quickstart`);
console.log(`    ${"SHA256SUMS.txt".padEnd(34)} transfer check for ${fileCount} files`);
console.log("");
if (notes.length) {
  for (const n of notes) console.log(`  note: ${n}`);
  console.log("");
}
if (!existsSync(join(OUT, "wheelhouse"))) {
  console.log("  WARNING: no wheelhouse. box.env defaults to BOX_PIP_OFFLINE=1, which");
  console.log("           needs it. Either run");
  console.log("             powershell -File scripts\\make-wheelhouse.ps1 -PyTag 311 -Clean");
  console.log("           and bundle again, or set BOX_PIP_OFFLINE=0 on the box.");
  console.log("");
}
console.log(`  ${fileCount} files, ${(bytes / 1024 / 1024).toFixed(1)} MB`);

if (archive) {
  // Windows ships bsdtar as tar.exe, which writes a POSIX tar GNU/Linux reads fine.
  const tarball = `${NAME}.tar.gz`;
  execFileSync("tar", ["-czf", tarball, "-C", OUT_DIR, NAME], { cwd: OUT_DIR, stdio: "inherit" });
  const size = statSync(join(OUT_DIR, tarball)).size;
  console.log(`  archive  ${join(OUT_DIR, tarball)}  (${(size / 1024 / 1024).toFixed(1)} MB)`);
  console.log("");
  console.log("  Copy it over, then:");
  console.log("");
  console.log(`    scp bundle/${tarball} <user>@<box>:~/`);
  console.log(`    ssh <user>@<box> "tar -xzf ~/${tarball} && cd ~/${NAME} && sh scripts/box-check.sh" > box-check.out 2>&1`);
  console.log("");
  console.log("  box-check.sh is read-only. Paste box-check.out back before starting anything.");
}
console.log("");
