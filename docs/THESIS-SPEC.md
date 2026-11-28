# MantaNet — facts extracted from thesis.pdf

Source: "MantaNet: A Multicolor Space CNN-Based Multi-Task Framework for Deep-Sea
Detection and Segmentation", Gian Angelo S. Tongzon (2023-00289), CMSC 199.2,
BS Computer Science, University of the Philippines Tacloban, DCSM, November 2026.
Adviser: Dr. Techn. Jasmine A. Malinao.

Page numbers are the PRINTED page numbers (printed p.1 = PDF page 9).

> Read this file instead of thesis.pdf. It is the authoritative digest.
> "NOT IN THESIS" means the manuscript does not state it — it is a design decision
> for the web app, not a thesis requirement. Never present a NOT-IN-THESIS item as a
> thesis result.

## 0. CORRECTIONS — the manuscript is wrong in places. Read this first.

These came from the training codebase via `docs/web_export_handoff.md`, written by someone
with access to the actual run configs. **Where the manuscript and the codebase disagree, the
codebase wins** — it is what produced the numbers.

### 0.1 The third colour stream IS Shades of Gray — resolved, no correction needed

The run config names it `ARM_SPACES=("rgb","redcomp","grayworld")`, which reads as plain
gray-world (Minkowski p = 1) and suggested the manuscript was wrong. **It is not.** The
function behind that key is `rgb_to_grayworld` in `src.colorspaces`:

```python
def rgb_to_grayworld(rgb, p=6.0, eps=1e-8):
    e = (rgb.clamp(min=eps) ** p).mean(dim=(2, 3), keepdim=True) ** (1.0 / p)
    e = e / (e.mean(dim=1, keepdim=True) + eps)
    return (rgb / (e + eps)).clamp(0.0, 1.0)
```

It is a Minkowski p-norm with **p = 6**, and every call site invokes it as
`COLOR_SPACE_FNS[s](rgb)` with no arguments. Plain gray-world would be p = 1. Verified
against the source on 2026-11-21.

**The manuscript's Chapter 3 and Table 4.2 are accurate. No correction is required.**
Only the config key is misleading. An earlier version of this file claimed the opposite;
that claim was wrong and is withdrawn.

The stream labels of the ablation arms *other* than the reported one are transcribed from
the manuscript and have not been checked against their configs.

### 0.2 Frames are not 640 x 640, not 640 x 480, and not one aspect ratio

JODD test frames are natively **480 x 360** (1,926 frames), **480 x 270** (498) and
**480 x 320** (16). The model resizes them to 640 x 480 (H x W = 480 x 640) **without
preserving aspect ratio**, but the eval code maps predictions back to the original frame
size. So:

- Every box and polygon fraction is a fraction of the **native** frame.
- **Never divide pixel coordinates by 640 or 480.** Use the frame's own width and height.
- Any UI must handle 4:3, 16:9 and 3:2 in the same strip.

### 0.3 There are no per-instance masks

The segmentation head is **Semantic FPN: one class label per pixel.** There is no per-object
mask and therefore no per-instance mask area. Detection and segmentation are two separate
outputs:

- detections: `{ cls, conf, box }` per object
- segmentation: `{ cls, share, polygons }` per **class** present in the predicted map

Do not clip the semantic map to boxes to fake per-object masks, and do not show a
per-instance "mask area" figure. Neither exists.

### 0.4 The reported numbers are a 3-seed mean, not one checkpoint

| | AP | mIoU |
|---|---|---|
| Thesis reported (mean of seeds 0-2, n=3) | **52.98** (± 0.18) | **58.78** |
| The seed-1 checkpoint actually exported | 52.97 | 58.35 |

Seed 1 is the seed nearest the n=3 mean. The app displays **only the n=3 mean**, by the
author's decision — that is the thesis result. Be aware that demo frames shown beside it
come from the seed-1 run, whose mIoU is 58.35.

### 0.5 The checkpoint

