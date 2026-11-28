<!--
PROVENANCE. The first draft of this brief was written from the web-app side, blind to the
GPU machine. Claude Code on GPU 1 read the actual workspace and revised it on 2026-11-21.
This is that revision, and it is authoritative. Three things it corrected that the blind
draft got wrong, all of which would have produced quietly degraded output:

  * There is no importable `src/` package. The model, decoders and eval code exist only as
    `%%module src.*` cells inside one notebook, and must be exec'd the way cell 4 does.
  * preprocess() must NOT apply ImageNet mean/std. The model normalises each colour stream
    internally; doing it again outside corrupts every prediction. `inference/adapter.py`
    carried the wrong instruction and has been fixed.
  * The box has no internet, so the ConvNeXt-S ImageNet weights and the torch.hub ViT call
    both need local handling before the model will build at all.

A later pass on 2026-11-21 read notebook cells 61, 63 and 65 for side effects and added
the "run only these cells" rule in section 3b: cell 63 creates a directory under outputs/.
-->

> This brief was carried out on 2026-11-21. The service passed the section 6 acceptance test on all eight frames.
> Evidence is in `../inference/acceptance/`; the resulting state and how to operate it are in `MODEL-SETUP.md`.

# Handoff: stand up the MantaNet inference service on GPU 1

You are Claude Code running in a Jupyter terminal inside the PyTorch container on
GPU 1 (cslab01). The thesis workspace is mounted at `/workspace`, and the project
root is **`/workspace/gian`**. You have no context on the web app that will call
your service, and you need none: this document stands on its own.

**Build one thing:** a running HTTP service that takes an uploaded image and
returns MantaNet's predictions. Do not build a web app, a UI, a training script or
a batch processor.

---

## 0. Background

MantaNet is a multi-task CNN from an undergraduate thesis:

- **Backbone:** one ConvNeXt-S trunk, fed by three colour streams (RGB, red-channel
  compensation, Shades of Gray) that are fused by a 1×1 conv at C2.
- **Neck and heads:** an FPN, a TOOD detection head over 20 JODD classes, and a
  Semantic-FPN segmentation head with 21 logits.
- **Reported score:** test **AP 0.5298 ± 0.0018 / mIoU 0.5878**. That is the mean
  of **three seeds**. The service runs **one** of them, **seed 1: AP 0.5297 /
  mIoU 0.5835**. If anyone asks which number the service corresponds to, it is
  that one.

A React console already displays real output for eight frames exported from this
machine. What it can't do yet is predict on an uploaded image. That needs a live
model behind an HTTP endpoint, which is your job.

---

## THE SINGLE MOST IMPORTANT RULE

**Reuse the evaluation code that produced the thesis numbers: its model definition,
its forward call and its post-processing. Do not write your own resize,
normalisation, scoring or NMS logic.**

A hand-rolled copy silently degrades the output, and the console would then show
results worse than the thesis claims, with no error anywhere. The comparison test
in section 6 is what proves you followed this rule.

### Read this first: the eval code is not an importable package

There is **no `src/` directory on disk.** The model, decoders and eval code exist
only as `%%module src.*` cells inside one notebook:

```
/workspace/gian/notebooks/mantanet/mantanet_v20_marinenet_cnnonly.ipynb
md5 1aa6680a0e1b901cfc3e9f9b4260b0a2   (the version that produced the reference output)
```

Cell 4 defines a cell magic, `%%module <name>`, that execs each such cell into an
in-memory module registered in `sys.modules`. A plain Python process such as
uvicorn can't `import src.models` until something does the same thing. **You do
it, in `adapter.py`, without Jupyter.** Section 3 gives the loader. This is not
"reconstructing from the paper": it runs the notebook's own source, byte for byte.

The same mechanism was used for the earlier export, which reproduced the thesis
numbers to 1e-6. See `/workspace/gian/scripts/export_web_console.py` and
`/workspace/gian/exports/web_console_2026-11-21/HANDOFF.md`.

**If the notebook's md5 doesn't match the one above, stop and report it.** The
training drivers rewrite this file between runs.

---

## 1. What you are given

The human copies these onto the machine before you start:

