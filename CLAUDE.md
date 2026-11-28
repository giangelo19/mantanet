# MantaNet — working conventions

## Delegation model (project rule)

Work in this project is split between a main agent and subagents on smaller Claude models.
Hand off self-contained subtasks to subagents instead of doing them in the main session.
This is standing authorization — spawn subagents here without asking first.

**Why:** cost and token savings. The expensive model is reserved for judgment; mechanical
or narrowly-scoped work belongs on a small model.

### Who does what

Main agent keeps:
- Understanding the request and planning
- Architecture and design decisions
- Reviewing subagent output before it lands
- The final answer to the user

Delegate to subagents:
- File and code search, structure surveys (use the `Explore` agent)
- Bulk or repetitive edits, boilerplate, formatting and renaming sweeps
- Single-file implementations from a clear spec
- Test writing
- Reading long files to extract specific facts
- Doc and comment writing

### Model choice

| Model | Use for |
|---|---|
| `haiku` | Search, extraction, mechanical edits, boilerplate, formatting |
| `sonnet` | Implementation from a spec, anything needing real reasoning |
| main agent | Planning, architecture, review, integration |

Pass it explicitly: `Agent({ subagent_type: "general-purpose", model: "haiku", ... })`.

### Writing the handoff

A subagent inherits **no** conversation context (unless `subagent_type: "fork"`). Every prompt
must stand alone:

- Absolute paths, never "the file we were just looking at"
- The exact change required, not the goal behind it
- Acceptance criteria — how the subagent knows it's done
- What to report back, since only its final message returns

### When not to delegate

- One-liners and quick greps — just do them
- Tasks that genuinely need the full conversation context
- Anything where writing the handoff costs more than the work

Prefer one subagent with a batched task list over several single-step spawns; each spawn
re-derives context and carries its own cost.

## Project layout

React 18 + Vite app, serverless-style API handlers, no database. **Deploy target is the school
GPU box (`cslab01`)**, not Vercel: the console and the model both run there, each bound to
`127.0.0.1`, reached over one SSH forward (`scripts/serve.sh`, `scripts/serve-web.mjs`,
`docs/guide.md`). `vercel.json` is kept and still works, but Vercel has no GPU and can only
serve the stored predictions, so it is not the deliverable.

```
api/                serverless-style handlers (predict, frames, health), run on the box
                    by scripts/serve-web.mjs and on Vercel unchanged
  _lib/store.js     the seam between the console and a real model
inference/          FastAPI + PyTorch service for real inference on uploads
docs/               see below. Tracked, so these travel with the repository
src/
  data/             ALL app facts live here: classes, model config, results, frames
  lib/canvas/       procedural scene + overlay rendering
  lib/api.js        API client with offline fallback
  components/       UI library (see docs/COMPONENTS.md)
  pages/            Overview, Console (src/routes.js is the source of truth)
  styles/           tokens.css, base.css, components.css
scripts/            verify suites (smoke.jsx, canvas-check.mjs, api-check.mjs),
                    dev servers (dev-all, dev-api, tunnel), browser checks
                    (shoot, interact, upload-check, overflow),
                    cslab01 serving (serve.sh, serve-web.mjs, gpu-guard.sh,
                    box-check.sh, make-bundle.mjs, make-wheelhouse.ps1)
local/              git-ignored, kept out of the repository:
  thesis.pdf        the manuscript
  gpu-handoff/      the export as the GPU machine returned it
  prototype/        "MantaNet Detection Console.html", reference only
```

## Read these before working on anything

| Doc | Why |
|---|---|
| `docs/THESIS-SPEC.md` | Authoritative digest of the manuscript. **Section 0 lists places the manuscript is wrong.** Read it instead of the PDF. |
| `docs/COMPONENTS.md` | Component props contract |
| `docs/MODEL-SETUP.md` | How to attach the trained model |
| `docs/SKETCH-INVENTORY.md` | The original prototype, documented, with its ten factual conflicts |
| `docs/guide.md` | In-progress work: serving the website and model from cslab01 over one SSH tunnel. Decisions, plan, status |

## Project rules that are not obvious from the code

- **All facts live in `src/data/`.** Components and pages never hardcode a number, a class
  name, or a model detail.
- **Never display a figure the thesis does not measure.** No latency, FPS, inference time,
  precision, recall, F1, Dice, pixel accuracy, or per-class AP/IoU. The original prototype
  showed an invented "68 ms"; it was removed deliberately.
- **Never invent a mask over a real frame.** The segmentation head is Semantic FPN, so masks
  are per class, not per instance, and a real frame without polygon data gets boxes only.
- **Frames are not one aspect ratio.** JODD frames are natively 480x360, 480x270 and
  480x320. All box and polygon coordinates are fractions of the frame's own native size.
- **Run `npm run verify` before deploying.** It runs the build plus three suites: `smoke`
  (renders every page, fails on a fabricated figure), `canvas-check` (overlay guards) and
  `api-check` (the `api/` handlers and their error envelopes).

## Environment gotcha

`npm` run through a Bash/Git-Bash shell fails here with `'node' is not recognized` **while
reporting exit code 0** — it creates an empty `node_modules/` and installs nothing. Run
`npm`, `npx` and Node CLIs through **PowerShell**, and verify installs rather than trusting
the exit code. `npx --yes` also hangs; prefer local binaries such as
`node_modules\.bin\esbuild.cmd`.

Not a git repository yet.
