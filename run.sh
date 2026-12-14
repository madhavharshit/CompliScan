#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"

if [ ! -x .venv/bin/python ]; then python3 -m venv .venv; fi
.venv/bin/python -m pip install -r requirements.txt

# Start only the local service owned by this launcher. A configured remote
# service is left alone. Do not stop other developers' processes on port 8001.
if [ -z "${FINETUNEOCR_URL:-}" ]; then
  export FINETUNEOCR_URL=http://127.0.0.1:8001
  backend=finetuneocr/project/backend
  if [ ! -x "$backend/venv/bin/python" ]; then python3 -m venv "$backend/venv"; fi
  "$backend/venv/bin/python" -m pip install -r "$backend/requirements-onnx.txt"
  (cd "$backend" && exec venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8001) &
  ocr_pid=$!
  trap 'kill "$ocr_pid" 2>/dev/null || true' EXIT
  for i in {1..60}; do
    sleep 1
    if ! kill -0 "$ocr_pid" 2>/dev/null; then echo "OCR service stopped" >&2; exit 1; fi
    if curl -fs --max-time 2 "$FINETUNEOCR_URL/health" >/dev/null; then break; fi
  done
  curl -fsS --max-time 3 "$FINETUNEOCR_URL/health" >/dev/null || exit 1
fi
.venv/bin/python -m app.main