```
/workspace/inference/
  app.py            the FastAPI service       DO NOT EDIT
  contract.py       response validation       DO NOT EDIT
  adapter.py        the model plug-in point   the file you edit
  requirements.txt  dependency list           read the note in section 2

/workspace/inference/reference/     copied from /workspace/gian/exports/web_console_2026-11-21/handback/
  predictions.json          known-good output for eight frames
  JODD-01.jpg … JODD-08.jpg those eight frames, original JPEG bytes, native size
```

If `reference/` is missing, copy it yourself from the `handback/` path above. It is
read-only material.

`app.py` already handles base64 decoding, EXIF orientation, size limits, the
request lock, threshold filtering, error codes and contract validation. Until
`adapter.py` is edited, the service still boots and answers `503 NO_CHECKPOINT`,
which is a useful way to confirm the plumbing before the model is in.

---

## 2. Environment: four things that will bite you

1. **Do not pip install torch.** This container already has a CUDA build
   (torch 2.12.1+cu132). Installing over it silently breaks GPU access. Install
   everything else:

   ```
   pip install --break-system-packages fastapi "uvicorn[standard]" pillow numpy \
       opencv-python-headless python-multipart requests
   ```

   The container runs with `--rm`, so installs vanish when it exits. Either
   reinstall each session or bake them into the image, and say which you did.

2. **No internet.** `torch.hub` downloads fail. Building the model has two
   consequences:
   - The notebook's `build_branches` unconditionally calls
     `torch.hub.load("facebookresearch/dinov2")`. **Notebook cell 65 replaces it
     with an offline stub** (the ViT is discarded in `cnn_only` mode anyway). You
     must run cell 65 before building the model, or startup fails.
   - `build_model(..., pretrained=True)` loads ImageNet ConvNeXt-S weights from
     `~/.cache/torch/hub/checkpoints/convnext_small-0c510722.pth`. If that file is
     missing (a fresh `--rm` container), copy it from
     `/workspace/gian/weights/convnext_small-0c510722.pth`. The checkpoint
     overwrites every one of those weights afterwards; they only have to exist for
     the build call.

3. **Port.** Host port 8000 is Jupyter. Bind the service to **0.0.0.0:8001**. Run
   `hostname -i` and put the container IP in your report; the human needs it for
   the SSH forward. **Never publish port 8001** beyond the Docker bridge, because
   the endpoint has no authentication.

4. **Keep it running.** Run it under `screen` or `nohup` so it survives the
   terminal closing.

---

## 3. Edit `adapter.py`

Edit only the block between `EDIT BELOW` and `EDIT ABOVE`. It has three functions,
and you set `MODEL_AVAILABLE = True` once your guarded import succeeds. Also set
the `DEVICE` flag near the top of the file to the device you put the model on;
`/health` reports it.

| function | contract |
|---|---|
| `load_model()` | Build the network, load the checkpoint, `eval()`. Called once at startup. |
| `preprocess(pil_image)` | RGB PIL image at original size → whatever `infer()` needs, keeping the original W, H. |
| `infer(model, prepared)` | Returns `(instances, semantic)`, exactly as section 4 specifies. |

### 3a. Pin the notebook, then load its modules

Copy the notebook into `/workspace/inference/mantanet_v20_pinned.ipynb`, assert its
md5 is `1aa6680a0e1b901cfc3e9f9b4260b0a2`, and load **from the copy**. Never read
the live file at runtime: a training driver may rewrite it, and the service would
silently change model code on its next restart.

The loader does what cell 4's magic does:

```python
import json, sys, types, linecache, hashlib
from pathlib import Path

PINNED = Path("/workspace/inference/mantanet_v20_pinned.ipynb")
assert hashlib.md5(PINNED.read_bytes()).hexdigest() == "1aa6680a0e1b901cfc3e9f9b4260b0a2"
NB = json.loads(PINNED.read_text())
CELLS = ["".join(c["source"]) for c in NB["cells"]]
_PACKAGES = ['src', 'src.data', 'src.engine', 'src.models', 'src.models.heads']

def _get_module(name):                      # verbatim logic from notebook cell 4
    mod = sys.modules.get(name)
    if mod is None:
        mod = types.ModuleType(name)
        mod.__file__ = f"<notebook:{name}>"
        is_pkg = name in _PACKAGES
        mod.__package__ = name if is_pkg else name.rpartition(".")[0]
        if is_pkg:
            mod.__path__ = []
        sys.modules[name] = mod
        parent, _, child = name.rpartition(".")
        if parent:
            setattr(_get_module(parent), child, mod)
    return mod

for p in _PACKAGES:
    _get_module(p)
for src in CELLS:                           # every %%module cell, in notebook order
    if src.startswith("%%module "):
        head, body = src.split("\n", 1)
        mod = _get_module(head[len("%%module "):].strip())
        linecache.cache[mod.__file__] = (len(body), None, body.splitlines(True), mod.__file__)
        exec(compile(body, mod.__file__, "exec"), mod.__dict__)
```

