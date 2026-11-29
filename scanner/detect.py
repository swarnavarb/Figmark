# SPDX-License-Identifier: AGPL-3.0-only
"""
YOLO11 object detection for sale photos: the boxes Figmark's scan reads.

Looks at a photo whole, then in overlapping tiles (2x2 and 3x3), each
enlarged to the model's input, so a shelf of small figures is found as many
things and not one. Every look's boxes are merged with non-maximum
suppression. Boxes are returned normalised to the photo: [x, y, w, h] in 0..1.
"""
from __future__ import annotations

import io
from dataclasses import dataclass

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps

# COCO class names, in the model's order.
COCO = (
    "person bicycle car motorcycle airplane bus train truck boat traffic_light fire_hydrant stop_sign "
    "parking_meter bench bird cat dog horse sheep cow elephant bear zebra giraffe backpack umbrella handbag "
    "tie suitcase frisbee skis snowboard sports_ball kite baseball_bat baseball_glove skateboard surfboard "
    "tennis_racket bottle wine_glass cup fork knife spoon bowl banana apple sandwich orange broccoli carrot "
    "hot_dog pizza donut cake chair couch potted_plant bed dining_table toilet tv laptop mouse remote keyboard "
    "cell_phone microwave oven toaster sink refrigerator book clock vase scissors teddy_bear hair_drier toothbrush"
).split()

# Whole photo, then 2x2 and 3x3 grids of tiles overlapping by a fifth.
GRIDS = (1, 2, 3)
OVERLAP = 0.2
MIN_SCORE = 0.25
NMS_IOU = 0.5
MAX_BOXES = 120
# Tiles cut a thing in half at their edges: a box touching an inner tile edge is a fragment.
EDGE = 0.01


@dataclass
class Found:
    box: tuple[float, float, float, float]  # x, y, w, h, normalised
    label: str
    score: float


class Detector:
    def __init__(self, model_path: str):
        self.session = ort.InferenceSession(model_path, providers=["CPUExecutionProvider"])
        self.input = self.session.get_inputs()[0]
        self.size = int(self.input.shape[2]) if isinstance(self.input.shape[2], int) else 640

    def _look(self, image: Image.Image) -> list[tuple[float, float, float, float, float, int]]:
        """One look: boxes in the given image's pixels, letterboxed into the model's square input."""
        w, h = image.size
        scale = self.size / max(w, h)
        nw, nh = max(1, round(w * scale)), max(1, round(h * scale))
        canvas = Image.new("RGB", (self.size, self.size), (114, 114, 114))
        canvas.paste(image.resize((nw, nh), Image.BILINEAR), (0, 0))
        x = np.asarray(canvas, dtype=np.float32).transpose(2, 0, 1)[None] / 255.0
        out = self.session.run(None, {self.input.name: x})[0][0]  # (84, N): cx, cy, w, h, 80 scores
        scores = out[4:]
        cls = scores.argmax(0)
        conf = scores.max(0)
        keep = conf >= MIN_SCORE
        boxes = []
        for (cx, cy, bw, bh), c, k in zip(out[:4].T[keep], conf[keep], cls[keep]):
            boxes.append(((cx - bw / 2) / scale, (cy - bh / 2) / scale, bw / scale, bh / scale, float(c), int(k)))
        return boxes

    def detect(self, image: Image.Image) -> list[Found]:
        image = ImageOps.exif_transpose(image).convert("RGB")
        W, H = image.size
        candidates: list[tuple[float, float, float, float, float, int]] = []
        for grid in GRIDS:
            tw, th = W / (grid - (grid - 1) * OVERLAP), H / (grid - (grid - 1) * OVERLAP)
            for gy in range(grid):
                for gx in range(grid):
                    x0, y0 = gx * tw * (1 - OVERLAP), gy * th * (1 - OVERLAP)
                    tile = image.crop((round(x0), round(y0), round(min(W, x0 + tw)), round(min(H, y0 + th))))
                    for bx, by, bw, bh, c, k in self._look(tile):
                        # A box cut by an inner tile edge is part of a thing the bigger looks see whole.
                        if grid > 1 and (
                            (gx > 0 and bx <= EDGE * tw) or (gy > 0 and by <= EDGE * th)
                            or (gx < grid - 1 and bx + bw >= (1 - EDGE) * tw) or (gy < grid - 1 and by + bh >= (1 - EDGE) * th)
                        ):
                            continue
                        candidates.append((bx + x0, by + y0, bw, bh, c, k))
        kept = _nms(candidates)
        found = []
        for bx, by, bw, bh, c, k in kept[:MAX_BOXES]:
            x0, y0 = max(0.0, bx / W), max(0.0, by / H)
            x1, y1 = min(1.0, (bx + bw) / W), min(1.0, (by + bh) / H)
            if x1 - x0 > 0.01 and y1 - y0 > 0.01:
                found.append(Found((round(float(x0), 4), round(float(y0), 4), round(float(x1 - x0), 4), round(float(y1 - y0), 4)), COCO[k], round(float(c), 3)))
        return found

    def detect_bytes(self, data: bytes) -> list[Found]:
        return self.detect(Image.open(io.BytesIO(data)))


def _nms(boxes):
    """Class-agnostic: one place is one thing, whatever the model called it."""
    boxes = sorted(boxes, key=lambda b: -b[4])
    kept = []
    for b in boxes:
        if all(_iou(b, k) < NMS_IOU for k in kept):
            kept.append(b)
    return kept


def _iou(a, b):
    w = min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0])
    h = min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1])
    if w <= 0 or h <= 0:
        return 0.0
    inter = w * h
    return inter / (a[2] * a[3] + b[2] * b[3] - inter)
