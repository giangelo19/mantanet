# Attaching the real MantaNet model

The console runs on **real model output**. Eight JODD test-split frames were run through the
trained checkpoint (`best.pth`, epoch 35, seed 1) on 2026-11-21, exported once, and wired in
as static files. The output is not simulated and the instances are not hand-authored. What is
also available is live inference on an uploaded image, through the service in `inference/`
(Route B), which runs on the school GPU box. Without `MANTANET_INFERENCE_URL` set, an upload
returns `503 NO_CHECKPOINT`. The API response shape is identical either way, so the React
app needs no change. This document covers both routes.

| Route | Real inference on | Status | Good for |
|---|---|---|---|
| **A: Export stored predictions** | a fixed set of eight frames | **Done, 2026-11-21** | Zero risk on stage, real model output. |
| **B: Live inference service** | anything an upload contains | **Done, 2026-11-21**; runs on the school GPU box, reached over an SSH forward, not deployed | Answering "can it take my image?" live. |

Route A cannot fail on stage: it needs no GPU, no network beyond the page itself and no cold
start. Route B can, because it depends on a host with a model loaded and on a reachable
network path to it. The two are not exclusive; Route A stays as the fallback.

---

## Why the model cannot run on Vercel

MantaNet is 60.68 M parameters (ConvNeXt-S + FPN + TOOD head + Semantic FPN head) in
PyTorch. Vercel's serverless functions have no GPU and a hard unzipped size limit; the
PyTorch CPU wheel alone exceeds it before any weights are added. No configuration makes this
work.

So the Vercel deployment serves the UI and the stored predictions. Real inference, when
wanted, lives somewhere with a model loaded and is called over HTTP. The machine that serves
the console has no GPU, which is why Route A computes everything once, offline.

---

## Route A: export stored predictions (done)

### What landed, 2026-11-21

