#!/bin/sh
# serve.sh: bring the whole thing up on the cslab01 HOST with one command.
#
#     sh scripts/serve.sh              # start everything
#     sh scripts/serve.sh --rebuild    # force a fresh image build first
#     sh scripts/serve.sh --check      # run every precondition, start nothing
#
# Then, from the laptop:
#
#     ssh -N -L 3200:127.0.0.1:3200 <user>@<box>
#     open http://localhost:3200
#
# WHAT IT DOES, in order, stopping at the first thing that is wrong:
#
#   1. reads box.env and refuses to continue while a required value is blank
#   2. checks docker, nvidia-smi, node, the bundle's own files and the two ports
#   3. refreshes inference/mantanet_v20_pinned.ipynb from the live notebook and
#      verifies its md5
#   4. runs scripts/gpu-guard.sh, so it will not start on top of a training run
#   5. builds mantanet-api:box if it is missing
#   6. starts the model API, waits for /health to report model_available:true, and
#      confirms it bound 127.0.0.1 rather than 0.0.0.0
#   7. starts the web server on 127.0.0.1:3200
#
# Ctrl-C stops both and removes the container. Everything it starts is torn down by the
# trap, so a failed start never leaves a half-running service for the next person to find.
#
# This replaces the old manual procedure (`nohup uvicorn app:app --host 0.0.0.0 --port
# 8001 &` inside the shared Jupyter container). That one bound every interface on a box
# with other users and no authentication, lost its pip installs on every container
# restart, and had nothing stopping it starting during a training run.

set -eu

# ---------------------------------------------------------------------------
# Locate the bundle. Absolute paths only: SeaBed's first startup failure was a
# relative repo path in a docker mount, which docker resolved against its own
# daemon root rather than the caller's directory.
# ---------------------------------------------------------------------------
SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$SCRIPT_DIR/.." && pwd)
cd "$ROOT"

CONTAINER=mantanet-api
IMAGE=mantanet-api:box
PINNED_MD5=1aa6680a0e1b901cfc3e9f9b4260b0a2
PINNED_NB="$ROOT/inference/mantanet_v20_pinned.ipynb"
HEALTH_TIMEOUT=240

REBUILD=0
CHECK_ONLY=0
while [ $# -gt 0 ]; do
  case "$1" in
    --rebuild) REBUILD=1; shift ;;
    --check) CHECK_ONLY=1; shift ;;
    -h|--help) sed -n '2,36p' "$0"; exit 0 ;;
    *) echo "serve.sh: unknown argument '$1'" >&2; exit 2 ;;
  esac
done

say()  { printf '%s\n' "$*"; }
step() { printf '\n== %s\n' "$*"; }
die()  { printf '\nFAILED: %s\n' "$1" >&2; shift; for l in "$@"; do printf '  %s\n' "$l" >&2; done; printf '\n' >&2; exit 1; }

# ---------------------------------------------------------------------------
# 1. box.env
# ---------------------------------------------------------------------------
step "configuration"

[ -f "$ROOT/box.env" ] || die "box.env is missing." \
  "This file holds everything that depends on the box: the training image name," \
  "the host path of /workspace/gian, and the GPU UUID. It is git-ignored." \
  "" \
  "  cp box.env.example box.env && \${EDITOR:-nano} box.env" \
  "" \
  "Fill it in from the output of: sh scripts/box-check.sh"

# `set -a` exports everything the file defines, which is what both servers and the
# docker build all need. box.env is plain KEY=VALUE, same dialect as .env.local.
set -a
# shellcheck disable=SC1091
. "$ROOT/box.env"
set +a

MANTANET_API_PORT="${MANTANET_API_PORT:-8001}"
PORT="${PORT:-3200}"
BOX_PIP_OFFLINE="${BOX_PIP_OFFLINE:-1}"
# Empty by default, and that is the right default. See the web server block below.
BOX_WEB_CHECKPOINT_LABEL="${BOX_WEB_CHECKPOINT_LABEL:-}"
BOX_NOTEBOOK_REL="${BOX_NOTEBOOK_REL:-notebooks/mantanet/mantanet_v20_marinenet_cnnonly.ipynb}"
BOX_CONVNEXT_WEIGHTS_REL="${BOX_CONVNEXT_WEIGHTS_REL:-weights/convnext_small-0c510722.pth}"

