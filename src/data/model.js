/**
 * MantaNet's reported configuration — the arm whose results are reported in the thesis.
 * Every value here traces to docs/THESIS-SPEC.md section 3. Do not edit to match the old
 * HTML sketch: the sketch advertised ConvNeXt-T and LAB/HSV, which are losing ablations.
 */

export const MODEL = {
  name: "MantaNet",
  params: 60.68, // million
  backbone: "ConvNeXt-S",
  backboneNote: "ImageNet-1k pretrained, stages 2-4 shared",
  framework: "PyTorch",
  trainingHardware: "single 12 GB RTX 4070 Ti",

  /** Input canvas. Thesis prints "480 x 640" as (H, W); frames are 480 px on the short edge. */
  input: { width: 640, height: 480, label: "480 × 640 (H × W)" },

  /**
   * The three color-corrected views. These are corrections of RGB, not color-space
   * conversions.
   *
   * NOTE ON THE THIRD STREAM: the run config names it `grayworld`, which suggested the
   * manuscript's "Shades of Gray, Minkowski p = 6" was wrong. It is not. The function
   * behind that key, `rgb_to_grayworld` in `src.colorspaces`, computes a Minkowski p-norm
   * with p = 6 by default, and every call site invokes it with no arguments. Plain
   * gray-world would be p = 1. Verified against the source on 2026-11-21: the manuscript
   * is accurate and only the config key is misleading.
   */
  streams: [
    { key: "rgb", label: "RGB", note: "unchanged", channels: 96 },
    { key: "redcomp", label: "Red compensation", note: "Ancuti et al.", channels: 96 },
    { key: "grayworld", label: "Shades of Gray", note: "Minkowski p = 6", channels: 96 },
  ],

  fusion: {
    at: "C2",
    label: "1×1 conv at C2",
    detail: "288 → 96",
    note: "concat 3 × 96 channels, projected by one 1×1 conv, initialised as identity on RGB and zero on the other two streams",
    params: 27744,
  },

  neck: { label: "FPN", detail: "P2–P7, 256 ch", strides: [4, 8, 16, 32, 64, 128] },

  heads: [
    {
      key: "det",
      label: "Detection",
      group: "Object detection",
      outputs: ["Class", "Bounding box"],
      arch: "TOOD",
      levels: "P3–P7",
      detail: "20 logits + 4 distances",
      note: "anchor-free, task-aligned assigner (α = 1.0, β = 6.0, top 13 candidates per box)",
    },
    {
      key: "seg",
      label: "Segmentation",
      group: "Semantic segmentation",
      outputs: ["Segmentation mask"],
      arch: "Semantic FPN",
      levels: "P2–P5",
      detail: "21 logits, 128 ch",
      note: "summed at stride 4, upsampled inside the loss",
    },
  ],

  /** L = 0.7·L_det + 0.3·L_seg (Eq 3.3.7). Fig 3.7 prints 0.5/0.5 — that figure is wrong. */
  loss: { det: 0.7, seg: 0.3, label: "0.7 · L_det + 0.3 · L_seg" },

  training: {
    optimizer: "AdamW",
    baseLr: "5e-5",
    segHeadLr: "0.5× base, weight decay 0.1",
    epochs: 50,
    batch: 6,
    warmup: "500 linear steps, then half-cosine to zero",
    earlyStopping: "patience 10",
    seeds: "3 runs, seeds 0-2, mean reported",
    checkpoint: "best validation bbox AP + mIoU",
  },

  /** ImageNet statistics, applied to all three streams. */
  normalization: {
    mean: [123.675, 116.28, 103.53],
    std: [58.395, 57.12, 57.375],
  },

  /** What a user-facing confidence score actually is (p. 32). */
  scoreDefinition: "√(classification score × alignment probability)",
};

/**
 * The forward path, as a graph rather than a row of columns: the frame fans out into three
 * stems, merges at the fusion point, crosses one shared trunk, and splits again at the neck
 * into two task branches with their own outputs. Pipeline.jsx draws this; every string here
 * is derived from MODEL above so the diagram can never drift from the reported config.
 */
export const ARCHITECTURE = {
  input: { label: "Dive frame", sub: `${MODEL.input.width} × ${MODEL.input.height}` },

  /** The dashed frame around the stems, the fusion point and the shared trunk. */
  trunkFrame: { title: `${MODEL.backbone} backbone`, note: "ImageNet-1k pretrained" },

  stemsCaption: `per-stream stem + ${MODEL.fusion.at}`,
  stems: MODEL.streams.map((s) => ({ key: s.key, label: s.label, sub: `${s.channels} ch` })),

  fusion: { label: MODEL.fusion.label, sub: `${MODEL.fusion.detail} ch` },
  trunk: { label: `${MODEL.backbone} C3–C5`, sub: "shared trunk" },
  neck: { label: MODEL.neck.label, sub: MODEL.neck.detail },

  /** One dashed frame per task: the head that reads the pyramid, and what it emits. */
  branches: MODEL.heads.map((h) => ({
    key: h.key,
    title: h.group,
    edge: h.levels,
    head: { label: h.arch, sub: h.detail },
    outputs: h.outputs,
  })),
};

/** Dataset facts (Table 3.1 and pp. 20-22). */
export const DATASET = {
  name: "JODD",
  longName: "J-EDI Organism Detection Dataset",
  source: "JAMSTEC E-Library of Deep-sea Images",
  images: 8151,
  instances: 15621,
  classes: 20,
  splits: { train: 4864, val: 847, test: 2440 },
  trainInstances: 9306,
  years: "1984-2021",
  platforms: "ROVs and HOVs, regions around Japan",
  annotations: "COCO JSON — class label and bounding box",
  maskMethod: "SAM3 prompted with each JODD box, reviewed instance-by-instance, rejects corrected in GIMP",
  rights: "Frames remain the property of JAMSTEC (p. 23)",
  credit: "JAMSTEC",
};

/** Title-page facts (THESIS-SPEC.md header). */
export const THESIS = {
  author: "Gian Angelo S. Tongzon",
  course: "CMSC 199.2",
  degree: "BS Computer Science",
  institution: "University of the Philippines Tacloban",
};
