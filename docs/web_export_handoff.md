TASK: Export MantaNet model predictions as static files for the web console.
Read-only export task. Do NOT build a web app, API or UI. Do NOT modify the
training code, the notebook or the checkpoint.

CONTEXT
MantaNet is a multi-task CNN: C2 colour fusion (three ConvNeXt stems for RGB,
red-channel compensation and Shades of Gray, fused by a 1x1 conv at C2), a
ConvNeXt-S shared trunk, FPN P2-P7, a TOOD detection head (20 JODD classes) and a
Semantic-FPN segmentation head (21 logits = 20 classes + background). Plain PyTorch.

Thesis numbers: test AP 0.5298 +/- 0.0018, mIoU 0.5878. These are the MEAN OF THREE
SEEDS (n=3), not one checkpoint. The console shows ONE seed; see CHECKPOINT.

The console machine has no GPU, so everything is computed once, here, and exported
static.

CHECKPOINT (use exactly this one)
  run dir     /workspace/gian/outputs/c2f_CNNONLY_lossw_fixed_73_convnexts_mosaicquad_ann1102_rfs_rarecp_simple_aug_s1/
  weights     checkpoints/best.pth   (best epoch 35; selection = bbox AP + mIoU)
  scores      test AP 0.5297 / mIoU 0.5835 (seed 1, the seed nearest the n=3 mean)
  notebook    /workspace/gian/notebooks/mantanet/mantanet_v20_marinenet_cnnonly.ipynb
  config      as set by scripts/run_lossweight.py for STRAT=fixed_73, seed 1:
              ARM_LOSSW="fixed_73"  ARM_HEAD="dual"  ARM_CNN_ARCH="convnext_s"
              ARM_SPACES=("rgb","redcomp","grayworld")  ARM_BRANCHES=True
              ARM_MULTICOLOR=False  ARM_ANN="11-02-26"  ARM_MOSAIC_MODE="quadrant"
              ARM_MOSAIC=0.5  ARM_RFS=True  ARM_CP=0.5  ARM_SIMPLE=True  ARM_SEED=1
  Do NOT use docs/FINAL_MODEL.md as the reference. It describes an older final model
  (0.5/0.5 loss weights, 09-19-26 annotations, AP 0.5181).
  The notebook on disk is usually reset to baseline knobs (e.g. ARM_MOSAIC=0.0), so
  set the config in memory. Never edit the notebook file.
  Sanity gate: before exporting anything, re-score this checkpoint on the full test
  split with the reused eval function. It must reproduce AP 0.5297 / mIoU 0.5835
  (+/- 0.001). If it does not, STOP and report.

THE MOST IMPORTANT RULE
Reuse the notebook's own eval path: its dataset/preprocessing, its forward call, and
its post-processing (the evaluation function that calls decode_detections /
decode_semantic and maps labels back with label2cat). Exec the notebook's definition
cells and import them, the same way scripts/eval_test_*.py do. Do NOT write fresh
resize, normalisation, score or NMS logic. If you cannot find the eval path, stop and
say so rather than reconstructing it.

Reference settings (if the eval code disagrees, IT is right; report the discrepancy):
  input canvas    480 x 640 (H, W), fixed resize (aspect ratio NOT kept)
  normalisation   ImageNet mean [0.485, 0.456, 0.406] std [0.229, 0.224, 0.225] on [0,1]
  interpolation   bilinear for images, nearest for masks
  score           TOOD score as produced by decode_detections (do not recompute)
  classes         20 detection, 21 segmentation logits (20 + background)

THE FRAMES ARE NOT 640x480
JODD test frames are natively 480x360 (1,926), 480x270 (498) or 480x320 (16). The
model sees them stretched to 640x480. The eval code already maps boxes back to the
ORIGINAL frame size (orig_size). All fractions below are fractions of the NATIVE
frame: x_frac = x_px / native_W, y_frac = y_px / native_H.
NEVER divide by 640/480.