missing=""
for v in BOX_TRAINING_IMAGE BOX_WORKSPACE_HOST BOX_GPU_UUID BOX_GPU_INDEX; do
  eval "val=\${$v:-}"
  [ -n "$val" ] || missing="$missing $v"
done
[ -z "$missing" ] || die "box.env still has blank required values:$missing" \
  "Each one is annotated in box.env with the scripts/box-check.sh section that reports it."

[ -d "$BOX_WORKSPACE_HOST" ] || die "BOX_WORKSPACE_HOST is not a directory on this host: $BOX_WORKSPACE_HOST" \
  "This must be the HOST path that the shared container mounts at /workspace/gian," \
  "not the in-container path. box-check.sh prints the mount table."

say "  image        $BOX_TRAINING_IMAGE"
say "  workspace    $BOX_WORKSPACE_HOST"
say "  gpu          index $BOX_GPU_INDEX, $BOX_GPU_UUID"
say "  ports        api $MANTANET_API_PORT, web $PORT (both 127.0.0.1 only)"
say "  pip source   $([ "$BOX_PIP_OFFLINE" = "1" ] && echo 'bundled wheelhouse' || echo 'container index')"

# ---------------------------------------------------------------------------
# 2. Tools, bundle contents, ports
# ---------------------------------------------------------------------------
step "preconditions"

have() { command -v "$1" >/dev/null 2>&1; }

have docker || die "docker is not on PATH." "Run this on the cslab01 host, as a user in the docker group."
docker ps >/dev/null 2>&1 || die "docker is installed but this account cannot talk to the daemon." \
  "box-check.sh reports whether docker works without sudo. If it needs sudo, that is a" \
  "decision for the box owner, not something this script should assume."

have nvidia-smi || die "nvidia-smi is not on PATH." "Run this on the host, not inside a container."

# Node runs the web server. docs/guide.md section 4 lists "Node on the host or in the
# container" as an open question precisely because there is no fallback yet: if the host
# has no Node, the answer is a Node image moved across with docker save/load, and that
# decision has not been made. Say so rather than improvising one here.
have node || die "node is not on PATH on this host." \
  "The web server is plain Node with no dependencies, but it still needs a Node runtime." \
  "docs/guide.md section 4 leaves this open: if the host genuinely has no Node, the plan is to" \
  "move a Node image over with docker save/load. Report the box-check output and decide."

NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
[ "$NODE_MAJOR" -ge 22 ] 2>/dev/null || die "node $(node --version 2>/dev/null || echo '?') is too old." \
  "src/data/frames.js uses import attributes (import x from './y.json' with { type: 'json' })," \
  "which needs Node 22 or newer. Node 22+ or a Node 22 container image."

for f in scripts/serve-web.mjs scripts/_http.mjs scripts/_env.mjs scripts/gpu-guard.sh \
         api/predict.js api/frames.js api/health.js api/_lib/store.js \
         src/data/frames.js src/data/model.js src/data/classes.js src/data/predictions.json \
         inference/app.py inference/contract.py inference/adapter.py \
         inference/Dockerfile.box inference/requirements-box.txt \
         inference/box/record-base-versions.py inference/box/assert-base-versions.py \
         dist/index.html; do
  [ -e "$ROOT/$f" ] || die "the bundle is incomplete: $f is missing." \
    "Rebuild it on the laptop with: npm run bundle"
done

