"""MantaNet model adapter.

THIS IS THE ONLY FILE THE AUTHOR EDITS. Everything model-specific lives here;
app.py and contract.py never import torch or the model code.

Three functions, all inside the EDIT block below:

  load_model()            Build the network, load the checkpoint on CPU, call
                          eval(). Returns an opaque model object. Called once
                          at startup, never per request.
  preprocess(pil_image)   Takes an RGB PIL image at its ORIGINAL size and
                          returns whatever infer() needs. Must keep the
                          original width and height available.
  infer(model, prepared)  Returns (instances, semantic) exactly as specified in
                          contract.py: all coordinates are fractions of the
                          ORIGINAL image, instances sorted by conf descending,
                          semantic sorted by share descending.

Until the block is edited the service still starts: MODEL_AVAILABLE is False
and /predict answers HTTP 503 with WHY_UNAVAILABLE.
"""
from __future__ import annotations

# Flags read by app.py. Defaults describe the unplugged state. The EDIT block
# sets MODEL_AVAILABLE = True once its guarded import succeeds; app.py flips it
# back to False (with a reason) if load_model() raises at startup.
MODEL_AVAILABLE: bool = False
WHY_UNAVAILABLE: str | None = (
    "The MantaNet model has not been plugged in: edit the marked block in adapter.py."
)
# Optional. Set this in the EDIT block to the device the model is actually on,
# e.g. "cuda:0". Left None, app.py infers it from the model and falls back to
# "unknown" rather than claiming a device it cannot verify.
DEVICE: str | None = None

# ===================== EDIT BELOW: plug in your model =====================
#  Implemented 2026-11-21 per docs/inference_service_handoff.md (GPU 1).
#
#  Everything model-side is the thesis eval code itself, exec'd from a PINNED
#  copy of the notebook (md5-checked) exactly the way the notebook's cell-4
#  `%%module` magic does it:
#    * model:          src.models.build_model                (cell 53/66)
#    * arm config:     notebook cell 61, knob lines replaced (seed-1 fixed_73 arm)
#    * offline patch:  notebook cell 65 (StubViT in the discarded ViT slot)
#    * post-process:   src.models.decode.decode_detections / decode_semantic,
#                      and the box mapping + label2cat lines from the body of
#                      src.engine.evaluate.evaluate (cell 57)
#  The ONE repeated piece is preprocess(): the eval path's image loading lives
#  inside CocoDetSegDataset (cell 17) and needs a COCO entry, so its three steps
#  (RGB uint8 -> cv2.resize INTER_LINEAR to the canvas -> float /255) are
#  repeated here verbatim. No mean/std: the model normalises internally.
#  NOT run: cell 63 (it mkdirs outputs/<ARM_NAME>), cell 66 whole, Train cell.
import os
from typing import Any

CHECKPOINT_PATH = os.environ.get(
    "MANTANET_CHECKPOINT",
    "/workspace/gian/outputs/c2f_CNNONLY_lossw_fixed_73_convnexts_mosaicquad_ann1102"
    "_rfs_rarecp_simple_aug_s1/checkpoints/best.pth")
_HERE = os.path.dirname(os.path.abspath(__file__))
PINNED_NB = os.path.join(_HERE, "mantanet_v20_pinned.ipynb")
PINNED_MD5 = "1aa6680a0e1b901cfc3e9f9b4260b0a2"
TEST_ANN = "/workspace/gian/data/ann_11-02-26/test_11-02-26.json"
TEST_ANN_MD5 = "33ab8067ab6a61eb9c80f550aab2148e"
EXPECTED_EPOCH = 35