THE MODEL HAS NO INSTANCE MASKS
The segmentation head is Semantic-FPN: one class label per pixel, no per-object
masks. Do NOT invent per-instance masks (e.g. by clipping the semantic map to boxes).
Detection and segmentation are exported as two separate layers.

DELIVERABLE 1 - predictions.json
A JSON array of 6-10 frames:

[
  {
    "id": "JODD-01",
    "scene": "Sediment plain",
    "image": "JODD-01.jpg",
    "source_file": "<original JODD file_name>",
    "width": 480, "height": 360,
    "synthetic": false,
    "instances": [
      { "cls": 6, "conf": 0.9412, "box": [0.1703, 0.5021, 0.3094, 0.2333] }
    ],
    "semantic": [
      { "cls": 6, "share": 5.81,
        "polygons": [ [[0.18,0.51],[0.22,0.50],[0.27,0.53],[0.20,0.61]] ] }
    ]
  }
]

  id           string  JODD-01, JODD-02, ...
  scene        string  2-3 words: "Sediment plain", "Rock outcrop", "Open water"
  image        string  FILENAME ONLY, matching the file you hand over
  source_file  string  the frame's file_name in the JODD test JSON (traceability)
  width/height int     native frame size in pixels
  synthetic    bool    always false
  instances    detection output, sorted by conf descending, every conf >= 0.05
    cls        int     JODD COCO category_id, 1-20 (via label2cat, NOT label+1)
    conf       float   0-1, four decimals
    box        [x, y, w, h] as fractions of the native frame, origin top-left
  semantic     segmentation output, one entry per class present in the predicted
               map (background excluded), sorted by share descending
    cls        int     JODD COCO category_id, 1-20
    share      float   percent of the frame predicted as this class (5.81 = 5.81%)
    polygons   array   outer contours of that class's region, same fractions;
                       drop components under 0.05% of the frame

Do NOT pre-filter detections at 0.5; the console has its own threshold slider.

Polygons: take the predicted semantic map at NATIVE resolution (the same upsampling
the eval code uses to score mIoU against the native-size masks), then per class:

  import cv2, numpy as np
  def class_polygons(mask, W, H, max_points=60, min_frac=0.0005):
      m = (mask > 0).astype(np.uint8)
      cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
      out = []
      for c in cs:
          if cv2.contourArea(c) < min_frac * W * H: continue
          eps = 0.002 * cv2.arcLength(c, True)
          while len(c) > max_points and eps < 0.05 * cv2.arcLength(c, True):
              c = cv2.approxPolyDP(c, eps, True); eps *= 1.5
          if len(c) >= 3:
              out.append([[round(float(p[0][0])/W, 4), round(float(p[0][1])/H, 4)]
                          for p in c])
      return out

If polygons prove difficult, omit "semantic". The console then shows boxes only,
which is acceptable. NEVER fabricate shapes.

DELIVERABLE 2 - the frame images
One file per entry, at the frame's NATIVE size (no resize, no stretch). JPEG
quality 90 or PNG. Filename identical to "image". Flat directory. RAW frames with
nothing drawn on them.

Frame choice:
  - TEST SPLIT ONLY (test_11-02-26.json). Never train or val.
  - Only frames that have annotations in the test JSON (scored frames).
  - Variety: crowded seabed, open water, rock background, one with "machine",
    one with a rare tail class.
  - Include at least one 480x270 (16:9) frame, so the console's aspect handling
    is exercised.
  - Include ONE frame the model visibly gets wrong, and say what is wrong.

Optional, recommended: ground_truth.json with the same structure (no conf), taken
from data/ann_11-02-26/test_11-02-26.json, the annotation set the 0.5878 mIoU was
scored against. Do not use 09-19-26 or 10-17-26 masks; half the test masks differ.