if [ "$BOX_PIP_OFFLINE" = "1" ]; then
  ls -1 "$ROOT"/wheelhouse/*.whl >/dev/null 2>&1 || die "BOX_PIP_OFFLINE=1 but the bundle has no wheels." \
    "On the laptop: powershell -File scripts\\make-wheelhouse.ps1 -PyTag \${BOX_PY_TAG:-311} -Clean" \
    "then npm run bundle. Or set BOX_PIP_OFFLINE=0 to install from the container's index."
fi

WEIGHTS="$BOX_WORKSPACE_HOST/$BOX_CONVNEXT_WEIGHTS_REL"
[ -f "$WEIGHTS" ] || die "the local ConvNeXt weights are missing: $WEIGHTS" \
  "The box has no torch.hub access, so build_branches(pretrained=True) cannot download" \
  "them. They have to exist on disk."

# Port collisions matter more than usual here: --network host means the container binds
# the host's ports directly, so Jupyter on 8000 or a leftover uvicorn on 8001 collides
# silently at container start rather than at bind time.
port_busy() {
  if have ss; then ss -ltn 2>/dev/null | grep -q "[:.]$1 "
  elif have netstat; then netstat -ltn 2>/dev/null | grep -q "[:.]$1 "
  else return 1; fi
}
for p in "$MANTANET_API_PORT" "$PORT"; do
  if port_busy "$p"; then
    die "port $p is already in use on this host." \
      "Find it with: ss -ltnp | grep ':$p'" \
      "A leftover run of this script: docker rm -f $CONTAINER, and kill the node process."
  fi
done

say "  docker       $(docker version --format '{{.Server.Version}}' 2>/dev/null || echo '?')"
say "  node         $(node --version)"
say "  bundle       complete"
say "  ports        $MANTANET_API_PORT and $PORT are free"

# ---------------------------------------------------------------------------
# 3. The pinned notebook
#
# adapter.py loads the model's own source out of a notebook, and depends on exact cell
# indices (61 for the config, 65 for the offline build_branches patch). The LIVE notebook
# is rewritten by training drivers, so loading it directly is how the service silently
# starts predicting with a different configuration than the checkpoint was trained under.
# The md5 is the only thing standing between those two outcomes.
# ---------------------------------------------------------------------------
step "pinned notebook"

LIVE_NB="$BOX_WORKSPACE_HOST/$BOX_NOTEBOOK_REL"
md5_of() {
  if have md5sum; then md5sum "$1" | cut -d' ' -f1
  elif have md5; then md5 -q "$1"
  else python3 -c 'import hashlib,sys;print(hashlib.md5(open(sys.argv[1],"rb").read()).hexdigest())' "$1"
  fi
}

if [ -f "$PINNED_NB" ] && [ "$(md5_of "$PINNED_NB")" = "$PINNED_MD5" ]; then
  say "  already pinned and md5 matches"
else
  [ -f "$LIVE_NB" ] || die "no pinned notebook, and the live one is not where box.env says: $LIVE_NB" \
    "Set BOX_NOTEBOOK_REL in box.env to its path relative to BOX_WORKSPACE_HOST."
  LIVE_MD5=$(md5_of "$LIVE_NB")
  if [ "$LIVE_MD5" != "$PINNED_MD5" ]; then
    die "the live notebook no longer matches the pinned md5." \
      "  expected  $PINNED_MD5" \
      "  found     $LIVE_MD5" \
      "  file      $LIVE_NB" \
      "" \
      "Training has rewritten it since the checkpoint was exported. Do NOT just copy it:" \
      "adapter.py asserts cell 61 holds the config and cell 65 holds the build_branches" \
      "patch, and a renumbered notebook would either fail that assert or, worse, pass it" \
      "with different hyperparameters. Find the revision that matches, or re-verify" \
      "adapter.py against the new one and update PINNED_MD5 in adapter.py and here."
  fi
  cp "$LIVE_NB" "$PINNED_NB"
  say "  copied from $LIVE_NB"
  say "  md5 $PINNED_MD5 verified"
fi

# ---------------------------------------------------------------------------
# 4. The GPU guard
# ---------------------------------------------------------------------------
step "gpu guard"
sh "$ROOT/scripts/gpu-guard.sh" --uuid "$BOX_GPU_UUID" || exit $?

if [ "$CHECK_ONLY" = "1" ]; then
  printf '\n== all preconditions pass. --check means nothing was started.\n\n'
  exit 0
fi

# ---------------------------------------------------------------------------
# Teardown. Registered before anything is started, so an error between here and
# the end cannot leave a container or a node process behind.
# ---------------------------------------------------------------------------
WEB_PID=""
cleanup() {
  code=$?
  trap - INT TERM EXIT
  printf '\n== stopping\n'
  if [ -n "$WEB_PID" ]; then
    kill "$WEB_PID" 2>/dev/null || true
    wait "$WEB_PID" 2>/dev/null || true
    say "  web server stopped"
  fi
  if docker ps -a --format '{{.Names}}' 2>/dev/null | grep -qx "$CONTAINER"; then
    docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
    say "  container removed"
  fi
  say "  check with: docker ps   and   ss -ltnp | grep -E ':($MANTANET_API_PORT|$PORT)'"
  printf '\n'
  exit $code
}
trap cleanup INT TERM EXIT

# ---------------------------------------------------------------------------
# 5. Build
# ---------------------------------------------------------------------------
step "image"
if [ "$REBUILD" = "1" ] || ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
  say "  building $IMAGE from $BOX_TRAINING_IMAGE"
  # Context is the bundle root, not inference/, because the wheelhouse is a sibling of
  # inference/ and docker cannot COPY from outside the context.
  docker build \
    -f "$ROOT/inference/Dockerfile.box" \
    --build-arg BASE_IMAGE="$BOX_TRAINING_IMAGE" \
    --build-arg PIP_OFFLINE="$BOX_PIP_OFFLINE" \
    --build-arg EXPECT_TORCH="${BOX_TORCH_VERSION:-}" \
    --build-arg EXPECT_NUMPY="${BOX_NUMPY_VERSION:-}" \
    -t "$IMAGE" \
    "$ROOT"
else
  say "  $IMAGE already built (--rebuild to force)"
fi

# ---------------------------------------------------------------------------
# 6. The model API
#
# Every mount is :ro. The container reads a checkpoint out of a shared training
# workspace; it has no business being able to write there, and docs/guide.md section 6 is
# explicit that /workspace/gian/outputs must not gain an INFERENCE_SERVICE_DO_NOT_TRAIN
# directory.
#
# --network host plus --host 127.0.0.1 inside gives loopback on the host and nothing
# else. No -p, ever: publishing the port would expose an unauthenticated model service
# to every other user of the box.
#
# --shm-size 1g because the container's default /dev/shm is 64 MB, which torch DataLoader
# workers exhaust.
# ---------------------------------------------------------------------------
step "model api"

TORCH_CACHE=/opt/torchhome/hub/checkpoints/$(basename "$BOX_CONVNEXT_WEIGHTS_REL")

set -- \
  --rm --detach --name "$CONTAINER" \
  --gpus "device=$BOX_GPU_INDEX" \
  --network host \
  --shm-size 1g \
  -e MANTANET_API_PORT="$MANTANET_API_PORT" \
  -e TORCH_HOME=/opt/torchhome \
  -e PYTHONDONTWRITEBYTECODE=1 \
  -v "$ROOT/inference:/workspace/inference:ro" \
  -v "$BOX_WORKSPACE_HOST:/workspace/gian:ro" \
  -v "$WEIGHTS:$TORCH_CACHE:ro"

# Only pass the checkpoint path if box.env overrode it. Otherwise adapter.py's own
# default applies, and there is one less place for the two to disagree.
if [ -n "${BOX_CHECKPOINT_PATH:-}" ]; then
  set -- "$@" -e MANTANET_CHECKPOINT="$BOX_CHECKPOINT_PATH"
fi

docker run "$@" "$IMAGE" >/dev/null
say "  container $CONTAINER started on GPU $BOX_GPU_INDEX"

# Health probe. curl if the box has it, Node otherwise, so this works either way.
fetch() {
  if have curl; then curl -fsS -m 5 "$1" 2>/dev/null
  else node -e 'fetch(process.argv[1],{signal:AbortSignal.timeout(5000)}).then(r=>r.ok?r.text():Promise.reject()).then(t=>process.stdout.write(t)).catch(()=>process.exit(1))' "$1"
  fi
}

say "  waiting for the model to load (up to ${HEALTH_TIMEOUT}s: torch, the notebook, then the checkpoint)"
waited=0
HEALTH=""
while [ "$waited" -lt "$HEALTH_TIMEOUT" ]; do
  if ! docker ps --format '{{.Names}}' | grep -qx "$CONTAINER"; then
    printf '\n'
    say "  --- last 40 lines from the container ---"
    docker logs --tail 40 "$CONTAINER" 2>&1 || true
    die "the container exited while starting." \
      "A missing mount or an adapter.py assertion is the usual cause; the log above says which."
  fi
  BODY=$(fetch "http://127.0.0.1:$MANTANET_API_PORT/health" || true)
  if [ -n "$BODY" ]; then
    FLAT=$(printf '%s' "$BODY" | tr -d ' ')
    case "$FLAT" in
      *'"model_available":true'*) HEALTH="$BODY"; break ;;
    esac
    # It answers but the model is not up. If the adapter has given a reason, the wait is
    # pointless: a failed checkpoint load does not retry itself.
    case "$FLAT" in
      *'"why_unavailable":null'*) : ;;
      *'"why_unavailable":"'*)
        printf '\n'
        say "  /health says: $BODY"
        say "  --- last 40 lines from the container ---"
        docker logs --tail 40 "$CONTAINER" 2>&1 || true
        die "the service is up but the model is not, and it reported why (above)." \
          "This does not resolve itself. Common causes: the checkpoint path, the pinned" \
          "notebook's md5, the test annotations' md5, or no GPU visible in the container."
        ;;
    esac
  fi
  printf '.'
  sleep 3
  waited=$((waited + 3))
done
printf '\n'

[ -n "$HEALTH" ] || { \
  say "  --- last 40 lines from the container ---"; docker logs --tail 40 "$CONTAINER" 2>&1 || true; \
  die "/health never reported model_available:true within ${HEALTH_TIMEOUT}s."; }

say "  /health  $HEALTH"

case "$(printf '%s' "$HEALTH" | tr -d ' ')" in
  *'"device":"cuda'*) say "  device   running on the GPU" ;;
  *) die "the model loaded but is NOT on a GPU: $HEALTH" \
       "adapter.py should have refused to import without CUDA, so this is worth" \
       "understanding before using any output. Check --gpus and the NVIDIA runtime." ;;
esac

# The binding check, from docs/guide.md step 2's acceptance criterion. Automated here because
# it is the one mistake with a security consequence and the one easiest to forget.
if have ss; then
  BIND=$(ss -ltn 2>/dev/null | grep "[:.]$MANTANET_API_PORT " || true)
  case "$BIND" in
    *0.0.0.0:$MANTANET_API_PORT*|*\*:$MANTANET_API_PORT*|*::$MANTANET_API_PORT*)
      die "the API bound every interface, not loopback:" "$BIND" \
        "The box is shared and this service has no authentication. Not continuing." ;;
    *) say "  binding  $(printf '%s' "$BIND" | awk '{print $4}' | head -n1) (loopback only)" ;;
  esac
fi

# ---------------------------------------------------------------------------
# 7. The web server
#
# MANTANET_CHECKPOINT IS DELIBERATELY LEFT UNSET, and that is not an oversight.
#
# In api/_lib/store.js it is a descriptor the console prints, not a file it opens. The
# web server has no way to know which checkpoint the service actually loaded: the
# container reads its own MANTANET_CHECKPOINT, and the two can disagree the moment anyone
# sets BOX_CHECKPOINT_PATH. Printing "best.pth" here would be an unverifiable claim that
# goes stale silently.
#
# It also changes what STORED frames report. store.js derives `source` from this variable,
# so with it set, a frame replayed out of src/data/predictions.json comes back as
# source: "model" even though no inference ran. Leaving it unset reports those as
# source: "stored", which is what they are.
#
# Unset, the console shows "held by the inference service, not named here" for uploads,
# which is both true and what scripts/upload-check.mjs asserts. Set
# BOX_WEB_CHECKPOINT_LABEL in box.env only if you specifically want a name on the page.
#
# Exported rather than prefixed because the value is conditional, and a prefix
# assignment cannot be omitted on a single command.
# ---------------------------------------------------------------------------
step "web server"

export PORT
export MANTANET_INFERENCE_URL="http://127.0.0.1:$MANTANET_API_PORT"
if [ -n "$BOX_WEB_CHECKPOINT_LABEL" ]; then
  export MANTANET_CHECKPOINT="$BOX_WEB_CHECKPOINT_LABEL"
  say "  checkpoint label  \"$BOX_WEB_CHECKPOINT_LABEL\" (the page will print this name)"
else
  unset MANTANET_CHECKPOINT
fi

node "$ROOT/scripts/serve-web.mjs" &
WEB_PID=$!

sleep 2
if ! kill -0 "$WEB_PID" 2>/dev/null; then
  die "the web server exited immediately. Its output is above."
fi

cat <<BANNER

== up

  on the box      http://127.0.0.1:$PORT
  model api       http://127.0.0.1:$MANTANET_API_PORT  (container $CONTAINER)

  from a laptop   ssh -N -L $PORT:127.0.0.1:$PORT <user>@<box>
                  then open http://localhost:$PORT

  Ctrl-C stops both and removes the container.

BANNER

wait "$WEB_PID"
