/**
 * JODD class registry — the 20 detection classes.
 *
 * Ids and names come from the dataset's COCO `categories` array, supplied by the training
 * machine (docs/web_export_handoff.md). They replace an earlier guess made from the
 * manuscript's long-tail ordering, which had 19 of 20 ids wrong.
 *
 * Cross-check that gives confidence in this list: all 14 class names the manuscript does
 * state appear here, and exactly 6 names appear that it never states — comb-jelly, crinoid,
 * octopus, squat-lobster, squid and urchin. That matches "only 14 of 20 are named" exactly.
 *
 * Confirm once more against the real COCO JSON when the export lands; the handoff presents
 * these as "verify against the JSON, which is the authority".
 *
 * Model output indices are 0-19 (`cat2label = enumerate(sorted(category_ids))`), so a model
 * index maps to a `cls` here as `index + 1`. The segmentation map uses the SAME 0-19 for the
 * twenty classes and 20 for BACKGROUND (`cfg.background_index == num_classes == 20`); 255 is
 * ignore, in ground truth only. Map value 0 is `machine`, NOT background — reading it as
 * background would silently relabel every machine region. The exporter maps back via
 * `label2cat` before writing JSON, so
 * `cls` in predictions.json is already the COCO category id used below.
 */

export const BACKGROUND_ID = 20;

/**
 * Long-tail tiers from Table 3.1 (p. 21), training split = 9,306 instances.
 * The ids per tier are derived from the manuscript's named head and tail classes; the mid
 * tier is the remainder.
 */
export const TIERS = {
  head: { label: "Head", share: 73.7, range: "592-2,492 instances", classes: 5 },
  mid: { label: "Mid", share: 24.6, range: "62-430 instances", classes: 10 },
  tail: { label: "Tail", share: 1.7, range: "19-42 instances", classes: 5 },
};

export const CLASSES = [
  { id: 1, name: "machine", common: "equipment, not an organism", color: "#8f9bab", tier: "head" },
  { id: 2, name: "shrimp", common: "shrimp", color: "#f09ab0", tier: "mid" },
  { id: 3, name: "crab", common: "crab", color: "#d9552f", tier: "head" },
  { id: 4, name: "squat-lobster", common: "squat lobster", color: "#d8a13c", tier: "mid" },
  { id: 5, name: "sea-spider", common: "sea spider", color: "#a68a5b", tier: "tail" },
  { id: 6, name: "fish", common: "fish", color: "#5b8bf0", tier: "head" },
  { id: 7, name: "shark", common: "shark", color: "#4a7fa0", tier: "tail" },
  { id: 8, name: "ray", common: "ray", color: "#5fb0d8", tier: "tail" },
  { id: 9, name: "squid", common: "squid", color: "#9568e0", tier: "mid" },
  { id: 10, name: "octopus", common: "octopus", color: "#7f5cc0", tier: "mid" },
  { id: 11, name: "coral/sea-anemone", common: "coral or anemone", color: "#ef8354", tier: "head" },
  { id: 12, name: "jellyfish", common: "jellyfish", color: "#c56ec0", tier: "mid" },
  { id: 13, name: "comb-jelly", common: "ctenophore", color: "#e07ac8", tier: "mid" },
  { id: 14, name: "sea-cucumber", common: "sea cucumber", color: "#2fa0c0", tier: "mid" },
  { id: 15, name: "urchin", common: "sea urchin", color: "#44b5a6", tier: "mid" },
  { id: 16, name: "starfish", common: "sea star", color: "#e05478", tier: "head" },
  { id: 17, name: "crinoid", common: "sea lily or feather star", color: "#6fc24a", tier: "mid" },
  { id: 18, name: "ragworm", common: "ragworm", color: "#d04f9c", tier: "tail" },
  { id: 19, name: "tunicate", common: "sea squirt", color: "#cf6a56", tier: "tail" },
  { id: 20, name: "sponge", common: "sponge", color: "#8a9420", tier: "mid" },
];

/** The six the manuscript never names. Surfaced in the UI as a transparency note. */
export const UNNAMED_IN_THESIS = ["squat-lobster", "squid", "octopus", "comb-jelly", "urchin", "crinoid"];

const BY_ID = new Map(CLASSES.map((c) => [c.id, c]));

const UNKNOWN_CLASS = {
  id: -1,
  name: "unknown",
  common: "not in the 20-class label space",
  color: "#6b8494",
  tier: "mid",
};

/** Look up a class by id. Never returns undefined, so a bad id cannot crash a render. */
export function byId(id) {
  return BY_ID.get(id) ?? UNKNOWN_CLASS;
}

/** Display label for a class. All 20 are named now, so this is the name itself. */
export function classLabel(id) {
  return byId(id).name;
}

export function classColor(id) {
  return byId(id).color;
}

/** True when the manuscript does not name this class. Used for a transparency marker. */
export function isUnnamedInThesis(id) {
  return UNNAMED_IN_THESIS.includes(byId(id).name);
}

export const CLASS_COUNT = CLASSES.length; // 20 detection classes
export const SEG_LOGIT_COUNT = CLASS_COUNT + 1; // 21 = 20 + background
export const NAMED_IN_THESIS_COUNT = CLASS_COUNT - UNNAMED_IN_THESIS.length; // 14
