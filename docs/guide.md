# Serving MantaNet from cslab01, SeaBed-style: working guide

Handoff for any session picking up this work. Read this first, then `docs/MODEL-SETUP.md`
(Route B) for the current state in detail. Last updated 2026-11-28.

## 1. Goal

Run **both** the console website and the live model on the school GPU box (`cslab01`), each
bound to `127.0.0.1` only, so a laptop needs nothing but `ssh` and a browser:

```
laptop                                  cslab01 (host)
browser http://localhost:3200 ── ssh -L 3200:127.0.0.1:3200 ──▶ Node web server   127.0.0.1:3200
                                                                  serves dist/ + api/ handlers
                                                                  │ uploads → MANTANET_INFERENCE_URL
                                                                  ▼
                                                                FastAPI model API 127.0.0.1:8001
                                                                  dedicated Docker image, --network host,
                                                                  --gpus, one worker, read-only mounts
```

This copies the design of a sibling project, SeaBed Lens (its guide was pasted into the
session that made this file and is **not** in the repo; the parts that matter are in
section 7). The public Vercel deployment is untouched: it keeps serving Route A (stored
predictions) and cannot reach the box.

## 2. Decisions already made (by the user, 2026-11-27)

| Question | Decision |
|---|---|
| Where does the website run? | **On cslab01.** Laptop only tunnels one port (3200). |
| How is the model API run? | **Dedicated image, SeaBed-style**: `FROM` the training image, web packages only with `--no-deps`, version assert, read-only mounts, `127.0.0.1` + `--network host`, one `serve.sh`. |
| Is the GPU shared with training? | **Sometimes, ad hoc.** Need a guard that refuses to start while any other compute process is on our GPU. No pause/resume procedure needed. |
| What serves the website on the box? | **A Node server** on the box: a production sibling of `scripts/dev-api.mjs` that also serves `dist/`. One code path with Vercel. Not a Python reimplementation of `/api`. |
| How do packages reach the box? | **Undecided, pending the box check** (section 4). |

Do not reopen these unless the box check makes one impossible; if it does, say which fact
blocks it and ask.

## 3. What exists today (Route B, working since 2026-11-21)