### 3b. Configure the exact arm, then build

**Run only these from the notebook, beyond the `%%module` cells in 3a: cell 61,
cell 65, and the single `build_model(...)` call quoted from cell 66 below.
Nothing else.**

- **Do not run cell 63.** It ends with `exp.output_dir.mkdir(parents=True,
  exist_ok=True)`, which would create `outputs/INFERENCE_SERVICE_DO_NOT_TRAIN/`
  in the shared training outputs. (An earlier export ran it and left exactly such
  an empty directory, which had to be removed.)
- **Do not run cell 66 as a whole.** It calls `set_seed`, which is defined in cell
  63, so running it tempts you into running 63 first. Seeding doesn't affect
  inference with fixed weights. Take only the `build_model(...)` line.

Run the **config cell (cell 61)** in a namespace dict `g`, after replacing these
lines (match on line start, exactly as `scripts/export_web_console.py` does in its
`KNOBS` dict). Assert that every key matched:

```
ARM_NAME   = "INFERENCE_SERVICE_DO_NOT_TRAIN"
ARM_LOSSW = "fixed_73"
ARM_HEAD = "dual"
ARM_SPACES = ("rgb", "redcomp", "grayworld")
ARM_BRANCHES = True
ARM_MULTICOLOR = False
ARM_CNN_ARCH = "convnext_s"
ARM_ANN = "11-02-26"
ARM_CNN_LR = None
ARM_MOSAIC_MODE = "quadrant"
ARM_MOSAIC = 0.5
ARM_RFS    = True
ARM_CP     = 0.5
ARM_SIMPLE = True
ARM_FLIPONLY = False
ARM_BATCH  = 6
ARM_ACCUM  = 1
ARM_SEED   = 1
EPOCHS = 1
MAX_IMAGES = None
```

Before you run cell 61, **read it and confirm it has no side effects**: that it
does not create a run directory under `outputs/`, write a history file, or touch
anything outside the namespace. It is a config cell and should be inert, but you
are running it in a process that sits next to live training. Report what you found.

For reference, a read on 2026-11-21 found this, and your read should agree:

- Cell 61 writes no files and creates no directories. `exp.output_dir` is a plain
  path property; it is created only by cell 63 (`mkdir`) and by `train()`.
- Its one process-wide effect is `multiprocessing.set_start_method("fork",
  force=True)`, which is harmless with `--workers 1` and no DataLoader workers.
- It also sets `src.data.coco_dataset.INPUT_H, INPUT_W = 480, 640` (intended),
  picks `device` (CUDA if available), and prints.

Then:

1. Run **cell 65** (the offline `build_branches` patch) in the same `g`. It refers
   to `model_cfg` from cell 61. It writes no files.
2. Build the model with the call from cell 66:
   `model = build_model(exp.model, pretrained=exp.pretrained, stub_vit=exp.stub_vit).to(device)`
3. Load the checkpoint:

   ```
   /workspace/gian/outputs/c2f_CNNONLY_lossw_fixed_73_convnexts_mosaicquad_ann1102_rfs_rarecp_simple_aug_s1/checkpoints/best.pth
   ck = torch.load(path, map_location="cuda", weights_only=False)
   model.load_state_dict(ck["model"])        # strict; must report no missing/unexpected keys
   model.eval()
   ```

   `ck["epoch"] + 1` must be **35**. Use `best.pth`, not `last.pth`.
   `weights_only=False` is deliberate: this is a trusted local checkpoint that
   carries more than tensors. Do not relax it for any file you did not produce.

After startup, confirm that **no** `outputs/INFERENCE_SERVICE_DO_NOT_TRAIN/`
directory exists. If one does, something ran cell 63 or `train()`: stop and report.

**Do not use `docs/FINAL_MODEL.md` as a reference.** It describes an older model
(0.5/0.5 loss weights, `09-19-26` annotations, AP 0.5181).

