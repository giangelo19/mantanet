"""Record what the TRAINING IMAGE shipped, before Dockerfile.box touches pip.

This runs as the first build step of inference/Dockerfile.box and writes a small JSON
file that assert-base-versions.py compares against afterwards.

WHY CAPTURE INSTEAD OF HARDCODE. The guard has to work before anyone has run
scripts/box-check.sh, and no document in this repo records the training image's numpy,
opencv, pillow or torchvision versions (only torch 2.12.1+cu132). Reading them out of
the image makes the check self-contained: it asserts "the web install changed nothing",
which is the property that actually matters, rather than "the versions are the ones I
guessed last week".
"""
import importlib.metadata as md
import json

# Pillow is published as "pillow" but older metadata uses "Pillow", and opencv is either
# the headless build or the full one depending on the image. Probe all the spellings and
# keep whatever is really installed.
CANDIDATES = [
    "torch",
    "torchvision",
    "numpy",
    "pillow",
    "Pillow",
    "opencv-python",
    "opencv-python-headless",
    "timm",
    "pycocotools",
]

found = {}
for name in CANDIDATES:
    try:
        found[name.lower()] = md.version(name)
    except md.PackageNotFoundError:
        continue

with open("/opt/mantanet-base-versions.json", "w") as fh:
    json.dump(found, fh, indent=2, sort_keys=True)

print("base image ships:")
for key in sorted(found):
    print("  %-28s %s" % (key, found[key]))

if "torch" not in found:
    raise SystemExit(
        "FAIL: this base image has no torch, so it is not the training image.\n"
        "      Pass --build-arg BASE_IMAGE=<the image box-check.sh reported>."
    )
