/**
 * Every number the app is allowed to present as a result. All trace to
 * docs/THESIS-SPEC.md section 4.
 *
 * NOT MEASURED ANYWHERE IN THE THESIS — never render these as results:
 * precision, recall, F1, per-class AP/IoU, confusion matrix, Dice, pixel accuracy,
 * JODD AP50/AP75/APS/APM/APL, latency, FPS, inference time, model file size.
 * Latency in particular is listed as future work (p. 53).
 *
 * `null` in a table cell means "the thesis does not tabulate this value". Render it as
 * an em dash, never as zero and never filled in by guesswork.
 */

/** Headline JODD test-split result, reported config. */
export const HEADLINE = {
  ap: 52.98, // AP@[0.50:0.95], 20 classes
  miou: 58.78, // 21 classes, includes background
  split: "JODD test split, 2,440 frames",
  note: "mean of 3 runs, seeds 0-2",
};

/** Table 4.2 (p. 45) — color streams. `sum` is AP + mIoU, the thesis's combined score. */
export const ABLATION_STREAMS = {
  title: "Color streams",
  objective: "Objective 4 — color-corrected input streams and their learned fusion",
  caption: "Table 4.2 (p. 45)",
  rows: [
    { label: "RGB only", ap: 51.43, miou: 57.68, sum: 109.11, reported: false },
    { label: "RGB + red-comp + Shades of Gray", ap: 52.98, miou: 58.78, sum: 111.76, reported: true },
    { label: "Lab + HSV + YCbCr", ap: 52.89, miou: 58.29, sum: 111.18, reported: false },
    { label: "red-comp + Shades of Gray + Retinex", ap: 52.39, miou: 58.77, sum: 111.16, reported: false },
  ],
  note: "The multicolor stack costs +0.514 M parameters on a 60.17 M single-stream baseline — 0.9%, or 1.01×.",
  caveat:
    "The run config names the third stream \"grayworld\", which reads like plain gray-world (Minkowski p = 1). The function behind that key computes p = 6, so the manuscript's \"Shades of Gray\" is accurate; only the config key is misleading. Verified against the source on 2026-11-21. The stream labels of the arms other than the reported one are transcribed from the manuscript and have not been checked against their configs.",
};

/** Table 4.3 (p. 46) — multi-task vs single-task. Multi-task wins both tasks. */
export const ABLATION_TASKS = {
  title: "Multi-task vs single-task",
  objective: "Objective 4 — multi-task training",
  caption: "Table 4.3 (p. 46)",
  rows: [
    { label: "Multi-task (reported)", ap: 52.98, miou: 58.78, reported: true },
    { label: "Detection only", ap: 51.68, miou: null, reported: false },
    { label: "Segmentation only", ap: null, miou: 57.6, reported: false },
  ],
  note: "Training both heads together beats training either alone — +1.30 AP and +1.18 mIoU.",
};

/** Table A.1 (p. 54) — loss aggregation weighting. */
export const ABLATION_LOSS = {
  title: "Loss weighting",
  objective: "Objective 4 — loss aggregation weighting",
  caption: "Table A.1 (p. 54)",
  rows: [
    { label: "0.5 · det + 0.5 · seg", ap: 51.89, miou: 58.81, reported: false },
    { label: "0.7 · det + 0.3 · seg", ap: 52.98, miou: 58.78, reported: true },
    { label: "0.3 · det + 0.7 · seg", ap: 50.9, miou: 58.69, reported: false },
  ],
  note: "mIoU is nearly flat across all three; AP is not. Weighting detection higher costs 0.03 mIoU and buys 1.09 AP.",
};

/** Table A.2 (p. 55) — backbone capacity. */
export const ABLATION_BACKBONE = {
  title: "Backbone capacity",
  objective: "Objective 4 — backbone capacity",
  caption: "Table A.2 (p. 55)",
  rows: [
    { label: "ConvNeXt-T", ap: 48.95, miou: 54.77, reported: false },
    { label: "ConvNeXt-S", ap: 52.98, miou: 58.78, reported: true },
  ],
  note: "The larger trunk is worth +4.03 AP and +4.01 mIoU — the single biggest factor tested.",
};

/** Table A.3 (p. 56) — augmentation stack. */
export const ABLATION_AUG = {
  title: "Augmentation stack",
  objective: "Objective 4 — data augmentation stack",
  caption: "Table A.3 (p. 56)",
  rows: [
    { label: "Augmentation off", ap: 47.79, miou: 58.16, reported: false },
    { label: "Augmentation on", ap: 52.98, miou: 58.78, reported: true },
  ],
  note: "Augmentation moves detection by +5.19 AP and segmentation by only +0.62 mIoU.",
};

