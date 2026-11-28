"""Fail the build if the web layer disturbed the training image's tensor stack.

THE FAILURE THIS EXISTS TO CATCH. A pip install that moves torch off its CUDA build is
not a visible error. The image builds, the container starts, /health answers, and then
inference either runs quietly on the CPU or dies with an opaque CUDA error at the worst
possible moment. docs/guide.md section 6 puts "do not pip install torch" first for that
reason. Catching it in `docker build` costs nothing and catching it on defence day costs
everything.

THE SECOND FAILURE. Dockerfile.box installs with --no-deps, which trusts
requirements-box.txt to be the complete closure. If it is short by one transitive
dependency, the build succeeds and the first upload returns 500 with an ImportError
buried in the log. So this also imports every module app.py imports, which settles it at
build time.

Optional: EXPECT_TORCH / EXPECT_NUMPY, if set, are checked against the base image too.
Fill them in from scripts/box-check.sh output via box.env once it has been run.
"""
import importlib.metadata as md
import json
import os
import sys

with open("/opt/mantanet-base-versions.json") as fh:
    before = json.load(fh)

problems = []

for pkg, was in sorted(before.items()):
    # timm and pycocotools are recorded for the log but are not part of the contract:
    # nothing in the web layer could touch them.
    if pkg in ("timm", "pycocotools"):
        continue
    try:
        now = md.version(pkg)
    except md.PackageNotFoundError:
        problems.append("%s: was %s, now MISSING (the web install removed it)" % (pkg, was))
        continue
    if now != was:
        problems.append("%s: was %s, now %s (the web install changed it)" % (pkg, was, now))

for var, pkg in (("EXPECT_TORCH", "torch"), ("EXPECT_NUMPY", "numpy")):
    want = (os.environ.get(var) or "").strip()
    if want and before.get(pkg) != want:
        problems.append(
            "%s: %s=%s but this base image ships %r, so BASE_IMAGE is probably not the "
            "training image" % (pkg, var, want, before.get(pkg))
        )

# What app.py imports at module scope, the web layer's own entry points, AND the
# third-party modules the pinned notebook's `%%module src.*` cells import.
#
# That last group is why this list is longer than it looks like it should be. The base
# PyTorch image ships none of cv2, pycocotools, scipy or timm, and the first two of those
# were each found the hard way: the service built cleanly, started, and then failed at
# model-load time with a ModuleNotFoundError from deep inside an exec'd notebook cell.
# --no-deps means the manifest is the only thing standing between a short closure and
# that failure, so every one of these is imported here, at build time, where the error
# costs nothing.
#
# adapter.py itself is NOT imported: it needs the checkpoint, the pinned notebook and the
# annotations, which arrive as run-time mounts and are not in the image by design.
for mod in (
    "torch",
    "numpy",
    "cv2",
    "PIL.Image",
    "fastapi",
    "fastapi.middleware.cors",
    "fastapi.responses",
    "pydantic",
    "uvicorn",
    "multipart",
    "starlette",
    # The notebook's model code.
    "pycocotools",
    "pycocotools.mask",
    "pycocotools.coco",
    "scipy",
    "timm",
):
    try:
        __import__(mod)
    except Exception as exc:
        problems.append("import %s failed: %s: %s" % (mod, type(exc).__name__, exc))

try:
    import torch

    print("torch %s  cuda build %s" % (torch.__version__, torch.version.cuda))
except Exception as exc:  # already reported above; do not mask the real list
    print("torch could not be imported: %s" % type(exc).__name__)

# Deliberately NOT torch.cuda.is_available(): `docker build` is given no GPU, so it is
# expected to be False here and proves nothing either way. The run-time check lives in
# scripts/serve.sh, which refuses to continue until /health reports device cuda:0.

if problems:
    print("")
    print("BUILD FAILED. The web layer disturbed the base image, or the closure is short:")
    print("")
    for p in problems:
        print("  - " + p)
    print("")
    print("  Retrying will not help. Fix inference/requirements-box.in, regenerate with")
    print("  scripts/make-wheelhouse.ps1, rebuild the bundle, then build again.")
    print("")
    sys.exit(1)

print("version assert OK: the base image's tensor stack is untouched.")
