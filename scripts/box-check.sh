#!/bin/sh
# box-check.sh: READ-ONLY survey of the GPU box (cslab01) before the SeaBed-style
# serving setup is built. It changes nothing: no installs, no container starts, no
# files written except /tmp/box-check.$$ on the host and one probe file in the container's
# /tmp, both removed when the script ends.
#
# Run ON THE BOX HOST (not inside a container), as yourself:
#     scp scripts/box-check.sh <user>@<box>:~/
#     ssh <user>@<box> 'sh ~/box-check.sh' > box-check.out 2>&1
# then paste box-check.out back.
#
# Optional: CONTAINER=<name> sh box-check.sh   to pick the PyTorch container to inspect.
# By default it picks the container whose IP is 172.17.0.2 (where the service ran).

TMP=/tmp/box-check.$$
mkdir -p "$TMP"; trap 'rm -rf "$TMP"' EXIT INT TERM

section() { printf '\n===== %s =====\n' "$1"; }
have() { command -v "$1" >/dev/null 2>&1; }
run() { printf '$ %s\n' "$*"; timeout 20 sh -c "$*" 2>&1 | head -n 60; }
# Redact credentials in proxy URLs (user:pass@host -> ***@host).
redact() { sed -E 's#(//)[^/@]*@#\1***@#g'; }

section "who / where"
run 'whoami; id; hostname; uname -srm'
run 'cat /etc/os-release | head -n 3'
run 'who | wc -l'
run 'df -h "$HOME" /var/lib/docker 2>/dev/null'

