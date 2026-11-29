# SPDX-License-Identifier: AGPL-3.0-only
"""
The scanner service: a photo in, the things in it out.

    POST /detect   body: the photo's bytes (image/jpeg, image/png, image/webp)
                   -> {"model": "yolo11s", "boxes": [{"box": [x, y, w, h], "label": "person", "score": 0.81}]}
    GET  /health   -> {"ok": true, "model": "yolo11s"}
    GET  /source   -> where this service's source code is published (AGPL-3.0 section 13)

Boxes are normalised to the photo (0..1). Set SCANNER_TOKEN to require
`Authorization: Bearer <token>` on /detect. Standard library HTTP only, so
the image is small.
"""
from __future__ import annotations

import hmac
import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from detect import Detector

MODEL_PATH = os.environ.get("SCANNER_MODEL", "/models/yolo11s.onnx")
MODEL_NAME = os.path.splitext(os.path.basename(MODEL_PATH))[0]
TOKEN = os.environ.get("SCANNER_TOKEN", "")
SOURCE_URL = os.environ.get("SCANNER_SOURCE_URL", "")
MAX_BYTES = 15 * 1024 * 1024

detector = Detector(MODEL_PATH)


class Handler(BaseHTTPRequestHandler):
    server_version = "figmark-scanner"

    def _json(self, status: int, body: dict) -> None:
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:  # noqa: N802
        if self.path == "/health":
            return self._json(200, {"ok": True, "model": MODEL_NAME})
        if self.path == "/source":
            return self._json(200, {"license": "AGPL-3.0-only", "source": SOURCE_URL or None})
        self._json(404, {"error": "not_found"})

    def do_POST(self) -> None:  # noqa: N802
        if self.path != "/detect":
            return self._json(404, {"error": "not_found"})
        if TOKEN and not hmac.compare_digest(self.headers.get("Authorization", ""), f"Bearer {TOKEN}"):
            return self._json(401, {"error": "unauthorized"})
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > MAX_BYTES:
            return self._json(413 if length > MAX_BYTES else 400, {"error": "bad_size"})
        try:
            found = detector.detect_bytes(self.rfile.read(length))
        except Exception:  # an unreadable photo is no boxes, not a crash
            return self._json(422, {"error": "unreadable_image"})
        self._json(200, {"model": MODEL_NAME, "boxes": [{"box": list(f.box), "label": f.label, "score": f.score} for f in found]})

    def log_message(self, fmt: str, *args) -> None:  # keep photos' details out of logs
        pass


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8080"))
    print(f"scanner ({MODEL_NAME}) on :{port}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