### 3c. Preprocessing: the one place you must repeat code, and exactly what to repeat

Eval-time image loading is built into the dataset class
(`CocoDetSegDataset._instances_at_canvas` and `_finalize`, cell 17), which needs a
COCO annotation entry, so it can't be called on an upload. Its eval path is exactly
the following, and `preprocess()` must do exactly this, in this order:

```python
arr = np.asarray(pil_image.convert("RGB"))          # H0 x W0 x 3 uint8, RGB
h0, w0 = arr.shape[:2]
x = cv2.resize(arr, (640, 480), interpolation=cv2.INTER_LINEAR)   # on uint8, BEFORE float
t = torch.from_numpy(np.ascontiguousarray(
        x.astype(np.float32).transpose(2, 0, 1) / 255.0))[None].to("cuda")
# keep (h0, w0); the canvas is (480, 640) = (src.data.coco_dataset.INPUT_H, INPUT_W)
```

- **No mean/std normalisation here.** The model normalises each colour stream
  internally (`src.colorspaces`). Normalising here as well would quietly corrupt
  every prediction.
- **Aspect ratio is not preserved.** The canvas is a full stretch of the frame,
  with no padding and no crop.
- Read `INPUT_W` / `INPUT_H` from `src.data.coco_dataset` after cell 61 has run,
  rather than trusting the literals above. Assert that they are 640 / 480.

The eval code decoded JPEGs with `cv2.imread`. `app.py` hands you a PIL-decoded
image, and the two decoders can differ by a level here and there, so tiny numeric
differences against the reference are expected (section 6).

### 3d. `infer()`: the eval loop body, nothing added

Copy the body of `src.engine.evaluate.evaluate` (cell 57) for one image:

```python
with torch.no_grad():
    out = model(t)
    H, W = t.shape[-2:]                                         # 480, 640
    d = decode_detections(model, out, (H, W), exp.model)[0]    # src.models.decode
    sem = decode_semantic(out, (H, W), exp.model)[0].cpu().numpy()   # canvas-size class map
sx, sy = w0 / W, h0 / H
for box, s, l in zip(d['boxes'].cpu().numpy(), d['scores'].cpu().numpy(), d['labels'].cpu().numpy()):
    x0, y0, x1, y1 = box.tolist()
    px = [x0 * sx, y0 * sy, (x1 - x0) * sx, (y1 - y0) * sy]   # native-pixel xywh, as evaluate() makes it
    # → fractions: px[0]/w0, px[1]/h0, px[2]/w0, px[3]/h0 ; cls = label2cat[int(l)] ; conf = float(s)
```

**Class ids.** Build `label2cat` the way the eval code does:
`cat2label = {cat_id: i for i, cat_id in enumerate(sorted(cat_ids))}`, then invert
it. Take the category ids from
`/workspace/gian/data/ann_11-02-26/test_11-02-26.json` (md5
`33ab8067ab6a61eb9c80f550aab2148e`). The result is `{0:1, 1:2, …, 19:20}`. Assert
it, and state it in your report.

**Segmentation indices.** In `sem`, values **0–19 are the twenty classes** (same
`label2cat`) and **value 20 is background** (`exp.model.background_index`). **Value
0 is `machine`, not background.** Treating 0 as background drops `machine` and
shifts every class by one, and the output still validates and looks plausible. Of
all the possible bugs here, this is the hardest to spot.

**Semantic layer: work on the canvas map, not the original size.** mIoU was scored
on the 480×640 canvas, so:

- For each class value `v` in `np.unique(sem)` except 20:
  `share = 100 * (sem == v).sum() / sem.size`, and
  `polygons = contract.mask_to_polygons(sem == v)`.
- Because the canvas is an unpadded stretch of the frame, canvas fractions equal
  original-image fractions. **Only boxes** are mapped to the original width and
  height; the semantic map is not.
- `mask_to_polygons` divides by the mask's own `h, w` (contract.py lines 142 and
  162), so passing it the 480×640 canvas mask yields canvas fractions and the
  reasoning above holds. **Confirmed from the web-app side; no edit to
  `contract.py` is needed.**

**Scores.** `conf` is the TOOD score, `sqrt(sigmoid(cls) × alignment prob)`, and
`decode_detections` already produces it. Don't substitute anything.