```
run dir  outputs/c2f_CNNONLY_lossw_fixed_73_convnexts_mosaicquad_ann1102_rfs_rarecp_simple_aug_s1/
weights  checkpoints/best.pth   (best epoch 35; selection = bbox AP + mIoU)
config   ARM_LOSSW=fixed_73  ARM_HEAD=dual  ARM_CNN_ARCH=convnext_s
         ARM_SPACES=(rgb, redcomp, grayworld)  ARM_BRANCHES=True  ARM_MULTICOLOR=False
         ARM_ANN=11-02-26  ARM_MOSAIC_MODE=quadrant  ARM_MOSAIC=0.5  ARM_RFS=True
         ARM_CP=0.5  ARM_SIMPLE=True  ARM_SEED=1
anns     data/ann_11-02-26/test_11-02-26.json  (md5 33ab8067ab6a61eb9c80f550aab2148e)
```

**Do not use that repo's `docs/FINAL_MODEL.md` as a reference** — it describes an older
model (0.5/0.5 loss weights, 09-19-26 annotations, AP 51.81). Do not use the 09-19-26 or
10-17-26 annotation sets either; roughly half the test masks differ between them.

### 0.6 Normalization is the same, expressed differently

The manuscript gives mean `[123.675, 116.28, 103.53]` and std `[58.395, 57.12, 57.375]` on
a 0-255 scale. The code uses `[0.485, 0.456, 0.406]` / `[0.229, 0.224, 0.225]` on [0, 1].
These are identical values at different scales (0.485 x 255 = 123.675). **Not a discrepancy.**

### 0.7 All 20 class names are now known

The manuscript names only 14. The full COCO `categories` list is in
`src/data/classes.js`. Model output indices are 0-19
(`cat2label = enumerate(sorted(category_ids))`). Exported JSON already carries COCO
category ids (1-20) via `label2cat`.

**The semantic map does NOT use 0 for background.** An earlier version of this section said
it did; that was wrong. In the semantic map, values 0-19 are the same twenty classes, and
**20 is background** (`cfg.background_index == num_classes == 20`); 255 is ignore, in ground
truth only. **Value 0 is `machine`.** Confirmed by source inspection on 2026-11-21. Treating
0 as background would silently relabel every machine region.

### 0.8 The reported metrics are measured on 2,158 images, not 2,440 — UNRESOLVED

The manuscript states the test split as 2,440 frames (4,864 / 847 / 2,440 of 8,151), and
`src/data/model.js` and `results.js` repeat that. But `src.engine.evaluate.evaluate` reports
**2,158 images** when it reproduces the published AP 0.529701 / mIoU 0.583451 — exactly, to
1e-6, from `results_notebook.json`. So the headline numbers were measured over 2,158 images.

The two counts differ by 282. The likely explanation is that the `11-02-26` annotation set
carries annotations for only 2,158 of the 2,440 test images and the loader drops the rest,
which is consistent with §0.5's note that the annotation sets differ substantially. **This is
not confirmed.**

Resolve it on the GPU side before the defence: `len(json.load(open(test_11-02-26.json))["images"])`
against the split count. Whichever way it falls, a sentence belongs in Chapter 4 — "2,440
frames" and "AP measured on 2,158 frames" cannot both stand unexplained. The app states both
counts and says they are not reconciled rather than picking one.

---

## 1. What it is

A CNN-only multi-task framework that performs object detection (boxes + class) and
semantic segmentation (pixel mask) on **deep-sea still images** in a **single forward
pass** (p. iv, p. 20, p. 52). Imagery is ROV/HOV deep-sea survey frames.

**It is NOT** an IoT system, sensor network, live video pipeline, or geolocation
platform. No hardware, no cameras, no devices, no GPS, no timestamps, no alerts.

## 2. Objectives

General (p. 9): "Develop and deploy a web-based CNN-only, multicolor space,
multi-task system for underwater image analysis using deep-sea imagery."

Specific (pp. 9-10):
1. Shared CNN backbone with task-specific heads doing detection + segmentation together.
2. Pixel-level masks via SAM3 guided by existing bounding-box annotations.
3. Benchmark against existing CNN-based underwater models per task.
4. Ablations: color streams and fusion, loss weighting, backbone capacity,
   augmentation stack, multi-task training.
5. Deploy a web-based system integrating the model for detection + segmentation.