# Line-start replacements for notebook cell 61 -- identical to the KNOBS dict in
# /workspace/gian/scripts/export_web_console.py (which produced reference/),
# except the name.
_KNOBS = {
    "ARM_NAME": 'ARM_NAME   = "INFERENCE_SERVICE_DO_NOT_TRAIN"',
    "ARM_LOSSW": 'ARM_LOSSW = "fixed_73"',
    "ARM_HEAD": 'ARM_HEAD = "dual"',
    "ARM_SPACES": 'ARM_SPACES = ("rgb", "redcomp", "grayworld")',
    "ARM_BRANCHES": "ARM_BRANCHES = True",
    "ARM_MULTICOLOR": "ARM_MULTICOLOR = False",
    "ARM_CNN_ARCH": 'ARM_CNN_ARCH = "convnext_s"',
    "ARM_ANN": 'ARM_ANN = "11-02-26"',
    "ARM_CNN_LR": "ARM_CNN_LR = None",
    "ARM_MOSAIC_MODE": 'ARM_MOSAIC_MODE = "quadrant"',
    "ARM_MOSAIC ": "ARM_MOSAIC = 0.5",
    "ARM_RFS": "ARM_RFS    = True",
    "ARM_CP": "ARM_CP     = 0.5",
    "ARM_SIMPLE": "ARM_SIMPLE = True",
    "ARM_FLIPONLY": "ARM_FLIPONLY = False",
    "ARM_BATCH": "ARM_BATCH  = 6",
    "ARM_ACCUM": "ARM_ACCUM  = 1",
    "ARM_SEED": "ARM_SEED   = 1",
    "EPOCHS =": "EPOCHS = 1",
    "MAX_IMAGES =": "MAX_IMAGES = None",
}

try:  # guarded import: must never raise at module level
    import hashlib
    import json
    import linecache
    import sys
    import types

    import cv2
    import numpy as np
    import torch

    import contract

    if not torch.cuda.is_available():
        raise RuntimeError("CUDA is not available in this process")
    MODEL_AVAILABLE = True
    WHY_UNAVAILABLE = None
except Exception as _exc:  # noqa: BLE001
    MODEL_AVAILABLE = False
    WHY_UNAVAILABLE = f"Model dependencies could not be imported: {type(_exc).__name__}: {_exc}"


_PACKAGES = ['src', 'src.data', 'src.engine', 'src.models', 'src.models.heads']


def _get_module(name):
    """Verbatim logic of notebook cell 4's _get_module."""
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


def _md5(path):
    with open(path, "rb") as f:
        return hashlib.md5(f.read()).hexdigest()


def load_model() -> Any:
    """Build the thesis model from the pinned notebook and load seed-1 best.pth."""
    global DEVICE
    torch.set_grad_enabled(False)

    got = _md5(PINNED_NB)
    if got != PINNED_MD5:
        raise RuntimeError(f"pinned notebook md5 {got} != {PINNED_MD5}")
    with open(PINNED_NB) as f:
        cells = ["".join(c["source"]) for c in json.load(f)["cells"]]

    # 3a. every %%module cell, in notebook order (what the cell-4 magic does)
    for p in _PACKAGES:
        _get_module(p)
    for src in cells:
        if src.startswith("%%module "):
            head, body = src.split("\n", 1)
            mod = _get_module(head[len("%%module "):].strip())
            linecache.cache[mod.__file__] = (len(body), None, body.splitlines(True), mod.__file__)
            exec(compile(body, mod.__file__, "exec"), mod.__dict__)

    # 3b. config cell 61 (knobs replaced), then offline patch cell 65
    cfg_idx = [i for i, s in enumerate(cells) if "exp = ExperimentConfig(" in s]
    patch_idx = [i for i, s in enumerate(cells) if "_B.build_branches = _cnn_only_build_branches" in s]
    if cfg_idx != [61] or patch_idx != [65]:
        raise RuntimeError(f"unexpected notebook layout: config {cfg_idx}, patch {patch_idx}")
    lines, hit = [], set()
    for line in cells[61].splitlines(keepends=True):
        for k, v in _KNOBS.items():
            if line.startswith(k):
                line = v + "\n"
                hit.add(k)
                break
        lines.append(line)
    if set(_KNOBS) - hit:
        raise RuntimeError(f"config lines not found in cell 61: {set(_KNOBS) - hit}")
    g = {"__name__": "mantanet_service_cfg"}
    exec(compile("".join(lines), "<notebook:cell61>", "exec"), g)
    exec(compile(cells[65], "<notebook:cell65>", "exec"), g)
    exp, device = g["exp"], g["device"]

    from src.data import coco_dataset as _cd
    from src.models import build_model
    from src.models.decode import decode_detections, decode_semantic
    assert (_cd.INPUT_H, _cd.INPUT_W) == (480, 640), (_cd.INPUT_H, _cd.INPUT_W)
    assert exp.model.cnn_arch == "convnext_s" and exp.model.colour_branches
    assert tuple(exp.model.branch_spaces) == ("rgb", "redcomp", "grayworld")
    assert device.type == "cuda", device

    # the build call from cell 66 (cell 66 itself is NOT run: it needs cell 63)
    model = build_model(exp.model, pretrained=exp.pretrained, stub_vit=exp.stub_vit).to(device)
    vit = [n for n, _ in model.named_parameters() if "vit" in n.lower()]   # cell 67's check
    assert not vit and not hasattr(model.backbone, "vit"), "ViT present: cnn_only did not take"

    ck = torch.load(CHECKPOINT_PATH, map_location=device, weights_only=False)  # trusted local ckpt
    res = model.load_state_dict(ck["model"])          # strict=True
    if res.missing_keys or res.unexpected_keys:
        raise RuntimeError(f"state_dict mismatch: {res}")
    if ck["epoch"] + 1 != EXPECTED_EPOCH:
        raise RuntimeError(f"checkpoint epoch {ck['epoch'] + 1} != {EXPECTED_EPOCH}")
    model.eval()

    # label2cat exactly as the dataset/eval build it: enumerate(sorted(cat ids))
    if _md5(TEST_ANN) != TEST_ANN_MD5:
        raise RuntimeError("test annotation md5 mismatch")
    with open(TEST_ANN) as f:
        cat_ids = sorted(c["id"] for c in json.load(f)["categories"])
    cat2label = {c: i for i, c in enumerate(cat_ids)}
    label2cat = {v: k for k, v in cat2label.items()}
    assert label2cat == {i: i + 1 for i in range(20)}, label2cat
    bg = exp.model.background_index
    assert bg == 20 == exp.model.num_classes, bg

    DEVICE = str(next(model.parameters()).device)
    return {"model": model, "cfg": exp.model, "device": device,
            "canvas": (_cd.INPUT_H, _cd.INPUT_W), "label2cat": label2cat, "bg": bg,
            "decode_detections": decode_detections, "decode_semantic": decode_semantic,
            "epoch": ck["epoch"] + 1}


