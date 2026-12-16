FROM python:3.11-slim-bookworm AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
RUN useradd --create-home --uid 10001 scanner

FROM base AS ocr
WORKDIR /srv/backend
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*
COPY finetuneocr/project/backend/requirements-onnx.txt .
RUN pip install --no-cache-dir -r requirements-onnx.txt opencv-python==4.11.0.86 onnxruntime==1.32.0 && pip check

FROM ocr AS demo
WORKDIR /srv/web
COPY requirements.txt .
# RapidOCR already requires the full OpenCV wheel. Never install two cv2 providers.
RUN grep -v '^opencv-python-headless' requirements.txt > web.txt \
    && pip install --no-cache-dir -r web.txt mongomock==4.3.0 && pip check \
    && mkdir data && chown scanner:scanner data
COPY app app
COPY rules rules
COPY static static
COPY finetuneocr/project/backend/app/ocr/rapid_ocr.py finetuneocr/project/backend/app/ocr/
COPY finetuneocr/project/backend/app/preprocessing/corrections.py finetuneocr/project/backend/app/preprocessing/
ENV COMPLISCAN_CLOUD_DEMO=1 OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MALLOC_ARENA_MAX=2
USER scanner
CMD ["sh", "-c", "exec python -m uvicorn app.main:app --host 0.0.0.0 --port \"${PORT:-10000}\" --no-access-log"]
