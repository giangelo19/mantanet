> **SUPERSEDED.** This brief predates the corrections the GPU session sent back
> (frames are not 640x480; segmentation is per class, not per instance). Send
> `docs/GPU-EXPORT-BRIEF.txt` instead. Kept only as a record of what was first asked.

# Handoff: export MantaNet predictions for the web console

You are working on the machine that holds the trained MantaNet checkpoint and the training
code. You have no context on the web app that consumes your output, and you do not need
any — this document is torch
torchvision
numpy
opencv-python          # headless variant on the remote box
pycocotools
pillow
scipy
matplotlib
timm                   # imported in mantanet_FINAL.ipynbcomplete on its own.

**Produce three things and hand them back. Do not build a web app, an API, or a UI.**

---

## Background, in four sentences

MantaNet is a multi-task CNN from an undergraduate thesis: one ConvNeXt-S backbone with
three colour-corrected input streams (RGB, red-channel compensation, Shades of Gray), an
FPN, a TOOD detection head over 20 JODD classes, and a Semantic FPN segmentation head over
21 logits. It was trained in plain PyTorch and reports **AP 52.98 / mIoU 58.78** on the
JODD test split. A React console has been built to display its predictions, and it is
currently running on hand-authored placeholder data. Your job is to replace that
placeholder data with real model output on a handful of real frames.

The console machine has **no GPU**, so nothing is computed at display time. You run the
model once, here, and export static results.

---

## THE SINGLE MOST IMPORTANT RULE

**Reuse the evaluation script that produced AP 52.98 / mIoU 58.78.** Import its
preprocessing, its forward call and its post-processing. Do not write fresh resize,
normalization, score or NMS logic.

Rewriting any of that silently degrades the output, and the console would then display
results worse than the thesis claims — with no error to warn anyone. Find the eval entry
point first and build the export around it. If you cannot find it, stop and say so rather
than reconstructing it from the paper.

Reference values from the manuscript, for checking you are on the right path:

| Setting | Value |
|---|---|
| Input canvas | 480 × 640 as (H, W) — i.e. **640 wide, 480 tall** |
| Normalization | ImageNet: mean `[123.675, 116.28, 103.53]`, std `[58.395, 57.12, 57.375]` |
| Resize interpolation | bilinear for images, nearest for masks |
| Detection score | `sqrt(classification score × alignment probability)` |
| Classes | 20 detection, 21 segmentation logits (20 + background) |

If your eval script disagrees with any of these, **your eval script is right** — it made
the reported numbers. Note the discrepancy in your report.

---

## Deliverable 1 — `predictions.json`

Run the model on 6–10 frames and write exactly this structure. Field names and units are a
contract; the console will not work if they differ.

```json
[
  {
    "id": "JODD-01",
    "scene": "Sediment plain",
    "image": "JODD-01.jpg",
    "synthetic": false,
    "instances": [
      {
        "cls": 7,
        "conf": 0.9412,
        "box": [0.1703, 0.5021, 0.3094, 0.2333],
        "share": 5.81,
        "polygon": [[0.18, 0.51], [0.22, 0.50], [0.27, 0.53], [0.20, 0.61]]
      }
    ]
  }
]
```

### Field contract

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Your label for the frame. `JODD-01`, `JODD-02`, … is fine. |
| `scene` | string | Two or three words describing the frame: `"Sediment plain"`, `"Rock outcrop"`, `"Open water"`. Shown as a caption. |
| `image` | string | **Filename only**, no path. Must match the file you hand over. |
| `synthetic` | bool | Always `false` — these are real frames. |
| `cls` | int | JODD class id, **1–20**, matching the dataset's COCO `category_id`. |
| `conf` | float | 0–1, the model's score. Four decimals. |
| `box` | `[x, y, w, h]` | **FRACTIONS of the frame, not pixels.** Origin top-left. `x + w <= 1`, `y + h <= 1`. |
| `share` | float | Percent of the whole frame this instance's mask covers. `5.81` means 5.81%. |
| `polygon` | `[[x, y], …]` | Optional but wanted. The mask outline in the same fractions. See below. |

**Why fractions, not pixels:** the console renders at several sizes (thumbnail, main canvas,
side-by-side compare). Fractions are resolution-independent. Convert with
`x_frac = x_px / 640`, `y_frac = y_px / 480`.

Sort each frame's `instances` by `conf` descending.

### The `polygon` field

The console draws the segmentation mask as a semi-transparent overlay, and lets the user
isolate one instance at a time. To do that faithfully it needs each instance's mask outline
as a polygon rather than a bitmap.

Extract the largest contour per instance and simplify it:

```python
import cv2, numpy as np

def mask_to_polygon(mask, W=640, H=480, max_points=60):
    """Binary mask (H, W) -> list of [x, y] fraction pairs, or None."""
    m = (mask.astype(np.uint8) > 0).astype(np.uint8)
    contours, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        return None
    c = max(contours, key=cv2.contourArea)
    # Simplify until it is small enough to ship in JSON.
    eps = 0.002 * cv2.arcLength(c, True)
    while len(c) > max_points and eps < 0.05 * cv2.arcLength(c, True):
        c = cv2.approxPolyDP(c, eps, True)
        eps *= 1.5
    if len(c) < 3:
        return None
    return [[round(float(p[0][0]) / W, 4), round(float(p[0][1]) / H, 4)] for p in c]
```

