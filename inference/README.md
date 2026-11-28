# MantaNet inference service

## 1. What this is

A small FastAPI service that accepts one image and returns object detections
and a per-class segmentation summary from the MantaNet model. It is a wrapper:
the model code and checkpoint are not included. `adapter.py` is the single
place where they are plugged in. The service is not a trainer, not a batch
processor, and publishes no latency figure. The adapter shipped here requires
CUDA and refuses to load the model without it, so `/health` reports
`model_available: false` on a CPU-only host; a CPU host needs an edit to
`adapter.py`.

## 2. Local run

    pip install -r requirements.txt
    uvicorn app:app --port 8000

Check it, then post a 1x1 PNG:

    curl http://localhost:8000/health
    curl -X POST http://localhost:8000/predict \
      -H "Content-Type: application/json" \
      -d '{"image":"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==","threshold":0.3}'

Before the model is plugged in, `/predict` returns HTTP 503 with code
`NO_CHECKPOINT`. That confirms the plumbing works.

## 3. Plugging in the model

Edit only the block in `adapter.py` between `EDIT BELOW` and `EDIT ABOVE`.

- The `adapter.py` in this repo is already filled in for the school GPU box:
  it execs the thesis evaluation code from a pinned copy of the training
  notebook, so it needs that notebook, the `src.*` cells and a CUDA torch.
  `docs/GPU-INFERENCE-BRIEF.md` documents how, and `docs/MODEL-SETUP.md`
  covers running it.
- Point `MANTANET_CHECKPOINT` at the checkpoint to override the path compiled
  into the adapter.
- Do not install a torch wheel over a CUDA container's own build; it breaks GPU
  access silently.
- Reuse the evaluation code that produced AP 52.98 / mIoU 58.78. Do not
  re-implement resize, normalisation, score or NMS logic.
- The canvas is 640 wide by 480 tall, no aspect preservation. All output
  coordinates are fractions of the original image.

## 4. Deploying to a HuggingFace Docker Space

1. Create a new Space and choose the Docker SDK, CPU basic hardware. The CPU
   tier needs the `adapter.py` edit described in section 1 first.
2. Upload `app.py`, `adapter.py`, `contract.py`, `requirements.txt`,
   `Dockerfile`, the copied model package, and add the Space front matter
   (`sdk: docker`, `app_port: 7860`) to a `README.md` in the Space repo.
3. Add the checkpoint through Git LFS, or download it at startup inside
   `load_model()` with `huggingface_hub.hf_hub_download`.
4. The free CPU tier sleeps when idle. Call `/health` before a demo to wake
   it, and wait for `model_available` to become true.

## 5. Pointing the web console at it

In the Vercel project settings set `MANTANET_INFERENCE_URL` to the Space URL
with no trailing slash, for example `https://owner-space.hf.space`. The
console's route appends `/predict`. Redeploy after changing the variable.

## 6. Troubleshooting

- 503 NO_CHECKPOINT: the model is not plugged in or failed to load. The
  `message` field and `/health` give the reason.
- Coordinates above 1.0: the adapter returned pixels. The 500 response says so.
  Divide by the original image width and height.
- Slow first request: the Space was asleep or the model is still loading.
  Call `/health` first and wait for `model_available`.
- OpenCV import error on a slim image: install `libglib2.0-0` and `libgl1`
  (the Dockerfile does) and use `opencv-python-headless`, not `opencv-python`.