DELIVERABLE 3 - class_names.json
All 20 ids and names exactly as spelled in the COCO "categories" array. For
reference (verify against the JSON, which is the authority):

  { "1": "machine", "2": "shrimp", "3": "crab", "4": "squat-lobster",
    "5": "sea-spider", "6": "fish", "7": "shark", "8": "ray", "9": "squid",
    "10": "octopus", "11": "coral/sea-anemone", "12": "jellyfish",
    "13": "comb-jelly", "14": "sea-cucumber", "15": "urchin", "16": "starfish",
    "17": "crinoid", "18": "ragworm", "19": "tunicate", "20": "sponge" }

Model output indices are 0-19 (cat2label = enumerate(sorted category ids)), and
semantic map value 0 is background. Report the exact mapping you used for both
heads, and confirm it matches label2cat.

DELIVERABLE 4 - model_card.json
  { "model": "MantaNet (ConvNeXt-S, C2 fusion rgb/redcomp/grayworld, 0.7/0.3)",
    "run": "<run dir name>", "checkpoint": "best.pth", "seed": 1,
    "annotations": "test_11-02-26.json", "annotations_md5": "33ab8067ab6a61eb9c80f550aab2148e",
    "test_AP_this_seed": <re-scored>, "test_mIoU_this_seed": <re-scored>,
    "test_AP_n3": "0.5298 +/- 0.0018", "test_mIoU_n3": "0.5878",
    "score_floor": 0.05 }

SELF-CHECK - run it and report the actual output

  import json, os
  from PIL import Image
  preds = json.load(open("predictions.json")); names = json.load(open("class_names.json"))
  assert isinstance(preds, list) and 6 <= len(preds) <= 10, f"{len(preds)} frames"
  assert len(names) == 20 and set(names) == {str(i) for i in range(1, 21)}
  for f in preds:
      assert os.path.exists(f["image"]), f"missing {f['image']}"
      assert Image.open(f["image"]).size == (f["width"], f["height"]), f"{f['id']} size"
      assert f["instances"], f"{f['id']} empty"
      for i in f["instances"]:
          x, y, bw, bh = i["box"]
          assert all(0 <= v <= 1 for v in (x, y, bw, bh)), f"{f['id']} box not fractional"
          assert x + bw <= 1.001 and y + bh <= 1.001, f"{f['id']} box overflows"
          assert 1 <= i["cls"] <= 20 and 0.05 <= i["conf"] <= 1
      c = [i["conf"] for i in f["instances"]]
      assert c == sorted(c, reverse=True), f"{f['id']} not sorted"
      for s in f.get("semantic", []):
          assert 1 <= s["cls"] <= 20 and 0 < s["share"] <= 100
          for poly in s["polygons"]:
              assert len(poly) >= 3 and all(0 <= p[0] <= 1 and 0 <= p[1] <= 1 for p in poly)
      assert sum(s["share"] for s in f.get("semantic", [])) <= 100.01
  print(f"PASS - {len(preds)} frames, "
        f"{sum(len(f['instances']) for f in preds)} instances, "
        f"{sum(len(f.get('semantic', [])) for f in preds)} semantic class regions")

Visual check (required): for 2 frames, one 4:3 and one 16:9, draw the boxes and
polygons onto the native image with PIL using the exported fractions x native size,
save as check_*.png (NOT in the hand-back folder), and look. Boxes must sit on the
organisms. A box shrunk toward the top-left means 640/480 was used as the divisor. A
box spanning the wrong extent means [x1,y1,x2,y2] was exported as [x,y,w,h].

HAND BACK
  1. predictions.json   2. the images   3. class_names.json   4. model_card.json
  (5. ground_truth.json, if produced)

And report:
  - the exact script, and WHICH notebook functions you reused
  - the sanity-gate re-score (AP / mIoU) against 0.5297 / 0.5835
  - the self-check output, and the check_*.png paths
  - the index mapping for both heads
  - the deliberate failure frame and what it gets wrong
  - any discrepancy between the eval code and the reference settings
  - whether the frames carry a visible JAMSTEC watermark (JODD frames are JAMSTEC's)
  - anything you could not produce, and why
