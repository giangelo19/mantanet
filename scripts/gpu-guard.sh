#!/bin/sh
# gpu-guard.sh: refuse to start the inference service while anything else is computing
# on the GPU we are about to pin.
#
# WHY. cslab01's GPUs are shared with training runs, ad hoc (docs/guide.md section 2). The
# model only needs about 1.3 GB, so it will usually fit alongside a training job, and
# that is exactly the problem: it fits, it starts, and then two processes contend for the
# same card. A training run that has been going for two days is worth more than a demo,
# and a demo that stutters mid-defence is worth nothing. So this blocks rather than
# queues. There is no pause or resume procedure by design: the operator decides.
#
# Matching is by GPU UUID, not index. nvidia-smi indices are renumbered by
# CUDA_VISIBLE_DEVICES and by driver reloads, so an index can quietly come to mean a
# different card than the one --gpus pins.
#
# Usage, on the box HOST:
#     BOX_GPU_UUID=GPU-xxxxxxxx-... sh scripts/gpu-guard.sh
#     sh scripts/gpu-guard.sh --uuid GPU-xxxx...      # same thing
#     sh scripts/gpu-guard.sh --allow-pid 12345       # ignore one known-ours process
#
# Exit codes:
#     0  the GPU is idle, go ahead
#     1  something else is on it, do not start
#     2  the guard could not tell (no nvidia-smi, no UUID, bad output). Also do not
#        start: "I do not know" is not "it is free".
#
# scripts/serve.sh calls this first and stops if it does not exit 0.

set -eu

UUID="${BOX_GPU_UUID:-}"
ALLOW_PID=""

while [ $# -gt 0 ]; do
  case "$1" in
    --uuid) UUID="${2:-}"; shift 2 ;;
    --allow-pid) ALLOW_PID="${2:-}"; shift 2 ;;
    -h|--help) sed -n '2,30p' "$0"; exit 0 ;;
    *) echo "gpu-guard: unknown argument '$1'" >&2; exit 2 ;;
  esac
done

if ! command -v nvidia-smi >/dev/null 2>&1; then
  echo "gpu-guard: FAIL (exit 2) nvidia-smi is not on PATH." >&2
  echo "  Run this on the cslab01 HOST, not inside a container." >&2
  exit 2
fi

if [ -z "$UUID" ]; then
  echo "gpu-guard: FAIL (exit 2) no GPU UUID given." >&2
  echo "  Set BOX_GPU_UUID in box.env, or pass --uuid GPU-..." >&2
  echo "  List them with: nvidia-smi --query-gpu=index,uuid --format=csv,noheader" >&2
  exit 2
fi

# Confirm the UUID is a card that actually exists. A typo would otherwise match no
# compute process and be indistinguishable from an idle GPU, which is the one wrong
# answer this script must never give.
if ! nvidia-smi --query-gpu=uuid --format=csv,noheader 2>/dev/null \
     | tr -d ' ' | grep -qx "$UUID"; then
  echo "gpu-guard: FAIL (exit 2) no GPU on this host has UUID $UUID." >&2
  echo "  Available:" >&2
  nvidia-smi --query-gpu=index,uuid,name --format=csv,noheader >&2 || true
  exit 2
fi

INDEX=$(nvidia-smi --query-gpu=index,uuid --format=csv,noheader 2>/dev/null \
        | tr -d ' ' | awk -F, -v u="$UUID" '$2==u {print $1}' | head -n1)

# --query-compute-apps lists only processes with a CUDA context, which is the question
# worth asking: a card can report used memory from a display server or a leaked context
# and still be fine to compute on.
APPS=$(nvidia-smi --query-compute-apps=gpu_uuid,pid,process_name,used_memory \
         --format=csv,noheader 2>/dev/null || true)

if [ -z "${APPS}" ]; then
  echo "gpu-guard: OK   GPU $INDEX ($UUID) has no compute processes."
  exit 0
fi

BUSY=$(printf '%s\n' "$APPS" | awk -F', *' -v u="$UUID" -v skip="$ALLOW_PID" '
  $1 == u && $2 != skip { print }
')

if [ -z "$BUSY" ]; then
  echo "gpu-guard: OK   GPU $INDEX ($UUID) has no compute processes."
  if [ -n "$ALLOW_PID" ]; then
    echo "                (pid $ALLOW_PID was ignored, as asked)"
  fi
  exit 0
fi

echo "gpu-guard: BLOCKED. GPU $INDEX ($UUID) is already in use:" >&2
echo "" >&2
printf '%s\n' "$BUSY" | while IFS=',' read -r _uuid pid pname mem; do
  pid=$(echo "$pid" | tr -d ' ')
  pname=$(echo "$pname" | sed 's/^ *//; s/ *$//')
  mem=$(echo "$mem" | sed 's/^ *//; s/ *$//')
  owner=$(ps -o user= -p "$pid" 2>/dev/null | tr -d ' ' || true)
  elapsed=$(ps -o etime= -p "$pid" 2>/dev/null | tr -d ' ' || true)
  echo "  pid $pid  $mem  ${pname}" >&2
  [ -n "$owner" ] && echo "      owner $owner, running for ${elapsed:-unknown}" >&2
done
echo "" >&2
echo "  Not starting. The model only needs about 1.3 GB and would fit, which is the" >&2
echo "  problem: it would contend with a job that may have been running for days." >&2
echo "" >&2
echo "  Options:" >&2
echo "    - wait for the job to finish, then rerun" >&2
echo "    - pin a different card: set BOX_GPU_UUID in box.env to an idle one" >&2
echo "    - if one of the pids above is yours and you know it is finished:" >&2
echo "        sh scripts/gpu-guard.sh --allow-pid <pid>" >&2
echo "" >&2
exit 1