export const ABLATIONS = [
  ABLATION_STREAMS,
  ABLATION_TASKS,
  ABLATION_LOSS,
  ABLATION_BACKBONE,
  ABLATION_AUG,
];

/**
 * Table 4.4 (p. 47) — RUOD detection benchmark. MantaNet ranks 1st of 15 by AP.
 *
 * INCOMPLETE: the thesis tabulates 15 methods but the digest captured only the rows
 * below. The remaining 10 rows exist in the manuscript's Table 4.4. Add them here and
 * `complete` flips to true, which removes the "partial table" disclosure in the UI.
 */
export const RUOD = {
  title: "RUOD",
  task: "Object detection",
  metric: "AP",
  rank: 1,
  of: 15,
  caption: "Table 4.4 (p. 47)",
  complete: false,
  rows: [
    { label: "MantaNet", ap: 61.54, ap50: 87.0, ap75: 67.68, aps: 16.06, apm: 48.06, apl: 67.17, ours: true },
    { label: "EDB-Net", ap: 58.3, ap50: null, ap75: null, aps: 19.0, apm: null, apl: null, ours: false },
    { label: "TOOD", ap: 55.1, ap50: null, ap75: null, aps: null, apm: null, apl: null, ours: false },
    { label: "UDMDet", ap: null, ap50: null, ap75: null, aps: 19.2, apm: null, apl: null, ours: false },
    { label: "U-DECN", ap: null, ap50: null, ap75: null, aps: 18.2, apm: null, apl: null, ours: false },
  ],
  note: "MantaNet leads on AP, AP50, AP75, APM and APL. On small objects (APS) it places 4th behind UDMDet 19.20, EDB-Net 19.00 and U-DECN 18.20 — the weakest axis, and named as future work.",
  honest:
    "Plain TOOD — the same detection head without the multicolor stems or the segmentation task — scores 55.10. The framework adds 6.44 AP on top of its own head.",
};

/** Table 4.5 (p. 48) — SUIM segmentation benchmark. Complete: all 11 methods captured. */
export const SUIM = {
  title: "SUIM",
  task: "Semantic segmentation",
  metric: "mIoU",
  rank: 1,
  of: 11,
  caption: "Table 4.5 (p. 48)",
  complete: true,
  rows: [
    { label: "MantaNet (ConvNeXt-S)", miou: 83.41, ours: true },
    { label: "Swin", miou: 80.7, ours: false },
    { label: "SegFormer", miou: 80.57, ours: false },
    { label: "DDRNet", miou: 73.44, ours: false },
    { label: "USS-Net", miou: 72.09, ours: false },
    { label: "PIDNet", miou: 71.46, ours: false },
    { label: "DeepLabV3+", miou: 71.03, ours: false },
    { label: "PSPNet", miou: 69.76, ours: false },
    { label: "FCN", miou: 66.4, ours: false },
    { label: "SeaFormer", miou: 65.23, ours: false },
    { label: "UNet", miou: 56.12, ours: false },
  ],
  note: "MantaNet leads by 2.71 mIoU over Swin, the best transformer in the table — while being CNN-only by design.",
};

export const BENCHMARKS = [RUOD, SUIM];

/** Stated limitations that the UI should surface rather than hide. */
export const LIMITATIONS = [
  {
    title: "Small objects are the weak axis",
    body: "APS on RUOD is 16.06, 4th in the table. The tenth-percentile instance is about 14 px across. Higher-resolution pyramid levels and a small-object assignment rule are named as future work.",
  },
  {
    title: "Rare classes have very little data",
    body: "The five tail classes have 19-42 training instances each, 1.7% of the split. Expect poor behaviour there regardless of threshold.",
  },
  {
    title: "One dataset",
    body: "Trained and evaluated on JODD only. Results may not transfer to other underwater environments.",
  },
  {
    title: "No ecological claims",
    body: "The thesis explicitly excludes biological interpretation and ecological validation. Outputs are computational, not taxonomic identifications.",
  },
  {
    title: "The deployed system is unmeasured",
    body: "Chapter 5 states the deployed system's accuracy and latency have not been measured. This console reports no latency figure for that reason.",
  },
  {
    title: "Classes outside the label space are untested",
    body: "Organisms outside the 20 JODD classes were not evaluated. The model can only answer within its label space.",
  },
];