Scope / limitations (p. 10):
- CNN-based architectures only; transformers explicitly disregarded.
- Evaluated only on the J-EDI Organism Detection Dataset (JODD); may not generalize.
- **No biological interpretation or ecological validation.** Computational performance
  only. The UI must not make species-ID, abundance, or ecological claims.
- Web app "supports user-uploaded underwater images and visualizes detection and
  segmentation."

## 3. Reported model configuration (AUTHORITATIVE)

This is the configuration whose results are reported. The existing HTML sketch
contradicts it in several places — see docs/SKETCH-INVENTORY.md section "Conflicts".

| Item | Reported value |
|---|---|
| Backbone trunk | **ConvNeXt-S** (ImageNet-1k pretrained), stages 2-4 |
| Color streams | **RGB + red-channel compensation + Shades of Gray** (Minkowski p=6) — the config key is `grayworld` but the function computes p=6; see section 0.1 |
| Input canvas | **480 x 640** as (H, W), i.e. 640 wide x 480 tall, aspect ratio NOT preserved. Frames are natively 480x360 / 480x270 / 480x320 — see section 0.2 |
| Total parameters | **60.68 M** |
| Fusion | At C2: concat 3 x 96 = 288 ch -> 1x1 conv -> 96 ch, identity-on-RGB init |
| Neck | FPN, 256 ch, levels **P2-P7** (strides 4/8/16/32/64/128) |
| Detection head | **TOOD**, anchor-free, on P3-P7 -> 20 classes + 4 distances |
| Segmentation head | **Semantic FPN** on P2-P5, 128 ch -> **21 logits** (20 classes + background) |
| Multi-task loss | **L = 0.7 L_det + 0.3 L_seg** (Eq 3.3.7, p. 35) |
| Optimizer | AdamW, base LR 5e-5, seg head 0.5x LR, wd 0.1 |
| Schedule | 50 epochs, batch 6, 500 warmup steps then half-cosine, early stop patience 10 |
| Seeds | 3 runs, seeds 0-2, mean reported |
| Training hardware | single 12 GB RTX 4070 Ti |
| Framework | PyTorch |

Known internal inconsistency: Fig 3.7 prints 0.5/0.5 loss weights; the text, Eq 3.3.7
and Table 4.1 give 0.7/0.3. **0.7/0.3 is the reported config.**

Detection score shown to a user = sqrt(class score x alignment probability) (p. 32).
TOOD assigner: t = s^alpha * u^beta, alpha 1.0, beta 6.0, top 13 candidates per GT box.
Normalization: ImageNet stats, mu [123.675, 116.28, 103.53], sigma [58.395, 57.12, 57.375].

## 4. Results (the only numbers that may be displayed as results)

JODD test split (Tables 4.2-4.3, pp. 45-46):
- **AP (AP@[0.50:0.95]) = 52.98**
- **mIoU (21-class) = 58.78**

Color-stream ablation (Table 4.2, p. 45) — AP / mIoU / sum:
| Streams | AP | mIoU | Sum |
|---|---|---|---|
| RGB only | 51.43 | 57.68 | 109.11 |
| **RGB + red-comp + Shades of Gray (reported)** | **52.98** | **58.78** | **111.76** |
| Lab + HSV + YCbCr | 52.89 | 58.29 | 111.18 |
| red-comp + Shades of Gray + Retinex | 52.39 | 58.77 | 111.16 |

Multicolor cost: +0.514 M params on a 60.17 M single-stream baseline (0.9%, 1.01x).

Task-mode ablation (Table 4.3, p. 46): multi-task 52.98 AP / 58.78 mIoU;
detection-only 51.68 AP; segmentation-only 57.60 mIoU. Multi-task wins both.

RUOD detection benchmark (Table 4.4, p. 47) — **1st of 15 methods**:
AP 61.54, AP50 87.00, AP75 67.68, APS 16.06, APM 48.06, APL 67.17.
Next best EDB-Net 58.30 AP. Plain TOOD 55.10 AP. (APS is 4th — small objects are the
weakest axis: UDMDet 19.20, EDB-Net 19.00, U-DECN 18.20.)