**Floors and caps.** `decode_detections` already applies the eval code's
`score_thr = 0.05`, class-wise NMS at IoU 0.6 and `max_dets = 100`. Keep them;
they produced the reference. **Add no floor of your own** (never 0.5). `app.py`
applies the caller's threshold, and the console has its own slider.

**Never emit** per-instance masks or areas, or any timing, latency or FPS figure.

### 3e. `/health` device reporting

Nothing to edit. `app.py` now reports the real device: it uses `adapter.DEVICE` if
you set it, otherwise asks the model, otherwise says `unknown`. Set `DEVICE` in
`adapter.py` and confirm `/health` shows `cuda:0`.

---

## 4. The response contract

`contract.py` validates every adapter return before it leaves the service.

```python
instances = [{"cls": 7, "conf": 0.9412, "box": [0.1703, 0.5021, 0.3094, 0.2333]}, ...]
semantic  = [{"cls": 7, "share": 12.84, "polygons": [[[0.18, 0.51], [0.22, 0.50], ...], ...]}, ...]
```

| field | rule |
|---|---|
| `instances[].cls` | int 1–20 (COCO category id, via `label2cat`) |
| `instances[].conf` | float 0–1 |
| `instances[].box` | `[x, y, w, h]`, fractions of the **original** image, origin top-left, x+w ≤ 1.001, y+h ≤ 1.001 |
| instances order | conf descending |
| `semantic[].cls` | int 1–20, one entry per class present, never per instance |
| `semantic[].share` | float 0–100, percent of the frame; all shares sum to ≤ 100.01 |
| `semantic[].polygons` | list of contours, each a list of `[x, y]` fraction pairs |
| semantic order | share descending |

---

## 5. Run it

```
nvidia-smi                      # see section 7 first
cd /workspace/inference
nohup uvicorn app:app --host 0.0.0.0 --port 8001 --workers 1 > service.log 2>&1 &
curl http://localhost:8001/health
```

Run exactly **one worker**: more workers would load more copies onto the GPU.
`model_available` must be `true`. If it is `false`, `why_unavailable` says why.

---

## 6. Acceptance test: do not skip this

`reference/predictions.json` is this same checkpoint's output on these same eight
frames, produced through the eval path by an export whose sanity gate reproduced
AP 0.529701 / mIoU 0.583451 to within 1e-6. The JPEGs are the original bytes.
Your service must reproduce it.

```python
import base64, json, requests

ref = {f["id"]: f for f in json.load(open("reference/predictions.json"))}
worst = {"conf": 0.0, "box": 0.0, "share": 0.0}
ok = True
for fid, want in sorted(ref.items()):
    b64 = base64.b64encode(open(f"reference/{want['image']}", "rb").read()).decode()
    got = requests.post("http://localhost:8001/predict",
                        json={"image": b64, "threshold": 0.0}, timeout=120).json()
    assert got.get("ok"), (fid, got)
    gi, wi = got["instances"], want["instances"]
    W, H = want["width"], want["height"]
    print(f"{fid}  instances service {len(gi)} / reference {len(wi)}")
    # compare the confident part in full; the low tail can reorder on near-ties
    for g, w in zip([i for i in gi if i["conf"] >= 0.3], [i for i in wi if i["conf"] >= 0.3]):
        dc = abs(g["conf"] - w["conf"])
        db = max(abs(a - b) * s for a, b, s in zip(g["box"], w["box"], (W, H, W, H)))
        worst["conf"], worst["box"] = max(worst["conf"], dc), max(worst["box"], db)
        flag = "" if (g["cls"] == w["cls"] and dc < 0.01 and db < 2.0) else "   <-- MISMATCH"
        ok &= not flag
        print(f"   cls {g['cls']:>2} vs {w['cls']:>2}  conf {g['conf']:.4f} vs {w['conf']:.4f}  "
              f"box err {db:.2f}px{flag}")
    gs = {s["cls"]: s["share"] for s in got["semantic"]}
    ws = {s["cls"]: s["share"] for s in want["semantic"]}
    for c in sorted(set(gs) | set(ws)):
        d = abs(gs.get(c, 0) - ws.get(c, 0)); worst["share"] = max(worst["share"], d)
        flag = "" if d < 0.5 else "   <-- MISMATCH"
        ok &= not flag
        print(f"   semantic cls {c:>2}: share {gs.get(c, 0):.2f} vs {ws.get(c, 0):.2f}{flag}")
print("worst:", worst)
print("PASS" if ok else "FAIL")
```

