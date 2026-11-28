MantaNet detects and segments deep-sea organisms in JAMSTEC dive frames in a single forward pass: boxes and a per-class segmentation map from one CNN. This repository is its web console, the deployed artefact of an undergraduate thesis (CMSC 199.2, BS Computer Science, University of the Philippines Tacloban): it shows the architecture and the headline results, and runs the console over demo frames and uploaded images.

The repository holds a React 18 + Vite console (`src/`), serverless-style routes that serve stored predictions (`api/`, run on the GPU box by `scripts/serve-web.mjs` and deployable to Vercel unchanged), a FastAPI service that runs the real model on uploads (`inference/`), three verification suites and three browser scripts (`scripts/`) and the thesis digest and setup notes (`docs/`). All facts the console displays live in `src/data/`; pages and components never hardcode a number. The original single-file prototype, the manuscript and the raw GPU export now live in `local/`, which is git-ignored and so is not part of the published repository; `docs/` is tracked, and build output goes to `dist/`.

**Try it online:** there is no public URL. The finished project runs on the school GPU box (`cslab01`): the console and the model both run there, and you reach them through one SSH forward, at http://localhost:3200 on your own machine (section 12).

**Contents**

1. [Quick start](#1-quick-start)
2. [The model](#2-the-model)
3. [Data](#3-data)
4. [Evaluation protocol](#4-evaluation-protocol)
5. [The console](#5-the-console)
6. [npm scripts](#6-npm-scripts)
7. [Project layout: every file](#7-project-layout-every-file)
8. [Verification](#8-verification)
9. [Results](#9-results)
10. [Code: the source modules](#10-code-the-source-modules)
11. [Attaching the trained model](#11-attaching-the-trained-model)
12. [Environment, reproducibility, troubleshooting](#12-environment-reproducibility-troubleshooting)

---

## 1. Quick start

```bash
node --version        # 1. expect v18 or later (developed on v24.22.2); on Windows run every npm command from PowerShell (section 12)
npm install           # 2. install from package-lock.json; confirm node_modules/ exists afterwards
npm run dev           # 3. serve http://localhost:5173; the console opens on eight real stored frames (section 3.2)
npm run verify        # 4. build + smoke + canvas-check + api-check, the pre-deploy gate (section 8)
```

- run the whole stack against the real model: `npm start` opens the SSH forward to the GPU box, waits for the service to answer, then starts the API and the UI together; Ctrl-C stops all three. Run it in your own terminal window, because ssh may need to ask for a password there (section 12 for the `.env.local` keys it reads, `docs/MODEL-SETUP.md` route B2a for setup and for making it unattended)
- work without a GPU: `npm run dev` and `npm run dev:api` still run on their own. Everything except uploads works with no forward
- run the API routes beside the app: `npm run dev:api` serves `/api` on http://localhost:3000 from the real `api/` handlers on plain Node — no Vercel CLI, no login, no network — and `npm run dev` proxies there; `npx vercel dev` also works. With neither running, the console answers from bundled frame data (section 6)
- check it in a browser: with the dev server up, `npm run verify:browser` drives headless Chrome through every route and the console (section 8)
- make uploads real: start the inference service and set `MANTANET_INFERENCE_URL` (section 11); for the GPU box, `npm start` does the forward for you
- read the model and its numbers: architecture in section 2, protocol in section 4, results in section 9

The console runs on real model output computed offline: eight JODD test-split frames run through the trained checkpoint and stored, because the host has no GPU. `simulated` is `false` in every stored response, and an uploaded image returns `503 NO_CHECKPOINT` until an inference service is configured (section 11).

---

## 2. The model

### 2.1 Architecture diagram

Read the diagram top to bottom; numbered boxes are processing stages, arrows carry the tensor passed on, and one colour marks one functional path: blue = RGB stream, red = red-compensation stream, grey = Shades of Gray stream, amber = fusion at C2, violet = shared trunk, green = FPN neck, orange = detection path, teal = segmentation path. Built from `PIPELINE` and `MODEL` in `src/data/model.js` and section 3 of `docs/THESIS-SPEC.md`.

```mermaid
flowchart TD
    subgraph S1["1. Input"]
        IMG["Dive frame<br/>resized to <b>640 × 480</b> canvas<br/>aspect ratio not preserved"]
    end
    subgraph S2["2. Three colour streams"]
        RGB["RGB<br/>unchanged<br/><b>96 ch</b>"]
        RC["Red compensation<br/>Ancuti et al.<br/><b>96 ch</b>"]
        GW["Shades of Gray<br/>Minkowski p = 6<br/><b>96 ch</b>"]
    end
    subgraph S3["3. Fusion at C2"]
        FUSE["Concat then 1×1 conv<br/><b>288 → 96</b><br/>identity on RGB, zero on the rest"]
    end
    subgraph S4["4. Shared trunk"]
        TRUNK["ConvNeXt-S, ImageNet-1k<br/>stages 2-4 · <b>C3-C5</b>"]
    end
    subgraph S5["5. Neck"]
        FPN["FPN<br/><b>P2-P7</b> · 256 ch<br/>strides 4/8/16/32/64/128"]
    end
    subgraph S6["6. Heads"]
        DET["TOOD, anchor-free<br/><b>P3-P7</b>"]
        SEG["Semantic FPN<br/><b>P2-P5</b> · 128 ch"]
    end
    subgraph S7["7. Outputs"]
        BOX["Detections<br/>box · class · score"]
        MASK["Segmentation<br/>one class per pixel"]
    end

    IMG -->|"3 × 480 × 640"| RGB
    IMG -->|"3 × 480 × 640"| RC
    IMG -->|"3 × 480 × 640"| GW
    RGB -->|"96 ch"| FUSE
    RC -->|"96 ch"| FUSE
    GW -->|"96 ch"| FUSE
    FUSE -->|"C2, 96 ch"| TRUNK
    FUSE -->|"C2, stride 4"| FPN
    TRUNK -->|"C3-C5"| FPN
    FPN -->|"P3-P7, 256 ch"| DET
    FPN -->|"P2-P5, 256 ch"| SEG
    DET -->|"20 logits + 4 distances"| BOX
    SEG -->|"21 logits"| MASK

    classDef rgb fill:#dbeafe,stroke:#2563eb,color:#111827
    classDef red fill:#fee2e2,stroke:#dc2626,color:#111827
    classDef gray fill:#e5e7eb,stroke:#4b5563,color:#111827
    classDef fusion fill:#fef3c7,stroke:#d97706,color:#111827
    classDef trunk fill:#ede9fe,stroke:#7c3aed,color:#111827
    classDef neck fill:#dcfce7,stroke:#16a34a,color:#111827
    classDef det fill:#ffedd5,stroke:#ea580c,color:#111827
    classDef seg fill:#cffafe,stroke:#0891b2,color:#111827
    classDef io fill:#f3f4f6,stroke:#111827,color:#111827
    class IMG io
    class RGB rgb
    class RC red
    class GW gray
    class FUSE fusion
    class TRUNK trunk
    class FPN neck
    class DET,BOX det
    class SEG,MASK seg
```

No static export of the diagram exists yet; GitHub renders the Mermaid block above, and the console's Overview page draws the same path from `PIPELINE`.

### 2.2 Module by module

**The three colour streams.** Each stream is a colour-corrected view of the same frame, not a colour-space conversion: RGB unchanged, red-channel compensation (Ancuti et al.), and Shades of Gray (Minkowski p = 6); each stream carries 96 channels at its stem. The trained config is `ARM_SPACES=("rgb","redcomp","grayworld")`. The manuscript is accurate and only the config key is misleading: the function behind `grayworld`, `rgb_to_grayworld` in `src.colorspaces`, computes a Minkowski p-norm with p = 6 by default and every call site uses the default, whereas plain gray-world would be p = 1 (verified against the source on 2026-11-21). The Lab + HSV + YCbCr alternative arm scored lower (52.89 AP / 58.29 mIoU against 52.98 / 58.78).

**Fusion at C2.** The three 96-channel maps are concatenated (3 × 96 = 288 channels) and projected back to 96 by one 1×1 conv (27,744 parameters). The conv is initialised as identity on the RGB slice and zero on the other two, so the pretrained trunk sees plain RGB features at the start of training and the extra streams are learned in. Fusion happens once, at C2, so everything downstream is shared.

**The shared trunk.** ConvNeXt-S, ImageNet-1k pretrained, stages 2-4 (C3-C5), serves all three streams after fusion. One trunk feeds both heads: detection and segmentation share every backbone weight. ConvNeXt-S is the reported backbone; the larger trunk is worth +4.03 AP and +4.01 mIoU over the smaller one (section 9).

**The pyramid.** An FPN with 256 channels builds levels P2-P7 at strides 4/8/16/32/64/128. Detection reads P3-P7; segmentation reads P2-P5. Small objects are the weakest axis: the finest detection level is P3, and the thesis names a higher-resolution pyramid as future work.

**The two heads.** Detection is TOOD, anchor-free, on P3-P7: 20 class logits and 4 box distances per location, trained with a task-aligned assigner (t = s^α · u^β, α = 1.0, β = 6.0, top 13 candidates per ground-truth box). Segmentation is Semantic FPN on P2-P5: 128 channels, summed at stride 4, 21 logits (20 classes + background), upsampled inside the loss. The two are separate outputs: detections are per object, segmentation is one class label per pixel, so there is no per-object mask. The heads are trained jointly with L = 0.7 · L_det + 0.3 · L_seg (Eq 3.3.7; the manuscript's Fig 3.7 prints 0.5/0.5 and is wrong).

**What a confidence score is.** The score shown for a detection is √(classification score × alignment probability) (thesis p. 32). The console's threshold filters on this value (default 0.50, floor 0.05). The thesis does not state a score threshold or NMS settings, so the default is a console choice, not a thesis result.

Parameter budget, as far as the thesis states it:

| Component | Parameters | Source |
|---|---|---|
| Total model | 60.68 M | THESIS-SPEC section 3 |
| Single-stream baseline (no extra colour streams) | 60.17 M | Table 4.2 |
| Multicolor cost | +0.514 M (0.9%, 1.01×) | Table 4.2 |
| C2 fusion conv (288 → 96) | 27,744 | `MODEL.fusion.params` |
| Colour stems, trunk, FPN, TOOD head, Semantic FPN head | — | not stated in the thesis digest; no split is printed |

### 2.3 Training

All settings live in `src/data/model.js` (`MODEL.training`, `MODEL.loss`, `MODEL.normalization`); every value traces to section 3 of `docs/THESIS-SPEC.md`.

| Item | Setting |
|---|---|
| Optimizer | AdamW |
| Base learning rate | 5e-5 |
| Segmentation head | 0.5× base, weight decay 0.1 |
| Epochs | 50 |
| Batch size | 6 |
| Warm-up and schedule | 500 linear steps, then half-cosine to zero |
| Early stopping | patience 10 |
| Seeds | 3 runs, seeds 0-2, mean reported |
| Checkpoint selection | best validation bbox AP + mIoU |
| Loss | 0.7 · L_det + 0.3 · L_seg |
| Normalization mean | [123.675, 116.28, 103.53] (0-255 scale; [0.485, 0.456, 0.406] on [0, 1]) |
| Normalization std | [58.395, 57.12, 57.375] (0-255 scale; [0.229, 0.224, 0.225] on [0, 1]) |
| Input canvas | 480 × 640 as (H, W), aspect ratio not preserved |
| Hardware | single 12 GB RTX 4070 Ti |
| Framework | PyTorch |

The two normalization rows are one set of statistics at two scales (0.485 × 255 = 123.675), applied to all three streams; the manuscript and the training code differ only in notation.

---

## 3. Data

### 3.1 The prediction contract

A frame record, as the console consumes it (header comment of `src/data/frames.js`):

```json
{
  "id": "JODD-08",
  "scene": "Sponge and coral",
  "image": "JODD-08.jpg",
  "sourceFile": "2K0696OTHSV3010_480.jpg",
  "width": 480,
  "height": 360,
  "synthetic": false,
  "instances": [
    { "cls": 10, "conf": 0.9139, "box": [0.189, 0.7081, 0.1852, 0.2337] }
  ],
  "semantic": [
    { "cls": 10, "share": 5.28, "polygons": [[[0.3516, 0.7104], [0.3406, 0.7104], [0.3156, 0.7271]]] }
  ]
}
```

| Field | Type | Meaning |
|---|---|---|
| `id` | string | frame label, e.g. `JODD-01` |
| `scene` | string | two or three words, shown as a caption |
| `image` | string or null | file name of the frame's photograph in `public/frames/` (`frames.js` prefixes `/frames/`); null draws a procedural fallback scene |
| `sourceFile` | string or null | the frame's `file_name` in the JODD test JSON |
| `width`, `height` | int | **native** pixel size of the frame |
| `synthetic` | bool | false = a real exported frame (all eight bundled); true = procedurally drawn |
| `instances[].cls` | int | JODD COCO category id, 1-20 |
| `instances[].conf` | float | 0-1; sorted descending; every value ≥ 0.05; at most 100 per frame |
| `instances[].box` | `[x, y, w, h]` | fractions of the native frame, origin top-left |
| `instances[].shape` | string | procedural silhouette; synthetic frames only, absent from the export |
| `semantic[].cls` | int | JODD COCO category id, 1-20; background excluded |
| `semantic[].share` | float | percent of the frame predicted as this class; sorted descending |
| `semantic[].polygons` | array of contours | outer contours of the class's region, same fractions; present on every exported entry, absent on synthetic frames |

Two things bite. Coordinates are **fractions of the frame's own native size** (480 × 360 or 480 × 270), never pixels and never fractions of the 640 × 480 model canvas: dividing by 640 or 480 misplaces every box, and the overlay refuses polygons outside 0-1 rather than draw them. Segmentation is **per class, not per instance**: Semantic FPN labels pixels, so `semantic` carries one entry per class present, there is no per-object mask or mask area, and a real frame with no `polygons` gets boxes only, never an invented silhouette.

`POST /api/predict` wraps the same two layers in one envelope, identical whether the source is stored data or a live model (`envelope()` in `api/_lib/store.js`):

```json
{
  "ok": true,
  "source": "stored",
  "frameId": "JODD-08",
  "model": { "name": "MantaNet", "backbone": "ConvNeXt-S", "params": 60.68, "checkpoint": null, "scoreDefinition": "√(classification score × alignment probability)" },
  "input": { "width": 640, "height": 480 },
  "segmentation": { "logits": 21, "classes": 20, "background": 20 },
  "size": { "width": 480, "height": 360 },
  "instances": [],
  "semantic": [],
  "simulated": false,
  "notice": "Precomputed from the trained checkpoint (best.pth, seed 1) on the JODD test split. Real model output, computed offline rather than live."
}
```

`source` is `stored`, `model` or (client fallback) `bundled`; `simulated` describes the output, not the deployment, so it is `false` for every stored frame and true only for a synthetic one; `checkpoint` carries the `MANTANET_CHECKPOINT` name and is null until that variable is set, while the stored notice names `best.pth` regardless; `input` is the model canvas, not a display size. An uploaded image still returns `503 NO_CHECKPOINT` until an inference service is configured (section 11).

### 3.2 Contents

Eight real frames, `JODD-01` to `JODD-08`, are bundled as `FRAMES` in `src/data/frames.js`, which imports `src/data/predictions.json` (109 kB) and exports `SCORE_FLOOR` (0.05), `MAX_DETS` (100) and `hitDetectionCap()`. Class names come from `src/data/class_names.json` and the photographs from `public/frames/` (8 JPEGs, 370 kB). The frames are JODD test-split images run through the trained checkpoint `best.pth` (epoch 35, seed 1) on 2026-11-21, and together carry **289 instances** and **16 semantic class regions**.

| Id | Scene | Native size | Aspect | Instances | Regions |
|---|---|---|---|---|---|
| JODD-01 | Crowded seabed | 480 × 360 | 4:3 | 100 | 2 |
| JODD-02 | Sediment plain | 480 × 360 | 4:3 | 100 | 3 |
| JODD-03 | Lander and sediment | 480 × 360 | 4:3 | 18 | 2 |
| JODD-04 | Open water | 480 × 360 | 4:3 | 9 | 2 |
| JODD-05 | Sediment slope | 480 × 270 | 16:9 | 9 | 2 |
| JODD-06 | Dark seafloor | 480 × 270 | 16:9 | 2 | 1 |
| JODD-07 | Ray beside lander | 480 × 270 | 16:9 | 32 | 2 |
| JODD-08 | Sponge and coral | 480 × 360 | 4:3 | 19 | 2 |

**Provenance.** The export reused the evaluation code that produced the published metrics, and its sanity gate reproduced **AP 0.529701 / mIoU 0.583451** on the 2,158 images that code scores to within 1e-6 before anything was exported. The thesis states the test split as 2,440 frames; the 2,158 is the evaluation code's own count, and the two are not reconciled here.

**Caps.** Detections are capped at 100 per frame by the evaluation code's `max_dets`; `JODD-01` and `JODD-02` hit the cap, so their lowest-scoring tail stops at the cap rather than at the 0.05 score floor, which is the evaluation code's own `score_thr`. The other six frames run down to the floor.

**A deliberate failure.** `JODD-08` shows the model localising two pale glass sponges correctly and classifying both as `octopus` (0.91 and 0.84); the segmentation head makes the same mistake (octopus 5.28% of the frame, sponge 0.27%). It is included because an explained failure is stronger evidence than clean frames alone. No rock-background frame is included: the only good candidate was itself a failure (crinoids confused with coral and sea anemone), and one failure frame was the brief.

**Burned-in text.** Every frame carries a visible "© JAMSTEC" watermark, and most also show the ROV's own telemetry (date, time, depth, heading) in the corners. That text is in the source footage, not an annotation, and the frames remain the property of JAMSTEC (thesis p. 23).

The three stage labels shown during a run (preprocess, forward, postprocess) are animation timings, not measurements: the run replays stored output, and the thesis reports no latency.

---

## 4. Evaluation protocol

The reported results come from one protocol: a fixed JODD split, three training runs with different seeds, and the mean of their test-split scores. Every reported number comes from this protocol.

```mermaid
flowchart TD
    subgraph P1["1. Dataset split"]
        ALL["<b>JODD</b><br/>8,151 images · 15,621 instances<br/>20 classes"]
        TRN["Train<br/><b>4,864</b>"]
        VAL["Validation<br/><b>847</b>"]
        TST["Test<br/><b>2,440</b>"]
    end
    subgraph P2["2. Train and validate"]
        RUN["Training run<br/>50 epochs · batch 6 · patience 10<br/>best epoch by val bbox AP + mIoU"]
    end
    subgraph P3["3. Three seeds"]
        SD0["Seed 0<br/>best checkpoint"]
        SD1["Seed 1<br/>best checkpoint, epoch 35"]
        SD2["Seed 2<br/>best checkpoint"]
    end
    subgraph P4["4. Test and report"]
        EVAL["Evaluate each seed on the test split<br/>AP@[0.50:0.95] · mIoU, 21 classes"]
        MEAN["<b>AP 52.98 · mIoU 58.78</b><br/>mean of seeds 0-2"]
        EXP["Exported checkpoint<br/>seed 1: AP 52.97 · mIoU 58.35"]
    end

    ALL -->|"split"| TRN
    ALL -->|"split"| VAL
    ALL -->|"split"| TST
    TRN -->|"fit"| RUN
    VAL -->|"early stop, select"| RUN
    RUN -->|"seed 0"| SD0
    RUN -->|"seed 1"| SD1
    RUN -->|"seed 2"| SD2
    SD0 -->|"checkpoint"| EVAL
    SD1 -->|"checkpoint"| EVAL
    SD2 -->|"checkpoint"| EVAL
    TST -->|"held out"| EVAL
    EVAL -->|"mean, n = 3"| MEAN
    SD1 -.->|"nearest the mean"| EXP

    classDef data fill:#dbeafe,stroke:#2563eb,color:#111827
    classDef train fill:#ede9fe,stroke:#7c3aed,color:#111827
    classDef test fill:#dcfce7,stroke:#16a34a,color:#111827
    classDef out fill:#fef3c7,stroke:#d97706,color:#111827
    class ALL,TRN,VAL,TST data
    class RUN,SD0,SD1,SD2 train
    class EVAL test
    class MEAN,EXP out
```

- split: 4,864 train / 847 validation / 2,440 test of 8,151 images; validation drives early stopping and checkpoint choice (best bbox AP + mIoU), the test split is scored once per seed; annotation set 11-02-26 (test JSON md5 `33ab8067ab6a61eb9c80f550aab2148e`), the earlier 09-19-26 and 10-17-26 sets differ in roughly half the test masks and are not used
- seeds: 3 runs, seeds 0-2, mean reported; AP carries ± 0.18 across the three
- metrics: AP = AP@[0.50:0.95] over 20 classes (52.98); mIoU over 21 classes including background (58.78); external benchmarks RUOD (detection AP) and SUIM (segmentation mIoU), section 9
- not measured: JODD AP50/AP75/APS/APM/APL, per-class AP or IoU, precision, recall, F1, Dice, pixel accuracy, latency; none is tabulated in the thesis, so none is displayed (latency is future work, p. 53)
- the exported checkpoint is seed 1 (best epoch 35; AP 52.97, mIoU 58.35), the seed nearest the n = 3 mean; the console displays only the n = 3 mean as the thesis result, so demo frames shown beside it come from a run whose mIoU is 58.35, not 58.78

---

## 5. The console

The console is two routes, all driven by the data modules in `src/data/`: `/` (Overview) and `/console`. Any other path redirects to `/`; the prototype's `#overview` and `#detect` hash links redirect to `/` and `/console`. The footer on every page credits the frames to JAMSTEC. Each page below lists its purpose, its controls where it has any, and what it shows.

### 5.1 Overview

**Use it to** read the claim, the forward path and the headline numbers in one screen.

| Control | Meaning |
|---|---|
| Open the console | go to `/console` |

**Shows** a hero with the claim ("One pass. Boxes and outlines."), pills for backbone, dataset and class count, the architecture pipeline drawn from `PIPELINE`, and four tiles: 8,151 frames (15,621 annotated instances), AP 52.98, mIoU 58.78 and 60.68 M parameters, labelled as the mean of 3 runs on the 2,440-frame test split.

### 5.2 Console

**Use it to** run detection and segmentation on a demo frame or an uploaded image and inspect the boxes, the per-class mask and the instance table.

| Control | Meaning |
|---|---|
| Choose photo | small button in the header of the frame panel, beside the frame name; opens a dialog titled "Choose a photo" (Escape, the Close button or a click on the backdrop dismisses it) |
| Upload (in the dialog) | drop zone with a "Browse files" button; choose a JPG, JPEG or PNG, or drag one onto the zone or straight onto the frame; other types are rejected with "Only JPG and PNG are supported."; an upload takes precedence over the selected frame, and choosing one closes the dialog |
| Demo frames (in the dialog) | a grid of the eight demo-frame thumbnails (JODD-01 to JODD-08); picking one closes the dialog, clears any upload and resets the run |
| Predict | below the frame, beside the progress bar and stage line; requests predictions for the picked frame or the upload; reads "Running" and is disabled while a run is in progress |
| Display mode (Heads shown) | Combined, Detection (hides masks) or Segmentation (hides boxes) |
| Score threshold | 0.05-0.95 in steps of 0.05, default 0.50; filters instances; segmentation is per class and ignores it |
| Mask opacity | 10%-90% in steps of 5%, default 45% |
| Bounding boxes | switch: draw detection boxes |
| Segmentation mask | switch: draw the per-class mask |
| Class labels | switch: draw the `class score` tag on each box |
| Compare with original | switch: show the untouched input beside the prediction |
| Instance row (hover or focus) | isolate that instance on the canvas |

**Layout** is three columns on a wide viewport (the page container widens to 1480 px) and below 1240 px it becomes two columns (frame and controls, with the guide underneath) and below 900 px a single column. The left column is a guide: "How to use this" (three steps, the first being to press Choose photo or drag an image onto the frame), "Reading the overlay" (box versus per-class tint) and "Run status". The middle column holds the frame, whose panel header carries the "Choose photo" button beside the frame name, then Predict below the frame in a row with the progress bar and stage line, then the results. The chooser is a dialog rather than an inline panel so that opening it does not move the frame behind it, and the page keeps one hidden file input mounted outside the dialog. The right column holds the controls that change only what is drawn: "Adjustments" (score threshold, mask opacity) and "Overlay" (display mode and the four switches). The frame is capped by height so it is visible without scrolling, and the whole frame area is also a drag-and-drop target.

**Shows** a run status (a `simulated` pill only when the output is simulated, the output source and the checkpoint name or "none attached"), the frame on a canvas sized to its own aspect ratio, a progress bar with the stage line, then after a run: instance count at the threshold, organism pixels as a percentage of the frame, the top-1 class with a top-5 chart, the mask composition bar, and the instance table (class, score, box in native pixels). An upload with no inference service attached shows "No model attached" and the API's explanation instead of a result.

---

## 6. npm scripts

Run from the repository root, from PowerShell on Windows; `esbuild` for `smoke` and `api-check` and `vite` come from `node_modules/`, so run `npm install` first. The browser scripts (`shoot`, `interact`, `overflow`, `verify:browser`) drive an installed Chrome at `C:/Program Files/Google/Chrome/Application/chrome.exe` through `puppeteer-core` (no Chromium download) and need the dev server up on port 5173; `SHOOT_BASE` overrides the URL.

| Script | Purpose | Example |
|---|---|---|
| `start` | the recommended way to run the console against the real model: loads `.env.local`, starts the SSH forward and waits for the service to answer, then starts `dev-api` and Vite as child processes; Ctrl-C stops all three. If something is already listening on the tunnel port it leaves it alone and prints what answered (and warns if that names itself a stand-in) | `npm start` |
| | run it in your own terminal: a password prompt needs a real terminal. Without `MANTANET_SSH_USER` and `MANTANET_SSH_HOSTS` it skips the forward and starts the API and UI anyway | |
| `tunnel` | the SSH forward alone, supervised: key auth first, a password retry when a terminal exists, the next host on failure, reconnect on drop; configured by `MANTANET_SSH_*` and `MANTANET_TUNNEL_*` (section 12) | `npm run tunnel` |
| `dev` | Vite dev server with hot reload on port 5173; proxies `/api` to http://localhost:3000 | `npm run dev` |
| | with nothing serving 3000, the client answers from bundled frame data and labels the source `bundled` | |
| `dev:api` | the real `api/` handlers on plain Node, port 3000. Reads `.env.local`, so `MANTANET_INFERENCE_URL` points uploads at a live service. No Vercel CLI, no login, no network. Use it with `dev` when there is no GPU to reach; `start` runs it for you | `npm run dev:api` |
| `build` | production build to `dist/` | `npm run build` |
| `preview` | serve the built `dist/` locally | `npm run preview` |
| `lint` | placeholder: prints "no linter configured" and exits 0 | `npm run lint` |
| `smoke` | bundle `scripts/smoke.jsx` with esbuild, render every page server-side, fail on a forbidden string | `npm run smoke` |
| | writes `.smoke.cjs` at the root (git-ignored) | |
| `canvas-check` | 12 overlay guards on `drawOverlay` | `npm run canvas-check` |
| `api-check` | bundle `scripts/api-check.mjs` with esbuild, then 57 contract assertions on the service → API → browser chain | `npm run api-check` |
| | writes `.api-check.cjs` at the root (git-ignored) | |
| `verify` | `build`, then `smoke`, then `canvas-check`, then `api-check`; stops at the first failure | `npm run verify` |
| | run before every deploy; it does not run the browser scripts | |
| `shoot` | screenshot every route at 1440 px and 390 px in headless Chrome; report console errors, failed requests, horizontal overflow and canvas sizes | `npm run shoot` |
| `interact` | drive the console end to end: press Predict, threshold, display modes, upload, plus the three-column layout, Predict below the frame and the Choose photo dialog (opens as a modal, offers the demo frames, one file input outside it, opening it does not move the frame, Escape closes it); 26 `check(` calls (25 run per pass, since the two upload assertions are alternatives). With no service attached it asserts the upload is refused politely; with one attached it defers the success path to `upload-check` | `npm run interact` |
| `upload-check` | upload a STORED JODD frame to a LIVE service and compare against `src/data/predictions.json`, which is the known-good answer for that frame: numeric fidelity through the chain, then the display path (canvas geometry from the upload, share floor, source labels). It prints which service answered (device and version from `/api/health`) and **refuses** (exit 1) when that service names itself a stand-in, unless `MANTANET_ALLOW_STANDIN=1` is set (section 8) | `npm run upload-check` |
| | takes a frame id, default `JODD-07` (16:9, the aspect that catches canvas bugs); `JODD-08` is the one with classes under the share floor | `npm run upload-check JODD-08` |
| | **skips** with exit 0 when the UI, the API or `MANTANET_INFERENCE_URL` is missing, so it never fails for someone without GPU access; **fails** when a service is configured but does not answer | |
| `overflow` | list every element wider than a 390 px viewport, per route; a diagnostic, not a gate | `npm run overflow` |
| `verify:browser` | `shoot`, then `interact`, then `upload-check`; needs the dev server up | `npm run verify:browser` |
| | screenshots go to the `OUT` path set at the top of each script; `SHOOT_OUT` overrides it. `shoot` still defaults to a session scratchpad folder; `interact` and `upload-check` default to `mantanet-shots` in the OS temp directory | |
| `bundle` | assemble everything that travels to `cslab01` into `bundle/mantanet-box/` and `bundle/mantanet-box.tar.gz`: `dist/`, the `api/` handlers, `src/data/`, the box web server, the box shell scripts, the inference service and the wheelhouse. Checks that `dist/` is current first | `npm run bundle` |
| `wheelhouse` | download the pinned, hashed web-layer wheels into `wheelhouse/` on this machine, so the box can `pip install` them with no internet (PowerShell) | `npm run wheelhouse` |
| `serve:web` | the box-side Node web server: serves the built `dist/` plus the real `api/` handlers, loopback only. Standard library only, so it needs no `node_modules` on the box | `npm run serve:web` |

---

## 7. Project layout: every file

```
mantanet/                                   repository root
  index.html                                vite entry page, fonts and meta description
  package.json                              scripts and pinned dependencies (section 6)
  package-lock.json                         dependency lockfile
  vite.config.js                            react plugin, port 5173, /api proxy to :3000
  vercel.json                               vite preset, dist output, spa rewrite for non-/api paths
  CLAUDE.md                                 working conventions for agents on this project
  README.md                                 this file
  .gitignore                                dependencies, build output, env files and secrets, suite bundles, bundle/ and wheelhouse/, local/, caches and logs
  local/                                    git-ignored, local only, not published
    thesis.pdf                              the manuscript
    gpu-handoff/                            the export as the GPU machine returned it: predictions, class names, frames, ground truth, HANDOFF.md with the sanity-gate record
    prototype/                              the original single-file prototype (MantaNet Detection Console.html), kept for reference
  public/                                   static assets
    frames/                                 JODD-01.jpg to JODD-08.jpg, the eight real frames (© JAMSTEC)
  dist/                                     build output (generated)
  node_modules/                             dependencies (generated)
  .smoke.cjs                                smoke-test bundle (generated by npm run smoke)
  .api-check.cjs                            api-check bundle (generated by npm run api-check)
  src/                                      the React 18 console
    main.jsx                                mounts the app into #root
    App.jsx                                 router, shell and the two routes
    routes.js                               route table and legacy hash redirects
    data/                                   every fact the console displays
      classes.js                            the 20 JODD classes, colours, long-tail tiers
      class_names.json                      class id to JODD class name, from the export
      frames.js                             imports predictions.json; frame data model, SCORE_FLOOR, MAX_DETS, hitDetectionCap, console defaults
      model.js                              MODEL, PIPELINE, DATASET: architecture and training
      predictions.json                      the real export: 8 frames, 289 instances, 16 semantic regions (109 kB)
      results.js                            HEADLINE, ablations, RUOD, SUIM, limitations
    lib/                                    client logic, no UI
      api.js                                API client with bundled-data fallback
      format.js                             number formatting and the DASH for unmeasured values
      useFrameImage.js                      hook that loads a real frame's photograph, else null
      canvas/                               procedural scene and overlay drawing
        color.js                            hex parsing, mixing, rgba
        overlay.js                          boxes, per-class masks, letterboxed photo
        prng.js                             seeded random number generator
        scene.js                            procedural background scenes
        shapes.js                           organism silhouettes for simulated frames
    components/                             UI library
      Button.jsx                            button, link or anchor; filled-accent primary, outlined accent and small variants; optional aria-haspopup on the button
      DropZone.jsx                          JPG and PNG drop target with a Browse files button that calls onBrowse (the console owns the file input); exports takeFile
      Empty.jsx                             empty-state paragraph
      Footer.jsx                            page footer
      FrameCanvas.jsx                       canvas that draws a frame and its overlay; optional fit caps it by height
      Icon.jsx                              the only icon set: arrow-right, chevron-right and image, one size, currentColor
      InstanceTable.jsx                     detections table with hover isolation
      Logo.jsx                              wordmark
      Modal.jsx                             dialog portalled into the body: Escape and backdrop close, scroll lock, focus return
      Nav.jsx                               top navigation from the route table
      Panel.jsx                             titled card with optional pill and a right-aligned action
      Pill.jsx                              small status label
      Pipeline.jsx                          forward-path diagram from PIPELINE
      Progress.jsx                          progress bar
      ScrollToTop.jsx                       scroll reset on route change
      Seg.jsx                               segmented control
      ShareBar.jsx                          per-class mask composition bar
      Slider.jsx                            labelled range input
      StageLine.jsx                         run-stage indicator
      StatRow.jsx                           row of tiles
      Switch.jsx                            labelled toggle
      Thumb.jsx                             demo-frame thumbnail for the photo chooser
      Tile.jsx                              labelled stat tile
      Todo.jsx                              amber placeholder for a value the thesis does not report
      TopKChart.jsx                         top-5 class score chart
    pages/                                  the two routes
      Overview.jsx                          / : claim, pipeline, headline tiles
      Console.jsx                           /console : three-column page: guide, frame with Choose photo and Predict, overlay controls
    styles/                                 css
      tokens.css                            design tokens
      base.css                              resets and page layout
      components.css                        component styles
  api/                                      vercel serverless functions
    health.js                               GET /api/health : service and checkpoint status, plus whether the inference service is reachable and which one answered
    frames.js                               GET /api/frames : the demo frames
    predict.js                              POST /api/predict : stored frame or forwarded upload
    _lib/                                   shared helpers
      store.js                              the seam to a real model: lookup, envelope, errors, CORS
  inference/                                FastAPI service for real inference on uploads
    app.py                                  GET /health, POST /predict, image decoding, limits
    adapter.py                              the model seam, now the real implementation: thesis eval code behind the EDIT block
    contract.py                             response validation and mask-to-polygon extraction
    requirements.txt                        python dependencies, torch unpinned
    Dockerfile                              HuggingFace Docker Space image, port 7860
    README.md                               service guide: run, plug in, deploy, troubleshoot
    acceptance/                             evidence that the live service reproduces the Route A export
      acceptance_test.py                    replays the eight export frames through the live service and compares
      acceptance_test.out                   its output: PASS on all eight frames
  scripts/                                  verification suites and local-stack launchers
    smoke.jsx                               server-side render of every page, forbidden-string check
    canvas-check.mjs                        12 overlay guards
    api-check.mjs                           57 service-to-browser contract assertions
    shoot.mjs                               headless-Chrome screenshots of every route at 1440 px and 390 px, with error collection
    interact.mjs                            headless-Chrome drive of the console: layout, Choose photo dialog, Predict, threshold, modes, upload; picks the upload assertion from inferenceReachable
    upload-check.mjs                        a real upload against a LIVE inference service, compared to the stored export; prints which service answered, refuses a stand-in, skips when no service is attached
    overflow.mjs                            lists elements wider than a 390 px viewport
    _env.mjs                                the .env.local / .env loader shared by dev-api and the tunnel; exports ROOT, loadEnvFile, loadEnv
    tunnel.mjs                              the supervised SSH forward to the GPU box; also runs standalone (npm run tunnel)
    dev-all.mjs                             npm start: the forward, then dev-api and Vite, stopped together by Ctrl-C
  docs/                                     the project's own notes and digests, written while building it
    THESIS-SPEC.md                          authoritative digest of the manuscript, with corrections
    COMPONENTS.md                           component props contract
    MODEL-SETUP.md                          the export (Route A, done) and the live service (Route B, done)
    GPU-EXPORT-BRIEF.txt                    the current export brief, the one to send for a re-export
    GPU-INFERENCE-BRIEF.md                  the Route B brief: stand the inference service up on the school GPU box
    GPU-SERVER-HANDOFF.md                   SUPERSEDED first export brief, kept as a record
    GPU-SERVER-PROMPT.txt                   SUPERSEDED condensed version of that brief
    web_export_handoff.md                   training-side facts: configs, class list, frame sizes
    guide.md                                in-progress guide to serving the website and model from the cslab01 GPU box over one SSH tunnel: decisions, plan and status
    SKETCH-INVENTORY.md                     the prototype documented, with its conflicts with the thesis
```

Generated or untracked: `dist/` (build output), `node_modules/` (dependencies), `.smoke.cjs` and `.api-check.cjs` (suite bundles), `bundle/` and `wheelhouse/` (offline packaging output), `box.env` and `.env.local` (local secrets and settings), `__pycache__/` (Python caches), and the git-ignored `local/` folder. Repeated family: the 25 files in `src/components/` follow one pattern, a single default-exported function component per file with its props contract in `docs/COMPONENTS.md`.

---

## 8. Verification

Run on 2026-11-21: `npm run build` (1.45 s), `npm run smoke` (10 checks), `npm run canvas-check` (12 guards) and `npm run api-check` (57 assertions) all pass; `npm run verify` chains them. A second layer, the browser scripts, drove headless Chrome against the dev server: both routes render at 1440 px and 390 px with no console errors and no horizontal overflow, and the console was driven end to end (Predict, threshold filtering, display modes, upload).

- **Smoke** (`npm run smoke`, 10 checks): renders Overview, Console and the `App` shell at `/` and at `/console` to a string with `react-dom/server` (4 renders), then 6 required-text checks (52.98, 58.78, ConvNeXt-S, 8,151, Shades of Gray and red compensation named). Fails on any fabricated or wrong figure ("68 ms", "1,174 m", "Mask area", "Class 10", "Class 11", "Class 15", Latin class names, `undefined`, `NaN`) and on ConvNeXt-T or a "480 × 360" on any page
- **Canvas** (`npm run canvas-check`, 12 guards): drives `drawOverlay` against a recording mock context; chiefly that no invented mask is ever drawn over a real photograph (a real frame with an instance shape and no polygon draws no fill), plus pixel coordinates rejected, one bad polygon skipped without losing the good ones, and the display-mode and mask switches honoured
- **API** (`npm run api-check`, 57 assertions): 17 on the envelope, `lookup` and `listFrames` (a real result keeps `instances`, `semantic`, polygons and native size; a real result is not flagged simulated and carries no spurious notice; defaults are an array and null, not undefined; a simulated result is still labelled and carries a notice), then 5 per demo frame across all eight (boxes are fractions, class ids in 1-20, scores sorted, shares sum ≤ 100, native size present); the regression it exists for is an upload branch that silently dropped `semantic` and `size`
- **Shoot** (`npm run shoot`): screenshots every route at 1440 px and 390 px and lists under `PROBLEMS` any console error or warning, page error, failed request or horizontal overflow; it also reports each canvas's size and whether its first pixels are blank, which catches an overlay that never drew
- **Interact** (`npm run interact`, 26 `check(` calls, 25 per pass): the only suite that exercises behaviour rather than shape; the render and contract suites cannot catch a run that produces nothing or a slider wired to nothing. It checks the console layout (frame visible without scrolling, three columns in order, instructions present, Predict below the frame, demo frames hidden until Choose photo opens a modal dialog that offers them, exactly one file input outside the dialog, the frame not moving when it opens, and Escape closing it; it also aborts with a clear message if the app did not mount), presses Predict, checks that results replace the empty state and that class names are real JODD names, lowers the threshold to 0.05 and requires more rows, cycles the three display modes, and uploads a 1 × 1 PNG. Which assertion that last one makes depends on the environment, so it asks `/api/health` rather than pattern-matching the page: with no service attached it requires the polite no-checkpoint message rather than a crash, and with one attached it requires the upload NOT to be refused, leaving the success path to `upload-check`. "Attached" means `inferenceReachable` is true, not merely that `MANTANET_INFERENCE_URL` is set, and a handled 502 or 503 from `/api/predict` (the browser logs the status as a console error) is not counted as a page error
- **Upload-check and stand-ins** (`npm run upload-check`): the suite's method is to upload a stored frame and compare the answer with `src/data/predictions.json`. A stand-in service that replays that file answers `/health` and `/predict` exactly like the real one and reproduces the export perfectly, because the export is what it replays; one was left running on port 8001 and went unnoticed for an entire session, during which the suite "passed" and proved nothing. So the script now prints which service answered (`device` and `version`) and refuses to run, exit 1, when that service names itself a stand-in (`stand-in`, `fake`, `mock` or `dummy`), unless `MANTANET_ALLOW_STANDIN=1` is set to check the UI against a double on purpose. Reachability and identity are also shown in the console's Run status panel (a `Service:` line and a warning pill) and by `npm start`

`overflow` is a diagnostic that names the offending elements when `shoot` reports overflow; it is not part of `verify:browser`.

Commands:

```
npm run build
npm run smoke
npm run canvas-check
npm run api-check
npm run verify
npm run dev               # in one terminal, for the browser scripts
npm run shoot
npm run interact
npm run overflow
npm run upload-check      # also needs `npm run dev:api` and a reachable service; skips otherwise
npm run verify:browser    # shoot, then interact, then upload-check
```

Verified on 2026-11-21: the service in `inference/` runs on GPU 1 with the model on `cuda:0`, and the console predicted uploaded images through it over an SSH forward. `npm run upload-check` reproduces the stored export through the live chain to within 0.03 px on boxes and 1e-4 on scores. The `adapter.py` in this repo is the implementation that runs there (`docs/GPU-INFERENCE-BRIEF.md`; evidence in `inference/acceptance/`).

Not verified: nothing has been tested on a physical device or in any browser other than headless Chrome (Safari and Firefox are untried); there is no public deployment to test, and a public deployment cannot reach an SSH-forwarded service, so live uploads mean running the console locally. Passing suites show that the data, contract, render and interaction paths hold; the stored frames' accuracy is the thesis metric's, not something these suites measure.

---

## 9. Results

Headline, JODD test split (2,440 frames, mean of 3 runs, seeds 0-2): **AP 52.98** (AP@[0.50:0.95], 20 classes) and **mIoU 58.78** (21 classes including background). Every figure below comes from `src/data/results.js`; the page code never computes a result.

**RUOD detection** (Table 4.4, p. 47). MantaNet ranks 1st of 15 methods by AP. The thesis tabulates 15 methods; only the rows below are transcribed, so the table is partial (`RUOD.complete === false`) and — marks a value not transcribed here.

| Method | AP | AP50 | AP75 | APS | APM | APL |
|---|---|---|---|---|---|---|
| **MantaNet** | **61.54** | **87.00** | **67.68** | **16.06** | **48.06** | **67.17** |
| EDB-Net | 58.30 | — | — | 19.00 | — | — |
| TOOD | 55.10 | — | — | — | — | — |
| UDMDet | — | — | — | 19.20 | — | — |
| U-DECN | — | — | — | 18.20 | — | — |

MantaNet leads on AP, AP50, AP75, APM and APL. On small objects (APS) it places 4th behind UDMDet 19.20, EDB-Net 19.00 and U-DECN 18.20: the weakest axis, named as future work. Plain TOOD, the same detection head without the multicolor streams or the segmentation task, scores 55.10; the framework adds 6.44 AP on top of its own head.

**SUIM segmentation** (Table 4.5, p. 48). MantaNet ranks 1st of 11; all 11 rows are transcribed.

| Method | mIoU |
|---|---|
| **MantaNet (ConvNeXt-S)** | **83.41** |
| Swin | 80.70 |
| SegFormer | 80.57 |
| DDRNet | 73.44 |
| USS-Net | 72.09 |
| PIDNet | 71.46 |
| DeepLabV3+ | 71.03 |
| PSPNet | 69.76 |
| FCN | 66.40 |
| SeaFormer | 65.23 |
| UNet | 56.12 |

MantaNet leads the best transformer in the table (Swin) by 2.71 mIoU while being CNN-only by design.

**Colour streams** (Table 4.2, p. 45; AP / mIoU / sum, where sum = AP + mIoU).

| Streams | AP | mIoU | Sum |
|---|---|---|---|
| RGB only | 51.43 | 57.68 | 109.11 |
| **RGB + red-comp + Shades of Gray (reported)** | **52.98** | **58.78** | **111.76** |
| Lab + HSV + YCbCr | 52.89 | 58.29 | 111.18 |
| red-comp + Shades of Gray + Retinex | 52.39 | 58.77 | 111.16 |

The multicolor stack costs +0.514 M parameters on a 60.17 M single-stream baseline (0.9%, 1.01×). The reported arm's third stream is Shades of Gray (Minkowski p = 6): the run config names it `grayworld`, but the function behind that key computes p = 6, so the manuscript's label is accurate (section 2.2). The other arms are transcribed from the manuscript and their stream labels are unverified against their configs.

**Multi-task vs single-task** (Table 4.3, p. 46). — marks a value the thesis does not tabulate.

| Mode | AP | mIoU |
|---|---|---|
| **Multi-task (reported)** | **52.98** | **58.78** |
| Detection only | 51.68 | — |
| Segmentation only | — | 57.60 |

Training both heads together beats training either alone: +1.30 AP and +1.18 mIoU.

**Loss weighting** (Table A.1, p. 54).

| Weights | AP | mIoU |
|---|---|---|
| 0.5 · det + 0.5 · seg | 51.89 | 58.81 |
| **0.7 · det + 0.3 · seg (reported)** | **52.98** | **58.78** |
| 0.3 · det + 0.7 · seg | 50.90 | 58.69 |

mIoU is nearly flat across all three while AP is not: weighting detection higher costs 0.03 mIoU and buys 1.09 AP.

**Backbone capacity** (Table A.2, p. 55).

| Backbone | AP | mIoU |
|---|---|---|
| ConvNeXt-T | 48.95 | 54.77 |
| **ConvNeXt-S (reported)** | **52.98** | **58.78** |

The larger trunk is worth +4.03 AP and +4.01 mIoU, the single biggest factor tested.

**Augmentation stack** (Table A.3, p. 56).

| Stack | AP | mIoU |
|---|---|---|
| Augmentation off | 47.79 | 58.16 |
| **Augmentation on (reported)** | **52.98** | **58.78** |

Augmentation moves detection by +5.19 AP and segmentation by only +0.62 mIoU.

Limits stated by the thesis: small objects are the weak axis (tenth-percentile instance about 14 px); the five tail classes hold 19-42 training instances each (1.7% of the split); one dataset only; no biological or ecological claims; the deployed system's accuracy and latency are unmeasured; organisms outside the 20 classes are untested.

---

## 10. Code: the source modules

| Module | Contents |
|---|---|
| `src/App.jsx` | `App` (default) |
| `src/components/Button.jsx` | `Button` (default) |
| `src/components/DropZone.jsx` | `DropZone` (default) |
| `src/components/Empty.jsx` | `Empty` (default) |
| `src/components/Footer.jsx` | `Footer` (default) |
| `src/components/FrameCanvas.jsx` | `FrameCanvas` (default) |
| `src/components/Icon.jsx` | `Icon` (default) |
| `src/components/InstanceTable.jsx` | `InstanceTable` (default) |
| `src/components/Logo.jsx` | `Logo` (default) |
| `src/components/Modal.jsx` | `Modal` (default) |
| `src/components/Nav.jsx` | `Nav` (default) |
| `src/components/Panel.jsx` | `Panel` (default) |
| `src/components/Pill.jsx` | `Pill` (default) |
| `src/components/Pipeline.jsx` | `Pipeline` (default) |
| `src/components/Progress.jsx` | `Progress` (default) |
| `src/components/ScrollToTop.jsx` | `ScrollToTop` (default) |
| `src/components/Seg.jsx` | `Seg` (default) |
| `src/components/ShareBar.jsx` | `ShareBar` (default) |
| `src/components/Slider.jsx` | `Slider` (default) |
| `src/components/StageLine.jsx` | `StageLine` (default) |
| `src/components/StatRow.jsx` | `StatRow` (default) |
| `src/components/Switch.jsx` | `Switch` (default) |
| `src/components/Thumb.jsx` | `Thumb` (default) |
| `src/components/Tile.jsx` | `Tile` (default) |
| `src/components/Todo.jsx` | `Todo` (default) |
| `src/components/TopKChart.jsx` | `TopKChart` (default) |
| `src/data/class_names.json` | data, no exports: class id to name |
| `src/data/classes.js` | `BACKGROUND_ID`, `TIERS`, `CLASSES`, `UNNAMED_IN_THESIS`, `byId`, `classLabel`, `classColor`, `isUnnamedInThesis`, `CLASS_COUNT`, `SEG_LOGIT_COUNT`, `NAMED_IN_THESIS_COUNT` |
| `src/data/frames.js` | `MODEL_CANVAS`, `FRAMES`, `SIM_STAGE_MS`, `SIM_TOTAL_MS`, `SCORE_FLOOR`, `MAX_DETS`, `DEFAULT_THRESHOLD`, `DEFAULT_OPACITY`, `frameById`, `frameAspect`, `organismShare`, `hitDetectionCap` |
| `src/data/model.js` | `MODEL`, `PIPELINE`, `DATASET` |
| `src/data/predictions.json` | data, no exports: the real export, imported by `frames.js` |
| `src/data/results.js` | `HEADLINE`, `ABLATION_STREAMS`, `ABLATION_TASKS`, `ABLATION_LOSS`, `ABLATION_BACKBONE`, `ABLATION_AUG`, `ABLATIONS`, `RUOD`, `SUIM`, `BENCHMARKS`, `LIMITATIONS` |
| `src/lib/api.js` | `predictFrame`, `predictUpload`, `getHealth` |
| `src/lib/canvas/color.js` | `hex2rgb`, `mix`, `rgba` |
| `src/lib/canvas/overlay.js` | `polygonPath`, `drawOverlay`, `drawImageLetterboxed` |
| `src/lib/canvas/prng.js` | `mulberry` |
| `src/lib/canvas/scene.js` | `drawScene` |
| `src/lib/canvas/shapes.js` | `SHAPES`, `shapePath` |
| `src/lib/format.js` | `DASH`, `metric`, `score`, `scoreShort`, `pct`, `count`, `boxToPixels`, `boxLabel`, `delta` |
| `src/lib/useFrameImage.js` | `useFrameImage` |
| `src/main.jsx` | none; mounts the app |
| `src/pages/Console.jsx` | `Console` (default) |
| `src/pages/Overview.jsx` | `Overview` (default) |
| `src/routes.js` | `ROUTES`, `LEGACY_HASHES` |
| `src/styles/base.css` | stylesheet, no exports |
| `src/styles/components.css` | stylesheet, no exports |
| `src/styles/tokens.css` | stylesheet, no exports |
| `api/_lib/store.js` | `CHECKPOINT`, `INFERENCE_URL`, `MODEL_DESCRIPTOR`, `INPUT_DESCRIPTOR`, `SEG_DESCRIPTOR`, `listFrames`, `lookup`, `envelope`, `fail`, `preflight` |
| `api/frames.js` | `handler` (default) |
| `api/health.js` | `handler` (default, async) |
| `api/predict.js` | `handler` (default, async) |
| `scripts/_env.mjs` | `ROOT`, `loadEnvFile`, `loadEnv` |
| `scripts/tunnel.mjs` | `tunnelConfig`, `probeLocal`, `tunnelUp`, `describeService`, `looksLikeStandIn`, `startTunnel` |
| `scripts/dev-all.mjs` | none; runs on import (`npm start`) |
| `inference/adapter.py` | `MODEL_AVAILABLE`, `WHY_UNAVAILABLE`, `CHECKPOINT_PATH`, `load_model`, `preprocess`, `infer` |
| `inference/app.py` | `app`, `PredictRequest`, `health`, `predict` |
| `inference/contract.py` | `ContractError`, `NUM_CLASSES`, `FRAC_TOL`, `SHARE_SUM_TOL`, `validate_instances`, `validate_semantic`, `mask_to_polygons` |
| `inference/Dockerfile` | none; container image |
| `inference/README.md` | none; service guide |
| `inference/requirements.txt` | none; dependency list |

Rules kept by the code: all facts live in `src/data/`, so pages and components never hardcode a number; no unmeasured figure is ever displayed (no latency, FPS, precision, recall, F1, Dice, pixel accuracy or per-class AP/IoU), and a value the thesis does not tabulate renders as `DASH`, never zero; no invented mask is drawn over a real frame, since a silhouette exists only on a simulated frame and a real frame draws a mask only from `semantic[].polygons`; coordinates are fractions of the frame's native size, never pixels and never fractions of the 640 × 480 canvas; the third stream is Shades of Gray (p = 6) and the backbone is ConvNeXt-S.

---

## 11. Attaching the trained model

### 11.1 Two routes

Uploads become real by attaching a checkpoint; the response shape is identical either way, so the React app needs no change. **Route A is done**: stored predictions for eight JODD test frames, exported on 2026-11-21 from `best.pth` (epoch 35, seed 1) and wired in (`docs/MODEL-SETUP.md`; re-export with `docs/GPU-EXPORT-BRIEF.txt`): zero risk on stage, real model output, no upload path. **Route B is done**: the live service in `inference/` answers any uploaded image. It runs on the school GPU box (GPU 1, `cslab01`) and is reached over an SSH forward; it is not deployed anywhere public, so it depends on that network path and on the box being up (`docs/MODEL-SETUP.md`). The two are not exclusive.

### 11.2 The inference service

The service in `inference/` still boots when the model cannot load: `GET /health` then reports `model_available: false` with a reason, and `POST /predict` returns `503 NO_CHECKPOINT`. On the GPU box `/health` reports `model_available: true` on `cuda:0`.

```
cd inference
pip install -r requirements.txt
uvicorn app:app --port 8000
```

`adapter.py` is the one seam, and the block between `EDIT BELOW` and `EDIT ABOVE` (`load_model`, `preprocess`, `infer`) is now filled in. It execs the thesis evaluation code from a pinned copy of the training notebook (`build_model`, `decode_detections`, `decode_semantic` and the box-mapping lines of `evaluate`), loads the epoch-35 seed-1 checkpoint, and asserts epoch, seed and two md5s at startup. Only `preprocess()` repeats eval code. Everything outside the block, `app.py` and `contract.py` are unchanged. All output coordinates are fractions of the original image, validated by `contract.py` on every request. Evidence: `inference/acceptance/acceptance_test.py` replays the eight Route A frames through the live service and `inference/acceptance/acceptance_test.out` records PASS on all eight (worst disagreement 1e-4 in confidence, 0.04 px in a box, 0.005 percentage points in a semantic share). Do not re-implement resize, normalisation, score or NMS: that degrades results with no error anywhere. The guarded import raises if `torch.cuda.is_available()` is False, so on a CPU-only host the service starts but reports `model_available: false`; a CPU host needs an edit to `adapter.py`. Operating it (start, stop, reinstalling packages after a container restart) is in `docs/MODEL-SETUP.md`.

Service limits: JPG or PNG, 12 MB after decoding (`413 TOO_LARGE`), invalid image `415 BAD_IMAGE`, adapter output violating the contract `500 CONTRACT_ERROR`, any other failure `500 INFERENCE_ERROR`; one worker, CUDA required.

### 11.3 Wiring the console

| Variable | Set on | Effect |
|---|---|---|
| `MANTANET_INFERENCE_URL` | Vercel project, or `.env.local` | base URL of the running service, no trailing slash; `api/predict.js` appends `/predict`; unset, uploads return `503 NO_CHECKPOINT` |
| `MANTANET_CHECKPOINT` | Vercel project, or `.env.local` | checkpoint name read by `api/_lib/store.js`; unset, `model.checkpoint` is null and a stored frame is answered with `source: "stored"`; `simulated` follows the frame (false for the real export), not this variable |

`MANTANET_CHECKPOINT` is read twice with two meanings: a name in `api/_lib/store.js` (reported as `model.checkpoint` and choosing `source`), a file path in `inference/adapter.py`. An unreachable or failing service returns `502 INFERENCE_FAILED` from the API. `GET /api/health` reports both questions separately: `inferenceUrlConfigured` means only that the variable is set, while `inferenceReachable` (true, false, or null when no URL is configured) comes from probing `${MANTANET_INFERENCE_URL}/health` (2.5 s timeout, cached for 4 s) and `inferenceService` carries the `device`, `version` and `modelAvailable` the service reported, or null. The Run status panel reads these, so a closed forward shows "Precomputed" rather than claiming live inference. The HuggingFace Docker Space option listens on port 7860 (`inference/Dockerfile`, CPU basic tier) and would need `adapter.py` edited for a CPU host first; the free tier sleeps when idle, so call `/health` and wait for `model_available` before a demo.

### 11.4 Why the model runs on neither Vercel nor the browser

The model is 60.68 M parameters, roughly 240 MB of weights. Vercel functions have no GPU and a hard unzipped size limit that the PyTorch CPU wheel alone exceeds; a browser would download about 240 MB before the first frame; the demo machine has no GPU. Hence a separate service called over HTTP, with Vercel serving only the UI and stored predictions; inference time on that service is unmeasured, and the console shows none.

---

## 12. Environment, reproducibility, troubleshooting

- **Environment**: Node 18 or later (Vite 5 requirement; developed on v24.22.2); `package-lock.json` is committed to pin the install; pinned dependencies: `react` 18.3.1 and `react-dom` 18.3.1 exact, `react-router-dom` ^6.26.0, `vite` ^5.4.0, `@vitejs/plugin-react` ^4.3.1; `esbuild` for `smoke` and `api-check` arrives through Vite; `puppeteer-core` ^25.18.1 (dev dependency) for the browser scripts, with Chrome installed separately; Python side: `inference/requirements.txt` (fastapi, uvicorn, pillow, numpy, opencv-python-headless, python-multipart; torch deliberately unpinned), Python 3.11 in the Dockerfile
- **Speed**: `npm run build` completes in 1.45 s (`dist/` JS 270.04 kB, 90.16 kB gzipped, measured 2026-11-21; the JPEG frames in `public/frames/` add 370 kB); the console renders instantly because nothing is computed client-side beyond canvas drawing
- **Reproducibility**: the data modules in `src/data/` are the single source of truth; the eight frames are a fixed export, so a given frame always shows the same boxes and regions; the procedural scene (seeded `mulberry` PRNG, one seed per frame) is only a fallback if a photograph fails to load; the exported checkpoint is run `..._s1` (seed 1, best epoch 35, annotation set 11-02-26)
- **Environment variables** (read from `.env.local`, then `.env`, by `scripts/_env.mjs`; a variable already in the real environment wins; `.env*` is git-ignored, so the box's addresses and account name live only there):

  | Variable | Read by | Meaning |
  |---|---|---|
  | `MANTANET_INFERENCE_URL` | `api/`, `dev-api` | base URL of the inference service, no trailing slash; with the forward open, `http://localhost:8001` (section 11.3) |
  | `MANTANET_CHECKPOINT` | `api/`, `inference/adapter.py` | checkpoint name for the `model` descriptor (API) or file path (service); section 11.3 |
  | `MANTANET_SSH_USER` | `tunnel` | account on the GPU box, written `<user>` in the docs |
  | `MANTANET_SSH_HOSTS` | `tunnel` | comma-separated box addresses, tried in order: `<lan-address>,<wan-address>`, LAN first so it works on campus and falls through to the WAN address off it |
  | `MANTANET_TUNNEL_REMOTE` | `tunnel` | the container as the box sees it, default `172.17.0.2:8001` (the Docker bridge address, not localhost; see `docs/MODEL-SETUP.md` B2a) |
  | `MANTANET_TUNNEL_PORT` | `tunnel` | local end of the forward, default `8001` |
  | `MANTANET_SSH_KEY` | `tunnel` | optional path to a private key; adds `-i` and `IdentitiesOnly=yes` to ssh |
  | `MANTANET_ALLOW_STANDIN` | `upload-check` | set to `1` to let the upload suite run against a service that names itself a stand-in (section 8) |

  How `tunnel` connects: it tries key auth first with `BatchMode=yes`. If that fails within 6 seconds and there is a terminal, it retries the same host with the password prompt allowed; otherwise it moves to the next host. It reconnects on drop.
- **Deployment**: the deploy target is the school GPU box (`cslab01`), not a public host. The console and the model both run on the box, each bound to `127.0.0.1`, so a laptop needs nothing but `ssh` and a browser: `npm run bundle` assembles everything that travels, `scripts/serve.sh` starts the model container and the Node web server on the box behind `scripts/gpu-guard.sh`, and one forward (`ssh -N -L 3200:127.0.0.1:3200 <user>@cslab01`) puts it on http://localhost:3200. Status: every piece is written and the laptop-side pieces are tested, but the box side has not been run yet, and the blocker is `scripts/box-check.sh`, which supplies the four `box.env` values that cannot be guessed (the training image name, the host path behind `/workspace/gian`, and the GPU UUID and index). `vercel.json` is kept and still works (`npx vercel` for a preview, `npx vercel --prod` for production: Vite preset, `npm run build`, output `dist/`, every non-`/api` path rewritten to `index.html` so client-side routes survive a refresh), but Vercel has no GPU and can only ever serve the stored predictions, so it is not the deliverable
- **Common errors**:
  - npm from Git Bash exits 0 and installs nothing: use PowerShell for every Node command and confirm `node_modules/` exists afterwards
  - `Only JPG and PNG are supported.`: the upload button and the frame-area drop target accept `image/jpeg` and `image/png` only; convert the file
  - `No checkpoint is attached, so uploaded images cannot be predicted.`: `503 NO_CHECKPOINT`; start the inference service and set `MANTANET_INFERENCE_URL`, then redeploy or restart
  - `Inference endpoint returned <status>.` or `Could not reach the inference endpoint`: `502 INFERENCE_FAILED`; check the service with `/health`, wake a sleeping Space, confirm the URL has no trailing slash
  - `[overlay] polygon coordinates outside 0-1; expected fractions of the frame, got pixels?`: a polygon was exported in pixels; divide by the frame's native width and height, then re-export
  - API calls fail under plain `npm run dev`: expected with nothing on port 3000; start `npm run dev:api`. The client falls back to bundled data and labels the output `bundled`
  - ssh exits 255 with `Permission denied (publickey,password)`: the box accepts a key or a password and ssh had neither to offer. No key of yours is installed on the box by default, so key auth fails and, with no terminal to prompt on, there is no password either. Run `npm start` in your own terminal window so the password prompt appears inline, or install a key and set `MANTANET_SSH_KEY` (`docs/MODEL-SETUP.md`, "Make it unattended")
  - the forward appears to hang for about 45 seconds and then prints `tunnel NOT up`: usually a password prompt with nothing to type into, which looks exactly like a network hang. A password prompt needs a real terminal; started from a script or a hidden window there is none. Run `npm start` in a visible terminal, or install a key. If the prompt was not the cause, the other checks are that this machine can reach the box, that the container is running and that uvicorn is running inside it (it does not survive a container restart; `docs/GPU-INFERENCE-BRIEF.md`)
  - `tunnel already up on port 8001: ...` naming a stand-in (`!! That is a STAND-IN, not the trained model`): something other than the real service is listening on the port, and `npm start` leaves it alone. A stand-in that replays `src/data/predictions.json` answers `/health` and `/predict` like the real service and reproduces the stored export perfectly, so uploads and `upload-check` appear to work and prove nothing. Stop whatever holds the port (find it with `netstat -ano` in PowerShell), then run `npm start` again. `upload-check` refuses to run against it unless `MANTANET_ALLOW_STANDIN=1`
  - OpenCV import error on a slim image: install `libglib2.0-0` and `libgl1` and use `opencv-python-headless` (the Dockerfile does both)
- **Logs**: Vite and the scripts print to the terminal (`ok` or `FAIL` per check); the service logs through Python `logging` to stdout, including a traceback for every `CONTRACT_ERROR` and `INFERENCE_ERROR`; the browser console carries the `[overlay]` warning; no log files are written (`*.log` is git-ignored)
