"""MantaNet inference service (FastAPI).

Concurrency note: the model is loaded once at startup and inference is
serialised behind a lock, so run exactly ONE worker -- extra workers would load
extra copies of the weights for no gain, which on a shared GPU box also means
extra VRAM. On CPU a 60M-parameter model takes seconds per image, so callers
should use generous timeouts.
"""
from __future__ import annotations

import base64
import binascii
import io
import logging
import re
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from PIL import Image, ImageOps
from pydantic import BaseModel

import contract

# adapter is imported inside try/except so that nothing in it can stop the
# service from booting; a failure is reported through /health and 503s.
try:
    import adapter
    _ADAPTER_IMPORT_ERROR = None
except BaseException as _exc:  # noqa: BLE001 - boot must never fail here
    adapter = None
    _ADAPTER_IMPORT_ERROR = f"adapter.py could not be imported: {type(_exc).__name__}"

VERSION = "0.1.0"
MAX_BYTES = 12 * 1024 * 1024
log = logging.getLogger("mantanet")
_state = {"model": None, "load_error": None}
_infer_lock = threading.Lock()
_PATH_RE = re.compile(r"([A-Za-z]:\\[^\s'\"]+|/[^\s'\"]+/[^\s'\"]*)")


def _scrub(text: str) -> str:
    return _PATH_RE.sub("<path>", text)


def _status() -> tuple[bool, str | None]:
    """Return (available, reason)."""
    if adapter is None:
        return False, _ADAPTER_IMPORT_ERROR
    if _state["load_error"]:
        return False, _state["load_error"]
    if not adapter.MODEL_AVAILABLE:
        return False, adapter.WHY_UNAVAILABLE or "Model unavailable."
    if _state["model"] is None:
        return False, "Model has not finished loading."
    return True, None


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if adapter is not None and adapter.MODEL_AVAILABLE:
        try:
            _state["model"] = adapter.load_model()
        except Exception as exc:  # noqa: BLE001
            log.exception("load_model failed")
            _state["load_error"] = _scrub(
                f"Checkpoint could not be loaded ({type(exc).__name__}): {exc}"
            )
    yield


app = FastAPI(title="MantaNet inference", version=VERSION, lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


class PredictRequest(BaseModel):
    image: str
    # 0.0 by default: the console has its own threshold slider and filters client-side,
    # so the service must return every detection the model emits. A non-zero default here
    # would silently hide instances from the slider's range.
    threshold: float = 0.0


def _err(status: int, message: str, code: str = "ERROR") -> JSONResponse:
    return JSONResponse(status_code=status, content={"ok": False, "code": code, "message": message})


def _decode_image(data: str) -> Image.Image:
    if data.startswith("data:"):
        _, _, data = data.partition(",")
    data = "".join(data.split())
    if len(data) * 3 // 4 > MAX_BYTES + 3:
        raise ValueError("too large")
    try:
        raw = base64.b64decode(data, validate=True)
    except (binascii.Error, ValueError):
        raise LookupError("not base64")
    if len(raw) > MAX_BYTES:
        raise ValueError("too large")
    try:
        img = Image.open(io.BytesIO(raw))
        img.load()
    except Exception:
        raise LookupError("not an image")
    # Honour EXIF orientation so W/H match what the user sees in a browser.
    img = ImageOps.exif_transpose(img)
    return img.convert("RGB")


def _device() -> str:
    """The device the model is really on.

    Prefers the adapter's own DEVICE flag; otherwise asks the model, which works
    for any nn.Module without importing torch here; otherwise says it does not
    know. Never guesses, because this field is how a caller confirms a GPU host
    is actually using its GPU.
    """
    declared = getattr(adapter, "DEVICE", None) if adapter is not None else None
    if declared:
        return str(declared)
    model = _state["model"]
    if model is None:
        return "unknown"
    try:
        return str(next(model.parameters()).device)
    except Exception:  # noqa: BLE001 - an opaque model object is allowed
        return "unknown"


@app.get("/health")
def health():
    ok, why = _status()
    return {"ok": True, "model_available": ok, "why_unavailable": why,
            "device": _device(), "version": VERSION}


@app.post("/predict")
def predict(req: PredictRequest):
    try:
        img = _decode_image(req.image)
    except ValueError:
        return _err(413, "Image is larger than 12 MB after decoding.", "TOO_LARGE")
    except LookupError as e:
        return _err(415, f"Upload is not a valid image ({e}).", "BAD_IMAGE")
    except Exception:
        log.exception("decode failed")
        return _err(415, "Upload could not be decoded as an image.", "BAD_IMAGE")

    ok, why = _status()
    if not ok:
        return _err(503, why or "Model unavailable.", "NO_CHECKPOINT")

    width, height = img.size
    try:
        with _infer_lock:
            prepared = adapter.preprocess(img)
            instances, semantic = adapter.infer(_state["model"], prepared)
        contract.validate_instances(instances)
        contract.validate_semantic(semantic)
    except contract.ContractError as e:
        log.exception("adapter violated contract")
        return _err(500, _scrub(str(e)), "CONTRACT_ERROR")
    except Exception:
        log.exception("inference failed")
        return _err(500, "Inference failed on the server.", "INFERENCE_ERROR")

    thr = min(max(req.threshold, 0.0), 1.0)
    instances = [i for i in instances if i["conf"] >= thr]
    return {"ok": True, "instances": instances, "semantic": semantic,
            "size": {"width": width, "height": height}, "source": "model"}