section "proxy settings (credentials redacted)"
env | grep -iE '^(https?|no|all)_proxy=' | redact || echo "(no proxy env vars)"
for f in /etc/pip.conf "$HOME/.pip/pip.conf" "$HOME/.config/pip/pip.conf" "$HOME/.npmrc" /etc/apt/apt.conf.d/*proxy*; do
  [ -f "$f" ] && { echo "--- $f"; redact < "$f" | head -n 20; }
done

section "outbound network from the HOST (HTTP status, 000 = unreachable)"
if have curl; then
  for u in https://pypi.org/simple/fastapi/ https://files.pythonhosted.org/ \
           https://registry.npmjs.org/react https://nodejs.org/dist/index.json \
           https://registry-1.docker.io/v2/ https://github.com https://download.pytorch.org/whl/; do
    printf '%-45s %s\n' "$u" "$(curl -s -o /dev/null -m 8 -w '%{http_code}' "$u")"
  done
else echo "curl not installed"; fi

section "docker access"
if have docker; then
  run 'docker version --format "client {{.Client.Version}} / server {{.Server.Version}}"'
  run 'docker info --format "runtimes: {{json .Runtimes}}  default: {{.DefaultRuntime}}  root: {{.DockerRootDir}}"'
  run 'docker ps --format "table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}"'
  run 'docker images --format "table {{.Repository}}:{{.Tag}}\t{{.ID}}\t{{.Size}}" | head -n 40'
  echo "--- sudo without password? (non-interactive, harmless)"
  sudo -n true 2>/dev/null && echo "yes" || echo "no"
else
  echo "docker CLI not found"
fi

section "GPU"
if have nvidia-smi; then
  run 'nvidia-smi --query-gpu=index,name,memory.used,memory.total,utilization.gpu --format=csv'
  run 'nvidia-smi --query-compute-apps=gpu_uuid,pid,process_name,used_memory --format=csv'
  run 'nvidia-smi --query-gpu=index,uuid --format=csv,noheader'
else echo "nvidia-smi not found on host"; fi

section "Node on the HOST"
for b in node npm pnpm npx; do printf '%-5s ' "$b"; if have "$b"; then "$b" --version 2>&1 | head -n1; else echo "not found"; fi; done

section "listening ports on the HOST"
if have ss; then run "ss -ltnp 2>/dev/null | grep -E ':(22|3000|3200|5173|8000|8001|8888) ' || echo none"
else run "netstat -ltnp 2>/dev/null | grep -E ':(22|3000|3200|5173|8000|8001|8888) ' || echo none"; fi

# ---- the PyTorch container -------------------------------------------------------
if have docker && docker ps >/dev/null 2>&1; then
  C="${CONTAINER:-}"
  if [ -z "$C" ]; then
    C=$(docker ps -q | while read id; do
          ip=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' "$id")
          case " $ip " in *" 172.17.0.2 "*) docker inspect -f '{{.Name}}' "$id" | sed 's#^/##';; esac
        done | head -n1)
  fi
  section "container: ${C:-<none found; rerun with CONTAINER=name>}"
  if [ -n "$C" ]; then
    run "docker inspect -f 'image: {{.Config.Image}}  network: {{.HostConfig.NetworkMode}}  autoremove(--rm): {{.HostConfig.AutoRemove}}  gpus: {{json .HostConfig.DeviceRequests}}' $C"
    run "docker inspect -f '{{range .Mounts}}{{.Source}} -> {{.Destination}} (rw={{.RW}}){{println}}{{end}}' $C"
    cat > "$TMP/probe.py" <<'PY'
import importlib.metadata as m, sys, os, hashlib, urllib.request
print("python", sys.version.split()[0], "@", sys.executable)
for k in ["torch", "torchvision", "numpy", "opencv-python", "opencv-python-headless", "pillow",
          "fastapi", "starlette", "uvicorn", "pydantic", "python-multipart", "pycocotools", "timm"]:
    try: print(f"  {k:24s} {m.version(k)}")
    except Exception: print(f"  {k:24s} -")
try:
    import torch
    print("cuda available:", torch.cuda.is_available(), "| torch cuda:", torch.version.cuda,
          "| devices:", torch.cuda.device_count(), "| CUDA_VISIBLE_DEVICES:", os.environ.get("CUDA_VISIBLE_DEVICES"))
except Exception as e: print("torch import failed:", type(e).__name__, e)
for u in ["https://pypi.org/simple/fastapi/", "https://registry.npmjs.org/react"]:
    try: print(f"  reach {u}: HTTP", urllib.request.urlopen(u, timeout=8).status)
    except Exception as e: print(f"  reach {u}: FAIL {type(e).__name__}")
root = "/workspace/gian"
nb = root + "/notebooks/mantanet/mantanet_v20_marinenet_cnnonly.ipynb"
ck = root + "/outputs/c2f_CNNONLY_lossw_fixed_73_convnexts_mosaicquad_ann1102_rfs_rarecp_simple_aug_s1/checkpoints/best.pth"
for p in [root, nb, ck, root + "/weights", "/workspace/inference", root + "/scripts/export_web_console.py"]:
    print(f"  {'OK ' if os.path.exists(p) else 'MISSING'} {p}")
if os.path.exists(nb):
    print("  live notebook md5:", hashlib.md5(open(nb, "rb").read()).hexdigest(),
          "(pinned export used 1aa6680a0e1b901cfc3e9f9b4260b0a2)")
PY
    docker cp "$TMP/probe.py" "$C:/tmp/box-check-probe.py" >/dev/null 2>&1 \
      && run "docker exec $C python3 /tmp/box-check-probe.py; docker exec $C rm -f /tmp/box-check-probe.py" \
      || echo "could not copy probe into $C"
    run "docker exec $C sh -c 'pip config list 2>/dev/null | sed -E \"s#(//)[^/@]*@#\\1***@#g\"; pip index versions fastapi 2>&1 | head -n2'"
    run "docker exec $C sh -c 'for b in node npm; do printf \"%s \" \$b; command -v \$b >/dev/null && \$b --version || echo not found; done'"
    run "docker exec $C sh -c 'ps -eo pid,etime,cmd | grep -E \"uvicorn|jupyter|python3? .*train|queue\" | grep -v grep'"
  fi
fi

section "done"
echo "Read-only check finished. Nothing was installed or changed."