**Passing means** all eight frames run, the classes match in order above conf 0.3,
confidences agree within 0.01 (expect about 1e-3), boxes agree within 2 px of the
native frame, and semantic shares agree within 0.5 points. JODD-01 and JODD-02
should both read `100 / 100`, because they hit the eval code's 100-detection cap;
the other six are well under it.

**JODD-08 must still fail.** The model localises two pale glass sponges correctly
but labels both **octopus (0.91, 0.84)**, and the segmentation head also paints
octopus. If JODD-08 comes out correct, you are not running the thesis model.

| symptom | almost certainly |
|---|---|
| every class off by one, or `machine` missing | index 0 treated as background (3d) |
| semantic shows a class that isn't there, or none at all | value 20 not skipped, or 0 skipped |
| boxes right place, systematically stretched | mapped to 640×480 instead of the original W, H |
| coordinates > 1.0, `CONTRACT_ERROR` | pixels returned where fractions are required |
| confidences uniformly off | a raw class score used instead of the TOOD score |
| far fewer instances | a score floor added in the adapter |
| far more than 100 instances | `max_dets` lost, so `decode_detections` isn't being used |
| plausible but not matching, confs off by ~0.05 | preprocessing differs from 3c (normalised twice, float before resize, BGR) |
| `load_model` fails on a hub download | cell 65 patch not applied, or the ConvNeXt-S cache file missing |
| `NameError: set_seed` | you ran cell 66 whole; take only its `build_model(...)` line (3b) |
| `outputs/INFERENCE_SERVICE_DO_NOT_TRAIN/` appeared | cell 63 was run (3b); stop the service, `rmdir` it, report |

**Then post one non-JODD image** (any photo, ideally not 4:3 and larger than
1000 px) and confirm that it returns `ok: true` with every coordinate in range.
That is the path a real upload takes.

---

## 7. Rules of the road

This machine is shared, and training runs may be live.

- Run `nvidia-smi` before loading anything. Also check the newest
  `/workspace/gian/outputs/*/history.jsonl` modification time.
- The service keeps roughly 1–2 GB of GPU memory for as long as it runs. A
  ConvNeXt-S training run peaks around **9.5 GB of 12.3 GB**, so they fit together,
  but only just. **Stop the service before a training run starts**, and say so in
  your report so the human knows.
- **Do not modify** the training code, the notebook, the checkpoint, or anything
  under `/workspace/gian/outputs` or `checkpoints`. You read the notebook (via the
  pinned copy) and the checkpoint. Everything you write goes in
  `/workspace/inference/`.
- Run only the notebook cells listed in 3a and 3b. Several other cells write to
  disk (cell 63 creates the run directory; the Train cell writes checkpoints and
  `history.jsonl`).
- Do not open, edit or re-run the notebook in Jupyter. A notebook open in a tab is
  held in memory, and autosave can overwrite the file.
- `/dev/shm` is only 64 MB in this container. It doesn't affect a single-process
  service, but don't add DataLoader workers.

---

## 8. Report back

1. **The eval/inference functions you reused, by notebook cell and module name**
   (`src.models.decode.decode_detections`, `decode_semantic`,
   `src.models.build_model`, the cell-57 loop body, the cell-4 loader logic, cells
   61 and 65, and the `build_model(...)` line from cell 66), and the **one place
   you repeated code** (3c), quoted. This is checked first.
2. The pinned notebook's md5, the checkpoint path, `ck["epoch"] + 1`, and confirmation
   that `load_state_dict` reported no missing or unexpected keys.
3. Whether cell 61 had any side effect outside its namespace (3b), and confirmation
   that you did not run cell 63 and that no `outputs/INFERENCE_SERVICE_DO_NOT_TRAIN/`
   directory exists.
4. The device the model is on, and `/health`'s full output.
5. The container IP from `hostname -i`, and the port.
6. The **full output** of the section 6 test, including the `worst:` line and
   whether JODD-08 still fails as it should, plus the non-JODD upload result.
7. The `label2cat` mapping and the semantic index convention, as asserted.
8. Any `CONTRACT_ERROR` you hit, and what fixed it.
9. Whether you reinstalled dependencies or baked them into an image.
10. Anything you could not produce, and why.

**Do not report a latency, FPS or inference-time figure.** The thesis does not
measure one and the console will not display one.
