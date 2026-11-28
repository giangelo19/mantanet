"""Response contract for the MantaNet inference service.

Every adapter output is validated here before it is returned, so a malformed
result is caught at the service boundary and not in the browser.

instances: list of {"cls": int 1-20, "conf": float 0-1, "box": [x, y, w, h]}
    Box values are fractions of the uploaded image, origin top-left,
    x + w <= 1.001 and y + h <= 1.001. Sorted by conf descending.
semantic: list of {"cls": int 1-20, "share": float 0-100,
                   "polygons": [[[x, y], ...], ...]}
    Polygon points are fractions. Sorted by share descending.
    Sum of shares <= 100.01.
"""
from __future__ import annotations

import math
from typing import Any

NUM_CLASSES = 20
FRAC_TOL = 1.001
SHARE_SUM_TOL = 100.01


class ContractError(ValueError):
    """The adapter returned data that violates the response contract."""


def _is_num(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _check_cls(v: Any, where: str) -> None:
    if not isinstance(v, int) or isinstance(v, bool):
        raise ContractError(f"{where}.cls must be an int, got {v!r}")
    if not 1 <= v <= NUM_CLASSES:
        raise ContractError(f"{where}.cls must be in 1..{NUM_CLASSES}, got {v!r}")


def _check_coord(v: Any, where: str) -> None:
    if not _is_num(v) or not math.isfinite(v):
        raise ContractError(f"{where} must be a finite number, got {v!r}")
    if v > 1.0 + 1e-9 and v > FRAC_TOL:
        raise ContractError(
            f"{where} = {v!r} is above 1.0: pixels were returned where "
            "fractions of the original image (0-1) are required. Divide x and "
            "w by the original image width and y and h by its height."
        )
    if v < 0:
        raise ContractError(f"{where} = {v!r} is negative; fractions must be >= 0")


def validate_instances(instances: Any) -> None:
    if not isinstance(instances, list):
        raise ContractError(f"instances must be a list, got {type(instances).__name__}")
    prev_conf = None
    for i, inst in enumerate(instances):
        where = f"instances[{i}]"
        if not isinstance(inst, dict):
            raise ContractError(f"{where} must be a dict, got {type(inst).__name__}")
        for key in ("cls", "conf", "box"):
            if key not in inst:
                raise ContractError(f"{where} is missing field '{key}'")
        _check_cls(inst["cls"], where)
        conf = inst["conf"]
        if not _is_num(conf) or not math.isfinite(conf) or not 0 <= conf <= 1:
            raise ContractError(f"{where}.conf must be a number in 0..1, got {conf!r}")
        box = inst["box"]
        if not isinstance(box, (list, tuple)) or len(box) != 4:
            raise ContractError(f"{where}.box must be [x, y, w, h], got {box!r}")
        for name, v in zip("xywh", box):
            _check_coord(v, f"{where}.box.{name}")
        if box[0] + box[2] > FRAC_TOL:
            raise ContractError(f"{where}.box x + w = {box[0] + box[2]!r} exceeds 1.001")
        if box[1] + box[3] > FRAC_TOL:
            raise ContractError(f"{where}.box y + h = {box[1] + box[3]!r} exceeds 1.001")
        if prev_conf is not None and conf > prev_conf:
            raise ContractError(
                f"{where}.conf = {conf!r} is higher than the previous item "
                f"({prev_conf!r}); instances must be sorted by conf descending"
            )
        prev_conf = conf


def validate_semantic(semantic: Any) -> None:
    if not isinstance(semantic, list):
        raise ContractError(f"semantic must be a list, got {type(semantic).__name__}")
    prev_share = None
    total = 0.0
    for i, item in enumerate(semantic):
        where = f"semantic[{i}]"
        if not isinstance(item, dict):
            raise ContractError(f"{where} must be a dict, got {type(item).__name__}")
        for key in ("cls", "share", "polygons"):
            if key not in item:
                raise ContractError(f"{where} is missing field '{key}'")
        _check_cls(item["cls"], where)
        share = item["share"]
        if not _is_num(share) or not math.isfinite(share) or not 0 <= share <= 100:
            raise ContractError(f"{where}.share must be a number in 0..100, got {share!r}")
        polys = item["polygons"]
        if not isinstance(polys, list):
            raise ContractError(f"{where}.polygons must be a list, got {type(polys).__name__}")
        for j, poly in enumerate(polys):
            if not isinstance(poly, list):
                raise ContractError(f"{where}.polygons[{j}] must be a list of [x, y] points")
            for k, pt in enumerate(poly):
                pw = f"{where}.polygons[{j}][{k}]"
                if not isinstance(pt, (list, tuple)) or len(pt) != 2:
                    raise ContractError(f"{pw} must be [x, y], got {pt!r}")
                _check_coord(pt[0], pw + ".x")
                _check_coord(pt[1], pw + ".y")
        if prev_share is not None and share > prev_share:
            raise ContractError(
                f"{where}.share = {share!r} is higher than the previous item "
                f"({prev_share!r}); semantic must be sorted by share descending"
            )
        prev_share = share
        total += share
    if total > SHARE_SUM_TOL:
        raise ContractError(f"semantic shares sum to {total!r}, which exceeds {SHARE_SUM_TOL}")


def mask_to_polygons(mask, max_points: int = 60, min_frac: float = 0.0005):
    """Convert a binary mask (H x W) to fraction-coordinate polygons.

    Returns outer contours, largest first, each simplified with approxPolyDP
    until it has fewer than max_points points. Components smaller than
    min_frac of the frame area are dropped.

    Fallback: if cv2 cannot be imported this returns [] (no polygons) rather
    than failing, so the service still answers; shares are unaffected.
    """
    try:
        import cv2
        import numpy as np
    except Exception:  # cv2 unavailable: degrade to no polygons
        return []

    m = np.asarray(mask)
    if m.ndim != 2:
        raise ContractError(f"mask must be 2-D (H x W), got shape {m.shape}")
    h, w = m.shape
    m8 = (m > 0).astype("uint8")
    contours, _ = cv2.findContours(m8, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    contours = sorted(contours, key=cv2.contourArea, reverse=True)
    frame = float(h * w)
    out = []
    for c in contours:
        if cv2.contourArea(c) / frame < min_frac:
            continue
        peri = cv2.arcLength(c, True)
        eps = 0.001 * peri
        approx = c
        for _ in range(40):
            approx = cv2.approxPolyDP(c, eps, True)
            if len(approx) < max_points:
                break
            eps = eps * 1.4 if eps > 0 else 0.5
        pts = approx.reshape(-1, 2)
        if len(pts) < 3:
            continue
        out.append([[float(x) / w, float(y) / h] for x, y in pts])
    return out