If `cv2` is unavailable, `skimage.measure.find_contours` works too. **If extracting
polygons turns out to be difficult, omit the field** — the console falls back to drawing
boxes only, and that is an acceptable outcome. Do not fabricate polygon shapes.

### Choosing the frames

- **Use the test split only.** Never the training split — a panelist may ask, and
  "I showed you training frames" is not a recoverable answer.
- Aim for variety: a crowded seabed, an open-water frame, a rock background, something
  containing the `machine` class, and at least one frame with a rare tail class.
- **Include one frame the model visibly gets wrong**, and note in your report what is wrong
  with it. Being able to show and explain a failure is worth more at a defence than ten
  clean frames.
- Export every instance the model emits above a low floor — score ≥ 0.05. The console has
  its own threshold slider, so do not pre-filter at 0.5 or the slider has nothing to do.

---

## Deliverable 2 — the frame images

For each entry in `predictions.json`, one image file:

- **Exactly 640 × 480 pixels**, matching the canvas the model ran on. Resize with the same
  interpolation your eval script uses.
- JPEG, quality 90, or PNG.
- Filename identical to the `image` field. Flat directory, no subfolders.
- **The raw frame with no annotations drawn on it.** The console draws the boxes and masks
  itself. An image with boxes already burned in is unusable.

Note: JODD frames are the property of JAMSTEC. Say so in your report if the frames carry a
visible copyright watermark, so the console can add a credit line.

---

## Deliverable 3 — the real class names

The manuscript names only 14 of the 20 JODD classes, so the console currently displays six
of them as `Class 10` … `Class 15`. Fix that.

Open the JODD COCO annotation JSON, read its `categories` array, and hand back the complete
id-to-name mapping:

```json
{ "1": "machine", "2": "fish", "3": "coral/sea-anemone", "...": "..." }
```

All 20 entries, exactly as spelled in the dataset — do not title-case, pluralise or tidy
them. For reference, these 14 appear in the manuscript, and the ids below are a guess from
the long-tail ordering, **not** authoritative:

`machine`, `fish`, `coral/sea-anemone`, `starfish`, `crab`, `sponge`, `sea-cucumber`,
`shrimp`, `jellyfish`, `tunicate`, `shark`, `sea-spider`, `ray`, `ragworm`

**The COCO JSON is the authority on both ids and names.** If its ids are 0-indexed, or if
the model's output indices differ from the COCO category ids, say so explicitly and give
the mapping between them — that is exactly the kind of off-by-one that silently mislabels
every box in the UI.

---

## Self-checks before you hand anything back

Run these. Report the actual output.

```python
import json, os
from PIL import Image

preds = json.load(open("predictions.json"))
names = json.load(open("class_names.json"))

assert isinstance(preds, list) and 6 <= len(preds) <= 10, f"{len(preds)} frames"
assert len(names) == 20, f"{len(names)} class names"

for f in preds:
    assert os.path.exists(f["image"]), f"missing image {f['image']}"
    w, h = Image.open(f["image"]).size
    assert (w, h) == (640, 480), f"{f['image']} is {w}x{h}, expected 640x480"
    assert f["instances"], f"{f['id']} has no instances"
    for i in f["instances"]:
        x, y, bw, bh = i["box"]
        assert all(0 <= v <= 1 for v in (x, y, bw, bh)), f"{f['id']} box not fractional: {i['box']}"
        assert x + bw <= 1.001 and y + bh <= 1.001, f"{f['id']} box overflows frame"
        assert 1 <= i["cls"] <= 20, f"{f['id']} bad class id {i['cls']}"
        assert 0 <= i["conf"] <= 1, f"{f['id']} bad score {i['conf']}"
        assert 0 <= i["share"] <= 100, f"{f['id']} share not a percentage: {i['share']}"
        if i.get("polygon"):
            assert len(i["polygon"]) >= 3
            assert all(0 <= p[0] <= 1 and 0 <= p[1] <= 1 for p in i["polygon"])
    confs = [i["conf"] for i in f["instances"]]
    assert confs == sorted(confs, reverse=True), f"{f['id']} instances not sorted by score"

print(f"PASS — {len(preds)} frames, "
      f"{sum(len(f['instances']) for f in preds)} instances, "
      f"{sum(1 for f in preds for i in f['instances'] if i.get('polygon'))} with polygons")
```

The most common failure is **pixel boxes left as pixels**. If any box value is above 1.0,
the conversion was missed.

A useful sanity check beyond the asserts: draw the boxes onto one frame with PIL and look
at it. If the boxes do not sit on the organisms, the coordinate convention is wrong —
likely `[x1, y1, x2, y2]` exported where `[x, y, w, h]` was asked for.

---

## Hand back

1. `predictions.json`
2. The 6–10 image files, 640 × 480, unannotated
3. `class_names.json` — all 20 ids and names

And in your written report:

- The exact script you ran, and **which eval/inference functions you reused**
- The checkpoint filename and any config needed to load it
- The output of the self-check block above
- Whether model output indices match COCO category ids, or how they map
- Which frame is the deliberate failure case, and what it gets wrong
- Any discrepancy between your eval script and the reference settings table
- Whether the frames carry a visible JAMSTEC watermark
- Anything you could not produce, and why

Do not modify the training code or the checkpoint. This is a read-only export task.
