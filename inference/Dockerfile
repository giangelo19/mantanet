# HuggingFace Docker Space. Spaces expects the app on port 7860.
FROM python:3.11-slim

# System libraries OpenCV needs on a slim image.
RUN apt-get update && apt-get install -y --no-install-recommends \
    libglib2.0-0 libgl1 curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
# Add the CPU torch wheel here once the author has chosen a version, e.g.
# RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu

COPY . .

# Non-Spaces host: change 7860 here, in EXPOSE, in CMD and in HEALTHCHECK.
EXPOSE 7860

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
    CMD curl -fsS http://localhost:7860/health || exit 1

# One worker only: see the concurrency note in app.py.
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "7860", "--workers", "1"]
