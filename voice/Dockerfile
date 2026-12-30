# The voice (ADR 240): a deployable of its own, built from this repository beside the API's image, that says a visit guide's
# narrations with Kokoro and answers the API alone, inside the cluster. The model is in the image, fetched at build and checked
# against its checksum: the pod reads nothing from the internet, and the API's image does not grow.
# Docker Hub's official image, through Google's mirror of it: Docker Hub refuses the runners' anonymous pulls at times.
FROM mirror.gcr.io/library/python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

COPY requirements.txt ./
RUN pip install -r requirements.txt

# Kokoro v1.0, quantized to int8 (92 MB), and its voices (28 MB): the release of kokoro-onnx's model files.
ARG MODELS=https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0
RUN python - <<'PY'
import hashlib, os, urllib.request
os.makedirs("/models", exist_ok=True)
files = {
    "kokoro.onnx": ("kokoro-v1.0.int8.onnx", "6e742170d309016e5891a994e1ce1559c702a2ccd0075e67ef7157974f6406cb"),
    "voices.bin": ("voices-v1.0.bin", "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d"),
}
for name, (source, digest) in files.items():
    path = f"/models/{name}"
    urllib.request.urlretrieve(f"{os.environ['MODELS']}/{source}", path)
    found = hashlib.sha256(open(path, "rb").read()).hexdigest()
    if found != digest:
        raise SystemExit(f"{source}: checksum {found}, expected {digest}")
PY

COPY akoste_voice ./akoste_voice

ENV HOST=0.0.0.0 \
    PORT=10001 \
    KOKORO_MODEL=/models/kokoro.onnx \
    KOKORO_VOICES=/models/voices.bin
EXPOSE 10001

USER 1000:1000
CMD ["python", "-m", "akoste_voice"]