SUIM segmentation benchmark (Table 4.5, p. 48) — **1st of 11 methods**: 83.41 mIoU.
Swin 80.70, SegFormer 80.57, DDRNet 73.44, USS-Net 72.09, PIDNet 71.46,
DeepLabV3+ 71.03, PSPNet 69.76, FCN 66.40, SeaFormer 65.23, UNet 56.12.

Appendix ablations:
- Loss weights (Table A.1, p. 54): 0.5/0.5 = 51.89 / 58.81; **0.7/0.3 = 52.98 / 58.78**;
  0.3/0.7 = 50.90 / 58.69.
- Backbone (Table A.2, p. 55): ConvNeXt-T 48.95 / 54.77 vs **ConvNeXt-S 52.98 / 58.78**.
- Augmentation (Table A.3, p. 56): off 47.79 / 58.16 vs on 52.98 / 58.78.

**NOT IN THESIS — do not display as results:** precision, recall, F1, per-class AP/IoU,
confusion matrix, JODD AP50/AP75/APS/APM/APL, Dice, pixel accuracy, 20-class foreground
mIoU, latency, FPS, inference time, model file size. Latency is listed as future work
(p. 53). Objective 5 says "real-time" but **no latency number exists anywhere.**

## 5. Dataset

**JODD** — J-EDI (JAMSTEC E-Library of Deep-sea Images) Organism Detection Dataset (pp. 20-21):
- 8,151 images, 15,621 annotated instances, **20 object classes**.
- Splits: 4,864 train / 847 validation / 2,440 test.
- Frames from deep-sea survey video 1984-2021, ROVs and HOVs, regions around Japan.
- Annotations: COCO JSON (class label + bbox). Native frames 480 px on the short edge.
- Long-tailed (Table 3.1, p. 21). Training split 9,306 instances:
  - Head (top 5): machine, fish, coral/sea-anemone, starfish, crab — 592-2,492 each, 73.7%.
  - Mid (next 10): sponge, sea-cucumber, shrimp, jellyfish, (+6 unnamed) — 62-430, 24.6%.
  - Tail (bottom 5): tunicate, shark, sea-spider, ray, ragworm — 19-42, 1.7%.
- Masks: SAM3 prompted with each JODD box, reviewed instance-by-instance in a
  purpose-built accept/reject web app, rejects corrected in GIMP, re-reviewed
  (p. 22, Figs 3.3-3.4). Exported as indexed multi-class PNG, pixel value = class index 0-20.

**Class names stated in the thesis (14 of 20)** — exact lowercase hyphenated spelling:
`machine`, `fish`, `coral/sea-anemone`, `starfish`, `crab`, `sponge`, `sea-cucumber`,
`shrimp`, `jellyfish`, `tunicate`, `shark`, `sea-spider`, `ray`, `ragworm`.
Plus `background` for segmentation, and an `ignore` index.

**The remaining 6 class names and the class-index-to-name mapping are NOT IN THESIS.**
They must come from the author / the dataset's COCO JSON.

Note: dataset frames carry burned-in ROV overlay text and "(c) JAMSTEC" watermarks, and
"remain the property of JAMSTEC" (p. 23). Do not ship dataset images as UI assets
without permission.

## 6. Augmentation pipeline (p. 26-29, Fig 3.6, order matters)

Repeat-factor sampling t=0.05 -> native-res crop (area 0.6-1.0, aspect 0.8-1.25) ->
resize 480x640 -> copy-paste (p=0.5, 10 rarest classes, 1-3 instances) ->
hflip p=0.5 -> per-channel gain jitter [0.8,1.2] -> clamp -> rasterize masks ->
quadrant mosaic (p=0.5, 4 images, centre 30-70% per axis) -> photometric block
(vflip 0.5; brightness/contrast/saturation 0.8 @ [0.8,1.2]; Gaussian blur 0.2, 5x5,
sigma [0.1,1.5]; Gaussian noise 0.2, std <=0.03; grayscale 0.1).
Disabled: water-column simulation, large-scale jitter, underwater composite, EMA,
multi-scale training, test-time augmentation.

## 7. The web app in the thesis

The deployed system is **one paragraph and one figure** (p. 40, Fig 3.8). Everything
stated about it:

- "users should be able to upload images to the application and receive bounding boxes
  and a dense pixel-level segmentation map categorizing detected organisms based on the
  20 classes from JODD"
- "the interface will display the raw deep-sea image side-by-side with the model's dual
  task predictions to give the user a clear understanding on the model's performance
  without requiring them to parse raw evaluation metrics"
- "The semantic segmentation masks will be semi-transparent while being overlaid directly
  on top of the original image. Simultaneously, the object detection head frames the
  targets with bounding boxes."
- Fig 3.8 "Web Application Process Flow": INPUT image -> "Web-based Application" -> OUTPUT
  image with box + label overlay. Linear, three boxes.
- Chapter 5 (p. 53): the deployed system's accuracy and latency are **unmeasured**;
  evaluating it "would take the web-based system from specification to measurement".
  p. 51: "A web-based system ... is specified in Chapter 3."

**NOT IN THESIS (all are our design decisions):** tech stack for the app, hosting, API,
UI layout, dashboards, charts, maps, alerts, reports, exports, history, search/filter,
settings, device management, users, roles, authentication, login, permissions, database,
schema, persistence, error handling, upload limits, privacy/retention, performance
targets, latency, uptime, concurrency, accessibility targets, browser support.

The only real UI screenshot in the manuscript is the **annotation-review app** (Fig 3.3a,
p. 23): a light minimal page titled "Review", subtitle "Your assigned share of the review
queue", a "N pending, 0 pass, 0 fail" counter, a filename chip, "Instance X of Y", the
image with a magenta mask overlay, zoom controls (- 100% +), prev/next with "Not sure?
Skip and come back to it", and two buttons: red "No, needs redo" / green "Yes, looks good".
This is a separate tool from the detection console.

## 8. Glossary (exact casing for UI labels)

**MantaNet** · **JODD** J-EDI Organism Detection Dataset · **J-EDI** JAMSTEC E-Library of
Deep-sea Images · **JAMSTEC** (data owner) · **ROV** Remotely Operated Vehicle ·
**AUV** Autonomous Underwater Vehicle · **HOV** (used without expansion) ·
**CNN** · **MTL** Multi-Task Learning · **FPN** Feature Pyramid Network ·
**TOOD** Task-aligned One-stage Object Detection · **Semantic FPN** ·
**SAM3** Segment Anything Model 3 · **RPN** Region Proposal Network ·
**SOD** Salient Object Detection · **RUOD** (detection benchmark) ·
**SUIM** (segmentation benchmark).

**multicolor space** — "the use of several color-corrected views of the same frame rather
than a conversion between color spaces" (p. 7). This distinction matters: the reported
config uses color *corrections* of RGB, not color-space *conversions*.

**red-channel compensation** (red-comp, Ancuti et al.) · **Shades of Gray** (Minkowski
p-norm, p=6) · **gray-world** (p=1) · **max-RGB** (p=inf) · **Retinex** · **Lab/HSV/YCbCr**
(the lower-scoring alternative arm) · **C2 fusion** · **C3/C4/C5** · **P2-P7** ·
**AP, AP50, AP75, APS, APM, APL, mAP, mIoU, Dice, pixel accuracy**.

## 9. Constraints that affect the build

- **Model serving:** 60.68 M-param ConvNeXt-S + FPN + two heads in PyTorch. Checkpoint
  format, ONNX/TorchScript export, score threshold, and NMS settings are NOT IN THESIS.
  Realistically needs a GPU or tolerant CPU latency. Cannot run on serverless hosting.
- **Still images only.** No video or streaming is supported by anything in the thesis.
- **Never display a latency or throughput figure as a thesis result.**
- Rare-class behaviour will be poor (tail classes have 19-42 training instances).
- Small objects are the weakest axis (APS 16.06; tenth-percentile instance ~14 px).
- Out-of-distribution organisms outside the 20 classes are untested (future work, p. 53).
  UI copy must not imply coverage beyond the 20 classes.
- Future work (pp. 52-53): three-seed ablations, matched-capacity control (three identical
  RGB stems), small-object AP (higher-res pyramid, small-object assignment, input >480x640),
  factor interactions, foreground-mIoU rescoring, datasets beyond JODD, and evaluating the
  deployed system.