| Item | Value |
|---|---|
| Checkpoint | `best.pth`, epoch 35, seed 1; test AP 52.97 / mIoU 58.35, the seed nearest the n = 3 mean |
| Frames | `JODD-01` to `JODD-08`, from the JODD test split |
| Content | **289 instances**, **16 semantic class regions** |
| Native sizes | 480 × 360 and 480 × 270; three of the eight are 16:9 |
| Detection cap | 100 per frame (the evaluation code's `max_dets`); `JODD-01` and `JODD-02` hit it |
| Score floor | 0.05 (the evaluation code's `score_thr`) |
| Files | `src/data/predictions.json` (109 kB), `src/data/class_names.json`, `public/frames/JODD-01.jpg` to `JODD-08.jpg` |
| Wiring | `src/data/frames.js` imports `predictions.json`; it also exports `SCORE_FLOOR`, `MAX_DETS` and `hitDetectionCap()` |

**Sanity gate.** The export reused the evaluation code that produced the published metrics.
Before exporting anything, it re-scored the checkpoint and reproduced **AP 0.529701 / mIoU
0.583451** to within 1e-6, on the 2,158 images that code scores (the thesis states the test
split as 2,440 frames; the two counts are not reconciled here). The export loop itself,
re-scored, matched to the same tolerance, and each frame's detection count matched the
full-split run (100 / 100 / 18 / 9 / 9 / 2 / 32 / 19). The record is in
`local/gpu-handoff/HANDOFF.md`.

**Frame selection.** `JODD-08` is a deliberate failure case: the model localises two pale
glass sponges correctly but classifies both as `octopus` (0.91 and 0.84), and the
segmentation head makes the same mistake. An explained failure reads as confidence, where
clean frames alone would not. No rock-background frame is included: the only good candidate
was itself a failure (crinoids confused with coral and sea anemone), and the brief asked for
one failure frame.

**Burned-in text.** Every frame carries a visible "© JAMSTEC" watermark, and most also show
the ROV's own telemetry (date, time, depth, heading) in the corners. That text is in the
source footage, not an annotation.

**API semantics.** Stored frames are real output, so `simulated` is `false` for them:
`simulated` describes the output, not the deployment. The notice in a stored response reads
"Precomputed from the trained checkpoint (best.pth, seed 1) on the JODD test split. Real
model output, computed offline rather than live."
`MANTANET_CHECKPOINT` is not needed to unflag the stored frames; it names the checkpoint in
the `model` descriptor only.

**Image rights.** JODD frames remain the property of JAMSTEC (thesis p. 23). Reproducing
them in the thesis and defence is normal academic use; publishing them on a public URL is a
different matter. There is no public URL yet. Before one exists, either keep the deployment
unlisted or confirm with the adviser whether JAMSTEC's terms need an acknowledgement on the
page. The watermark and the site footer carry a credit line already.

### How to re-export

Route A is kept as a record of how the export was made and how to repeat it, for example
after retraining or to swap frames.

1. Send `docs/GPU-EXPORT-BRIEF.txt` to whoever holds the GPU machine. It is the current
   brief, written to be read cold. `docs/GPU-SERVER-HANDOFF.md` and
   `docs/GPU-SERVER-PROMPT.txt` are **superseded** (they asked for 640 × 480 frames and
   per-instance masks, both wrong) and must not be sent. `docs/GPU-INFERENCE-BRIEF.md` is the
   equivalent brief for Route B, and is the only one of the four written after anyone had
   read the GPU machine itself — see the note below.
2. The export must run the evaluation code that produced the published metrics, and its
   sanity gate must reproduce the target AP and mIoU before any frame is written. A
   re-implemented resize, normalisation, score threshold or NMS degrades results with no
   error anywhere.

   **There is no importable `src/` package on the GPU machine.** The model, the decoders
   and the eval loop exist only as `%%module src.*` cells inside one notebook,
   `notebooks/mantanet/mantanet_v20_marinenet_cnnonly.ipynb`. Its cell 4 defines the
   `%%module` magic, which execs each such cell into an in-memory module registered in
   `sys.modules`; a plain Python process has to do the same before `import src.models`
   resolves. So "reuse the evaluation code" means exec the notebook's own cells, byte for
   byte — not transcribe them into files. Three consequences for anyone writing an export
   or a service:

   - **Pin the notebook before loading it.** Copy it, assert its md5, and load from the
     copy, never from the live path: the training drivers rewrite that file between runs,
     and a service reading it at startup would silently change model code on its next
     restart. The version behind the current export is md5
     `1aa6680a0e1b901cfc3e9f9b4260b0a2`. A mismatch is a stop-and-report, not something to
     work around.
   - **Run only the cells you need.** Beyond the `%%module` cells, that is the config cell
     (61), the offline `build_branches` patch (65) and the single `build_model(...)` line
     from cell 66. Cell 63 ends in `exp.output_dir.mkdir(...)`, which creates a run
     directory inside the shared `outputs/` tree; cell 66 as a whole calls `set_seed`, which
     is defined in 63, and that `NameError` is the trap that leads someone to run it.
     Seeding does not affect inference with fixed weights. Cell numbers refer to the pinned
     md5 above.
   - **Do not normalise outside the model.** MantaNet derives its three colour streams and
     normalises each one internally, in `src.colorspaces`. Applying the ImageNet mean/std
     in a preprocess step as well is a *second* normalisation: no error, plausible-looking
     boxes, every prediction quietly degraded. Hand the model a plain [0, 1] float tensor,
     resized on the uint8 array with `cv2.INTER_LINEAR` before the float conversion, and
     nothing more. `MODEL.normalization` in `src/data/model.js` is still correct as a
     statement about the model — those statistics are simply applied inside it.

   `docs/GPU-INFERENCE-BRIEF.md` carries the loader, the cell list and the exact
   preprocessing in full, as verified against the machine on 2026-11-21.
3. Frames come from the JODD **test** split, never train. Favour variety: a crowded seabed, an
   open-water frame, a rare class, and at least one visible failure.
4. Replace `src/data/predictions.json`, `src/data/class_names.json` and the JPEGs in
   `public/frames/`. Nothing in the UI depends on the values, so no component changes.
5. Run `npm run verify`, then start the dev server and run `npm run verify:browser`
   (README section 8).

**The contract the console reads** (the full table is in README section 3.1):

| Field | Type | Meaning |
|---|---|---|
| `cls` | int | JODD class id, 1-20, matching `src/data/classes.js` and `class_names.json` |
| `conf` | float 0-1 | `sqrt(class score x alignment probability)`, the thesis's definition (p. 32) |
| `box` | `[x, y, w, h]` | **fractions of the frame's own native size**, origin top-left; never pixels, never fractions of the 640 × 480 model canvas |
| `semantic[].share` | float | percent of the frame predicted as this class; one entry per class, not per instance |
| `semantic[].polygons` | array of contours | outer contours of the class's region, same fractions |

Segmentation is per class: Semantic FPN labels pixels, so there is no per-object mask and no
per-instance mask area, and a frame with no polygons draws boxes only, never an invented
silhouette.

---

## Route B: a live inference service (done, on the school GPU box)

A small Python service holds the model; Vercel forwards uploads to it. It was stood up on
2026-11-21 and passed the acceptance test in `docs/GPU-INFERENCE-BRIEF.md` section 6. It is
not deployed anywhere public: it runs on the GPU box and is reached over an SSH forward.

### B1. The service

The service is written and running, and it lives in `inference/`: `app.py` (FastAPI — base64 decoding,
EXIF orientation, size limits, the request lock, threshold filtering, error codes;
**do not edit**), `contract.py` (response validation; **do not edit**) and `adapter.py`,
the single file where the model is plugged in, now the real implementation. `inference/README.md` covers the local run;
`docs/GPU-INFERENCE-BRIEF.md` covers standing it up on the school GPU box, and carries the
loader for the notebook's `%%module` cells, the list of cells to run, the exact
preprocessing, and an acceptance test that replays the Route A export through the live
service.

Two things in `adapter.py` do not survive being guessed at, and both are the reason that
brief exists: the evaluation code is not an importable package (the note under "How to
re-export" above), and `preprocess()` must **not** normalise, because the model normalises
each colour stream internally.

```bash
cd inference
pip install -r requirements.txt       # torch is deliberately not listed; see the file
uvicorn app:app --host 0.0.0.0 --port 8000
```

If the model cannot load, the service still boots, `/health` reports `model_available:false`
with a reason, and `/predict` answers `503 NO_CHECKPOINT`. On the GPU box the port is 8001,
because 8000 is Jupyter.

**State on the GPU box.** The service runs on GPU 1 of `cslab01`, inside a PyTorch
container, at `http://172.17.0.2:8001` (the container IP from `hostname -i`). It is bound to
`0.0.0.0` inside the container and never published beyond the Docker bridge, because the
endpoint has no authentication. The model runs on `cuda:0` and holds about 1.3 GB of GPU
memory, so stop the service before a training run starts. `/health` returns:

```
{"ok":true,"model_available":true,"why_unavailable":null,"device":"cuda:0","version":"0.1.0"}
```

The checkpoint is
`/workspace/gian/outputs/c2f_CNNONLY_lossw_fixed_73_convnexts_mosaicquad_ann1102_rfs_rarecp_simple_aug_s1/checkpoints/best.pth`:
epoch 35, seed 1. The epoch, seed, test-annotation md5 and the md5 of the pinned notebook are
asserted at startup, and `load_state_dict` reported no missing and no unexpected keys. Seed 1
is the arm with AP 0.5297 / mIoU 0.5835; the three-seed mean (AP 0.5298 +/- 0.0018, mIoU
0.5878) is what the thesis reports.

All model-side code in the EDIT block of `adapter.py` is the thesis evaluation code, exec'd
from a pinned copy of the training notebook the way its cell-4 `%%module` magic does:
`src.models.build_model`, `src.models.decode.decode_detections`,
`src.models.decode.decode_semantic`, and the box-mapping and `label2cat` lines from the body
of `src.engine.evaluate.evaluate`. The one place code is repeated is `preprocess()`, because
the eval path's image loading sits inside a dataset class that needs a COCO entry. Everything
outside the EDIT block is byte-identical to the stub, and `app.py` and `contract.py` were not
modified.

**Start** (exactly one worker; more workers load more copies of the model onto the GPU):

```bash
cd /workspace/inference && nohup uvicorn app:app --host 0.0.0.0 --port 8001 --workers 1 > service.log 2>&1 &
```

The log is `/workspace/inference/service.log`. **Stop:** `pkill -f "uvicorn app:app"`.

`nohup` survives the terminal closing but not a container restart. The container runs with
`--rm`, so its Python packages vanish when it exits. After the container is recreated, run
this before starting the service:

```bash
pip install --break-system-packages fastapi "uvicorn[standard]" python-multipart
```

Never `pip install torch` there: the container ships its own CUDA build (2.12.1+cu132), and
installing over it breaks GPU access.

**Acceptance evidence.** `inference/acceptance/acceptance_test.py` replays the eight Route A
frames through the live service and compares against the export; its output is
`inference/acceptance/acceptance_test.out`. All eight frames pass. The worst disagreement
across them is 1e-4 in confidence, 0.04 px of the frame's native size in a box, and 0.005
percentage points in a semantic share. `JODD-08` still fails the way the thesis model fails:
it localises two pale glass sponges correctly but labels both octopus (0.9139 and 0.8373),
and the segmentation head also paints octopus. That is the documented failure, and it
confirms the service runs the thesis model. A non-JODD image (a 3840x2160 landscape photo and
a 1080x1920 portrait crop, both out of domain) returned `ok:true` with every coordinate
inside 0-1.

Polygons from the live service are not point-identical to the Route A export, because
`contract.mask_to_polygons` simplifies outlines slightly differently from the export script.
The regions are the same and the shares agree within 0.005 points. The live service reports
shares to 4 decimals, so it can return a class with a share near 0.00 and an empty `polygons`
array; the console already hides entries below `SHARE_DISPLAY_FLOOR` (0.01%).

**CUDA required.** The guarded import in `adapter.py` raises if `torch.cuda.is_available()`
is False. On a CPU-only host the service starts but reports `model_available:false`, so
running it there (for example the HuggingFace Docker Space that `inference/Dockerfile`
targets) needs an edit to `adapter.py` first.

### B2. Point the console at it

```
# .env.local for local dev, or Vercel project settings for the deployment
MANTANET_INFERENCE_URL=http://localhost:8001
MANTANET_CHECKPOINT=best.pth
```

`api/predict.js` already forwards uploads to `${MANTANET_INFERENCE_URL}/predict` and
returns `502 INFERENCE_FAILED` if the service is unreachable. No frontend change is needed.
`MANTANET_CHECKPOINT` is a label for the `model` descriptor only; uploads work without it.

**Locally, the env var is read by the API route, not by the browser,** so `npm run dev`
alone will never exercise an upload — `vite.config.js` deliberately answers `API_OFFLINE`
and the client falls back to the bundled frames. Something has to serve `/api` on port
3000:

```bash
npm run dev:api     # terminal 1 - the real api/ handlers on plain Node, reads .env.local
npm run dev         # terminal 2 - the UI on 5173, proxying /api to 3000
```

`npm run dev:api` (`scripts/dev-api.mjs`) exists because `vercel dev` needs the Vercel
CLI, a linked project and a network call to Vercel on startup, which is a poor dependency
for a defence room. The shim imports the same handlers, so the code path is the deployed
one. `vercel dev` still works if you prefer it; only one of them can hold port 3000.

### B2a. Reaching a service that is not on this machine

The GPU box's port 8001 is bound inside its container and is deliberately never published,
because the endpoint has no authentication. Forward it over SSH instead. The forward is what
keeps it private, and it works the same on the campus LAN or over the WAN, since the container
address is internal to the box either way. That is also why the forward targets the container's
bridge address (`172.17.0.2:8001`, the container IP from `hostname -i`) and not `localhost` on
the box: `localhost` there is the box itself, where nothing is listening on 8001, while the
service is only bound inside the container.

**`npm start` does this for you.** It reads the SSH settings from `.env.local`, opens the
forward, waits until the service answers, then starts `dev-api` and Vite, all stopped together
by Ctrl-C. The forward is supervised: it reconnects when the link drops. `npm run tunnel`
runs the forward alone. `npm run dev` and `npm run dev:api` still work on their own when there
is no GPU to reach.

```
# .env.local (git-ignored: the box's addresses and account name live only here)
MANTANET_INFERENCE_URL=http://localhost:8001
MANTANET_SSH_USER=<user>
MANTANET_SSH_HOSTS=<lan-address>,<wan-address>
# optional, with their defaults:
MANTANET_TUNNEL_REMOTE=172.17.0.2:8001
MANTANET_TUNNEL_PORT=8001
# optional, once a key is installed (see below):
MANTANET_SSH_KEY=C:/Users/<you>/.ssh/mantanet_box
```

`MANTANET_SSH_HOSTS` is tried in order: the LAN address first, which works on campus, then the
WAN address, which works off it, so nothing needs editing when you walk out. On every failure
it moves to the next host; with one host it is simply a retry. Then
`MANTANET_INFERENCE_URL=http://localhost:8001` is correct on your machine. A public Vercel
deployment **cannot** reach a forwarded port, so a live upload demo means running the console
locally.

**Authentication.** The tunnel tries key auth first, non-interactively. If that fails within
6 seconds and there is a terminal, it retries the same host with the password prompt allowed;
otherwise it moves to the next host. The box accepts `publickey,password`, and no key of yours
is installed on it by default, so ssh falls back to a password. A password prompt needs a real
terminal: run `npm start` in your own terminal window and ssh prompts inline. Started from a
script or a hidden window there is nothing to type into, which looks like a network hang;
ssh then exits 255 with `Permission denied (publickey,password)`.

**What it cannot do.** The forward is one of four things that must be true: this machine
reaches the box, ssh authenticates, the container is running, and uvicorn is running inside it
(it does not survive a container restart; see B1). `npm start` automates only the second and
the forward itself.

**Check which service answered.** Reachable is not the same as the trained model. A stand-in
that replays `src/data/predictions.json` answers `/health` and `/predict` exactly like the real
service and reproduces the stored export perfectly, because the export is what it replays. One
was left running on port 8001 and went unnoticed for an entire session, during which the upload
suite passed and proved nothing. So `npm start` prints what answered on the port (device and
version) and leaves an existing listener alone, `GET /api/health` reports `inferenceReachable`
and `inferenceService`, the console's Run status panel shows a `Service:` line, and
`npm run upload-check` refuses to run against a service that names itself a stand-in unless
`MANTANET_ALLOW_STANDIN=1` is set.

#### Make it unattended

Install a public key on the box and the password prompt goes away. In Windows PowerShell,
generate a dedicated key without a passphrase, then install it (this one asks for the box
password once):

```
ssh-keygen -t ed25519 -f $HOME\.ssh\mantanet_box -N '""'
type $HOME\.ssh\mantanet_box.pub | ssh <user>@<lan-address> "mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys"
```

Then set `MANTANET_SSH_KEY` in `.env.local` to the private key's path. `npm start` is fully
unattended from then on. Keep the private key out of the repository; the file has no
passphrase, so anyone who copies it can log in as you.

### B3. Where to host it

| Option | Notes |
|---|---|
| **Your own laptop** | Simplest for a defence if the app and the browser are on the same machine. A public Vercel deployment cannot reach `localhost` — use `ngrok http 8000` and set the public URL. |
| **HuggingFace Spaces** | Free CPU tier; a GPU tier is paid. Easiest permanent public option. The CPU tier needs an edit to `adapter.py` first (see "CUDA required" in B1). |
| **Modal / RunPod** | Per-second GPU billing, scale-to-zero. Cheapest real GPU, but cold starts take seconds — not ideal live. |
| **Google Colab** | Free GPU, but the tunnel dies with the session. Fine for testing, too fragile for a defence. |

### B4. Warm it up before you present

A cold start on any hosted GPU is tens of seconds. Hit `/health` and run one throwaway
prediction a few minutes before you walk in.

---

## What the UI will and will not claim

The console deliberately shows **no latency, FPS or inference-time figure**, and it will
not grow one when a live model is attached. The thesis does not measure them: Chapter 5 lists
evaluating the deployed system's accuracy and latency as future work (p. 53). The stage
labels shown during a run (preprocess, forward, postprocess) are animation timings over
stored output, not measurements. A latency number on screen needs a proper measurement and a
place in the thesis first; until then it is a question with no answer.

The same applies to precision, recall, F1, Dice, pixel accuracy, per-class AP or IoU and
per-instance mask area. None are tabulated in the manuscript, so none appear in the app. The
eight frames illustrate the model; they are not an evaluation, and one of them is a failure
by design.

Everything the app does display traces to `docs/THESIS-SPEC.md` section 4 or, for the demo
frames, to `src/data/predictions.json`.

---

## Checklist

- [x] Test-split frames chosen, including one informative failure (8 frames, `JODD-08`)
- [x] `predictions.json` exported with fractional boxes and 1-20 class ids
- [x] Class names supplied (`src/data/class_names.json`)
- [x] Frames in `public/frames/` at native size
- [x] `src/data/frames.js` importing the real predictions
- [x] Sanity gate reproduced AP 0.529701 / mIoU 0.583451 to within 1e-6
- [x] Browser verification in headless Chrome: five routes at 1440 px and 390 px, console driven end to end
- [ ] JAMSTEC credit line reviewed before any public deployment
- [x] (Route B) inference service running on the GPU box and reachable over an SSH forward
- [x] (Route B) acceptance test passed on all eight frames (`inference/acceptance/`)
- [ ] (Route B) `MANTANET_INFERENCE_URL` set and the service warmed up before each demo