- `inference/`: FastAPI service. `app.py` and `contract.py` are **do not edit**;
  `adapter.py` is the only model-side file. Contract: `GET /health`, `POST /predict`
  (keep these paths; do not rename to SeaBed's `/api/v1/*`).
- It runs by hand inside the shared PyTorch/Jupyter container on cslab01, at
  `172.17.0.2:8001`, bound `0.0.0.0`, started with `nohup uvicorn ...`. Jupyter holds 8000
  in that container. The container is `--rm`, so `fastapi`/`uvicorn` must be re-pip-installed
  after every restart.
- `adapter.py` paths (all inside the container): checkpoint
  `/workspace/gian/outputs/c2f_CNNONLY_lossw_fixed_73_convnexts_mosaicquad_ann1102_rfs_rarecp_simple_aug_s1/checkpoints/best.pth`
  (overridable by `MANTANET_CHECKPOINT`), pinned notebook `mantanet_v20_pinned.ipynb` next
  to `adapter.py` (md5 `1aa6680a0e1b901cfc3e9f9b4260b0a2`), test annotations
  `/workspace/gian/data/ann_11-02-26/test_11-02-26.json` (md5 asserted). On the box the
  service lives in `/workspace/inference`.
- The model used "GPU 1" of cslab01 and saw it as `cuda:0`; about 1.3 GB of GPU memory.
- Laptop side: `npm start` (`scripts/dev-all.mjs`) opens a supervised SSH forward
  (`scripts/tunnel.mjs`, configured from git-ignored `.env.local`:
  `MANTANET_SSH_USER`, `MANTANET_SSH_HOSTS`, `MANTANET_TUNNEL_REMOTE`, `MANTANET_TUNNEL_PORT`,
  `MANTANET_SSH_KEY`), then `dev-api` on 3000 and Vite on 5173.
- Acceptance: `inference/acceptance/acceptance_test.py` replays the 8 Route A frames
  through `http://localhost:8001/predict`; all 8 passed (worst: conf 1e-4, box 0.04 px,
  share 0.005 pt). `scripts/upload-check.mjs` checks the upload path end to end and refuses
  a stand-in service.

**Problems this work fixes:** the API is reachable by every other user of the shared box
(Docker bridge, no auth); packages vanish on restart; startup is manual; nothing stops it
starting on top of a training run; the laptop needs Node and the whole repo.

## 4. Step 0: the box check (written, not yet run)

`scripts/box-check.sh` is a read-only survey. The user runs it on the cslab01 **host** and
pastes the output back. It now travels inside the bundle, so one copy covers both this
step and everything after it:

```
npm run bundle                                     # PowerShell, on the laptop
scp bundle/mantanet-box.tar.gz <user>@<box>:~/
ssh <user>@<box> "tar -xzf ~/mantanet-box.tar.gz && cd ~/mantanet-box && sh scripts/box-check.sh" > box-check.out 2>&1
# if it cannot find the container: CONTAINER=<name> sh scripts/box-check.sh
```

Or just the one script, if nothing else is wanted on the box yet:

```
scp scripts/box-check.sh <user>@<box>:~/
ssh <user>@<box> "sh ~/box-check.sh" > box-check.out 2>&1
```

Every blank in `box.env.example` carries a comment naming the section of this output that
fills it, so transcribing the answers is mechanical.

It reports, and the next steps depend on:

| Fact | Decides |
|---|---|
| Docker usable without sudo; NVIDIA runtime present | Whether a dedicated image is possible at all |
| Training image name and its torch / numpy / opencv / pillow versions | The `FROM` line and the version assert |
| Container mounts (host path of `/workspace/gian`, `/workspace/inference`) | The `-v ...:ro` mounts |
| pip / npm / Docker Hub reachable from host and container | Online build on the box vs offline bundle from the laptop |
| Node on the host or in the container | Whether the web server runs natively or needs a Node image moved via `docker save`/`load` |
| GPU list, UUIDs, current compute processes | Which GPU to pin (`--gpus '"device=N"'`) and what the guard checks |
| Listeners on 3200 / 8000 / 8001 | Port collisions under `--network host` |
| Live notebook md5 | Whether the pinned copy is still the reference |

**Known contradiction to resolve:** the docs and memory say the box has no internet, yet
`pip install fastapi ...` worked in the container on 2026-11-21
(`docs/GPU-INFERENCE-BRIEF.md` line 122). Likely PyPI is mirrored or proxied while
GitHub and torch.hub are blocked. The check settles it. SeaBed's own setup does not help
here: its lab PC had internet and built everything on the box.

## 5. The build plan (after the box check)

Each step lists its acceptance criterion.

1. **`inference/Dockerfile.box`** (keep the existing `inference/Dockerfile`, which targets
   HuggingFace Spaces). `FROM <training-image>`; `pip install --no-deps --require-hashes -r
   requirements-box.txt` (fastapi, starlette, uvicorn, python-multipart, pydantic and their
   pure-Python deps, hash-pinned); a `RUN python3 -c` assert that torch and numpy equal the
   training image's versions; `CMD uvicorn app:app --host 127.0.0.1 --port 8001 --workers 1`.
   If the registry is unreachable, install from a wheelhouse copied into the build context.
   *Done when:* the image builds on the box and the version assert passes.
2. **Run it.** `docker run --rm --name mantanet-api --gpus '"device=N"' --network host
   --shm-size 1g`, with the repo, checkpoint, annotations, weights and the `inference/` code
   mounted `:ro` at the same in-container paths `adapter.py` already uses (so `adapter.py`
   needs no edit). Absolute paths only. *Done when:* `curl -s http://127.0.0.1:8001/health`
   on the host shows `"model_available":true,"device":"cuda:0"`, and
   `ss -ltnp | grep 8001` shows `127.0.0.1:8001`, not `0.0.0.0` or `*`.
3. **`scripts/gpu-guard.sh`**: exit non-zero if `nvidia-smi --query-compute-apps` lists any
   process on the GPU we pin (by UUID), with a clear message naming the PID and memory. No
   queue logic. *Done when:* it blocks with a running training job and passes on an idle GPU.
4. **`scripts/serve-web.mjs`**: Node standard library only. Reuses `dev-api.mjs`'s adapter
   for the `api/` handlers, also serves `dist/` statically with an SPA fallback to
   `index.html`, and listens on `127.0.0.1:${PORT:-3200}`. It must refuse to bind any other
   host. Env: `MANTANET_INFERENCE_URL=http://127.0.0.1:8001`, `MANTANET_CHECKPOINT=best.pth`.
   Factor the shared request adapter out of `dev-api.mjs` rather than copying it. *Done
   when:* `/`, a deep route, `/api/health` and an upload all work through port 3200 on the box.
5. **`scripts/serve.sh`** (run on the box host): guard, then build the image if missing,
   start the API, wait for `/health` to report `model_available:true`, then start the web
   server. Ctrl-C stops both and leaves no container or temp files. *Done when:* one command
   brings everything up from cold, and Ctrl-C leaves `docker ps` and `ss -ltnp` clean.
6. **Getting the website onto the box.** `npm run build` on the laptop (PowerShell, see
   section 6), then copy `dist/`, `api/`, `src/data/`, `scripts/serve-web.mjs` and its
   helpers. `api/` imports from `src/data/`, so that must travel too. No `node_modules` is
   needed if `serve-web.mjs` uses only the standard library. Add a script that makes this
   bundle. *Done when:* the bundle runs on the box with no `npm install`.
7. **Laptop tunnel mode.** `scripts/tunnel.mjs` already supports this through config:
   `MANTANET_TUNNEL_REMOTE=127.0.0.1:3200`, `MANTANET_TUNNEL_PORT=3200`. Add an npm script
   (e.g. `npm run remote`) that opens only the tunnel, waits for `http://localhost:3200/api/health`,
   and prints the URL, without starting `dev-api` or Vite. *Done when:* a laptop with the repo
   opens the console at `http://localhost:3200`. Document the plain
   `ssh -N -L 3200:127.0.0.1:3200 <user>@<box>` too, for laptops without the repo.
8. **Parity check.** Point `inference/acceptance/acceptance_test.py` at the new API (via the
   tunnel or on the box) and require all 8 frames to pass at the old tolerances; then run
   `scripts/upload-check.mjs` against `http://localhost:3200`. *Done when:* both pass, and
   the result is recorded in `docs/MODEL-SETUP.md`.
9. **Docs.** Update `docs/MODEL-SETUP.md` B1/B2a (new start and stop commands, binding,
   guard, the laptop's single port) and `inference/README.md`. Retire the `nohup` and
   `0.0.0.0` instructions. Update this file's status table.

## 6. Constraints that are easy to break

- **Do not `pip install torch`** anywhere on the box. The container ships its own CUDA
  build (2.12.1+cu132); a wheel over it breaks GPU access. That is why `--no-deps` matters.
- **Exactly one uvicorn worker.** `app.py` serialises inference behind a lock; more
  workers load more copies of the model onto the GPU.
- **Do not normalise in preprocessing.** The model normalises its three colour streams
  internally; adding ImageNet mean/std outside is silent corruption.
- **Model code comes from the pinned notebook copy**, md5-checked. Never load the live
  notebook; training rewrites it. There is no `src/` package on the box.
- **The box has no torch.hub access**; the offline `build_branches` patch and local
  ConvNeXt weights in `/workspace/gian/weights/` are required. Test the container once
  with `--network none`.
- **Bind `127.0.0.1` only**, for both servers. The box is shared and neither server has
  authentication. Never publish a port or open a firewall rule.
- **No invented figures in the UI.** Do not surface latency, FPS or timings from the live
  service, even though SeaBed measured them (see `CLAUDE.md`).
- **Box addresses, the account name and keys stay out of the repo.** They live in
  `.env.local` (git-ignored) on the laptop.
- **On Windows, run npm and node through PowerShell.** Through Bash, npm reports exit 0
  and installs nothing. Verify the result, do not trust the exit code.
- **Run `npm run verify`** after any change to `api/`, `src/` or `scripts/`.
- Page copy uses no em dashes.

## 7. SeaBed Lens reference, condensed

What the sibling project did, for patterns to copy:

- API image `FROM` the training image; `pip install --no-cache-dir --no-deps
  --require-hashes -r requirements-container.txt`; build-time assert
  `{'torch': ..., 'numpy': ...} == installed`; `ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1`;
  `CMD uvicorn ... --host 127.0.0.1 --port 8000 --workers 1 --no-access-log`.
- Run: `docker run --rm --gpus all --network host --shm-size 1g`, every mount `:ro`
  (repo, `~/.cache/torch`, the app code), `-e DEVICE=cuda`, absolute paths (a relative
  repo path was their first startup failure). Health went `starting` → `ok` in about 6 s.
- `gpu_guard.sh` refused to start if `nvidia-smi` listed any compute process.
- Website (Next.js) proxied `/api/v1/*` to the API, so the browser saw one origin with no
  CORS and only one port to forward. Built with the API URL, started on `--hostname 127.0.0.1`.
- Laptop: `ssh -N -L 3200:127.0.0.1:3200 <user>@<pc>`. "channel 2: open failed: connect
  failed" means the tunnel works but nothing listens on the box's 3200.
- Security checklist: `ss -ltnp` shows only `127.0.0.1:` for both ports; SSH keys, not
  passwords; read-only mounts; uploads kept in memory only; stop test servers afterwards.
- Parity: reproduce the stored test AP exactly first, save raw outputs for fixed test images
  **at the batch size the API uses** (batch 4 vs 1 moved a box ~1.7 px), compare through
  the live API, and pair predictions by IoU within each label, not by score order.
  MantaNet's existing acceptance test already does the equivalent for 8 frames.

## 8. The bundle

Everything that goes to the box is assembled by `scripts/make-bundle.mjs`:

```
powershell -File scripts\make-wheelhouse.ps1 -PyTag 311 -Clean   # once, or when the pins change
npm run verify                                                   # build + the three suites
npm run bundle                                                   # -> bundle/mantanet-box.tar.gz
```

The bundle is self-contained and needs **no `npm install` on the box**: `serve-web.mjs`
uses only the Node standard library. Verified by running it from the unpacked bundle with
no `node_modules` present.

| In the bundle | What it is |
|---|---|
| `dist/`, `api/`, `src/data/` | the built console and the real Vercel handlers. `api/_lib/store.js` imports `../../src/data/`, so the relative layout is preserved exactly |
| `scripts/serve-web.mjs`, `_http.mjs`, `_env.mjs` | the web server. `_http.mjs` is the request adapter factored out of `dev-api.mjs`, so the two servers cannot drift |
| `scripts/serve.sh` | the one-command launcher. `--check` runs every precondition and starts nothing |
| `scripts/gpu-guard.sh` | blocks on a busy GPU, matched by UUID |
| `scripts/box-check.sh` | the read-only survey |
| `inference/*.py`, `Dockerfile.box`, `box/*.py` | the service and its image |
| `inference/requirements-box.txt` | 15 packages, pinned and sha256-hashed |
| `wheelhouse/` | those 15 wheels, 3.5 MB, for an offline build |
| `box.env.example` | the one file holding every box-specific value |
| `README.md`, `SHA256SUMS.txt`, `.dockerignore` | generated: box-side quickstart, transfer check, build context |

**`box.env` is the whole interface to the box.** Every unknown from section 4 lives there
and nowhere else, so nothing else has to change when the box check comes back. Required:
`BOX_TRAINING_IMAGE`, `BOX_WORKSPACE_HOST`, `BOX_GPU_UUID`, `BOX_GPU_INDEX`. It is
git-ignored.

Two things are deliberately **not** in the bundle:

- **The pinned notebook.** `serve.sh` copies it from the live notebook on the box and
  refuses to continue unless the md5 is `1aa6680a0e1b901cfc3e9f9b4260b0a2`. It cannot
  come from the repo, because the repo has never held it.
- **`node_modules`.** There is nothing to install.

### A name collision worth knowing about

`MANTANET_CHECKPOINT` means two different things in the two processes: `adapter.py` reads
it as the checkpoint's **full path**, while `api/_lib/store.js` reads it as a short
**descriptor the console displays**. One value for both would print the box's filesystem
layout onto the page. `serve.sh` keeps them apart, which is why `box.env` calls them
`BOX_CHECKPOINT_PATH` and `BOX_WEB_CHECKPOINT_LABEL`.

## 9. Status

Last updated 2026-11-28.

| Step | State |
|---|---|
| Decisions (section 2) | Done |
| `scripts/box-check.sh` | Written, syntax-checked, **not yet run on the box** |
| 1. `inference/Dockerfile.box` + pinned requirements | **Written.** Needs `BOX_TRAINING_IMAGE` from the box check before it can build. The install line was dry-run against the wheelhouse: 15 hashes verified, exit 0 |
| 2. Run it (mounts, `--gpus`, loopback) | **Written** into `serve.sh`, including the post-start `ss -ltnp` binding assert. Not yet run |
| 3. `scripts/gpu-guard.sh` | **Done and tested** against a stub `nvidia-smi`: passes on an idle GPU, passes when another card is busy, blocks on ours, honours `--allow-pid`, and exits 2 rather than "idle" on an unknown UUID |
| 4. `scripts/serve-web.mjs` | **Done and tested.** Serves `/`, deep SPA routes, `/api/*`, refuses any bind but loopback, rejects traversal, 404s a missing asset instead of masking it with the shell |
| 5. `scripts/serve.sh` | **Written.** Early failure paths tested (no `box.env`, blank values, bad workspace path). The docker and health-wait paths need the box |
| 6. Getting it onto the box | **Done.** `npm run bundle`, verified to run with no `node_modules` |
| 7. Laptop tunnel mode (`npm run remote`) | **Not started.** Plain `ssh -N -L 3200:127.0.0.1:3200` is documented in the bundle's README and works today |
| 8. Parity check | **Not started.** `inference/acceptance/` travels in the bundle so it can run on the box |
| 9. Docs (`MODEL-SETUP.md` B1/B2a, `inference/README.md`) | **Not started.** Still describes the `nohup` / `0.0.0.0` procedure |

**The one blocker is still the box check.** Four values in `box.env` cannot be guessed:
the training image name, the host path behind `/workspace/gian`, and the GPU UUID and
index. `BOX_PY_TAG` should be confirmed too: the wheelhouse is built for CPython 3.11,
and if the container is 3.12 the `pydantic-core` wheel will not match. A wrong value
there fails loudly on a hash mismatch rather than installing something subtly wrong.