def preprocess(pil_image):
    """The eval path's image steps (cell 17), verbatim: RGB uint8 -> cv2.resize
    INTER_LINEAR on uint8 to the 640x480 canvas -> float /255. No mean/std."""
    arr = np.asarray(pil_image.convert("RGB"))
    h0, w0 = arr.shape[:2]
    x = cv2.resize(arr, (640, 480), interpolation=cv2.INTER_LINEAR)
    t = torch.from_numpy(np.ascontiguousarray(
        x.astype(np.float32).transpose(2, 0, 1) / 255.0))[None]
    return {"t": t, "orig_w": w0, "orig_h": h0}


def infer(model, prepared):
    """Body of src.engine.evaluate.evaluate for one image; nothing added."""
    m, cfg = model["model"], model["cfg"]
    t = prepared["t"].to(model["device"])
    assert tuple(t.shape[-2:]) == model["canvas"]
    w0, h0 = prepared["orig_w"], prepared["orig_h"]
    with torch.no_grad():
        out = m(t)
        H, W = t.shape[-2:]
        d = model["decode_detections"](m, out, (H, W), cfg)[0]
        sem = model["decode_semantic"](out, (H, W), cfg)[0].cpu().numpy()
    sx, sy = w0 / W, h0 / H
    l2c = model["label2cat"]
    instances = []
    for box, s, l in zip(d["boxes"].cpu().numpy(), d["scores"].cpu().numpy(),
                         d["labels"].cpu().numpy()):
        x0, y0, x1, y1 = box.tolist()
        px = [x0 * sx, y0 * sy, (x1 - x0) * sx, (y1 - y0) * sy]   # as evaluate() makes it
        instances.append({"cls": int(l2c[int(l)]), "conf": round(float(s), 4),
                          "box": [round(px[0] / w0, 4), round(px[1] / h0, 4),
                                  round(px[2] / w0, 4), round(px[3] / h0, 4)]})
    instances.sort(key=lambda i: -i["conf"])

    semantic = []
    total = sem.size
    for v in np.unique(sem).tolist():
        if v == model["bg"]:
            continue                      # 20 = background; 0 is machine
        mask = sem == v
        semantic.append({"cls": int(l2c[int(v)]),
                         "share": round(100.0 * float(mask.sum()) / total, 4),
                         "polygons": contract.mask_to_polygons(mask)})
    semantic.sort(key=lambda s: -s["share"])
    return instances, semantic


# ===================== EDIT ABOVE =====================
