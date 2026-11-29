# SPDX-License-Identifier: AGPL-3.0-only
# Stage 1: fetch YOLO11s and export it to ONNX (needs PyTorch; not shipped).
FROM python:3.13-slim AS export
RUN pip install --no-cache-dir ultralytics==8.4.220 onnx onnxslim
WORKDIR /models
RUN python -c "from ultralytics import YOLO; YOLO('yolo11s.pt').export(format='onnx', imgsz=640, simplify=True, opset=17)"

# Stage 2: the service - ONNX Runtime on CPU, no PyTorch.
FROM python:3.13-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY --from=export /models/yolo11s.onnx /models/yolo11s.onnx
COPY LICENSE README.md detect.py server.py ./
ENV PORT=8080 SCANNER_MODEL=/models/yolo11s.onnx
EXPOSE 8080
USER nobody
CMD ["python", "server.py"]
