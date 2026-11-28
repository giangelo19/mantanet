#!/usr/bin/env python3
"""latency-bench.py: measure end-to-end latency of the deployed MantaNet service.

Produces the numbers for thesis Table 4.7. Run ON THE BOX, never through the SSH
tunnel: a tunnelled measurement reports the operator's broadband, not the system.

    python3 scripts/latency-bench.py              # 80 timed, 10 warm-up
    python3 scripts/latency-bench.py -n 200

TWO MEASUREMENT POINTS, because they answer different questions:

    web  127.0.0.1:3200/api/predict   what a user waits for: Node receives the upload,
                                      forwards it, and relays the response. This is the
                                      figure the table wants.
    api  127.0.0.1:8001/predict       the inference service alone. Subtracting it from
                                      the web figure gives the console's overhead, which
                                      is worth knowing but is not the headline.

WHY WARM-UP REQUESTS ARE DISCARDED. The first inference after a load pays for CUDA
context creation and cuDNN algorithm selection, and runs several times slower than the
steady state. Including it would inflate the mean and wreck the standard deviation while
describing something a user meets at most once per deployment. Discarding a fixed warm-up
count is the standard protocol and is stated here so the thesis can state it too.

Standard library only: the box has no requests, and adding a dependency to measure
latency would change the thing being measured.
"""
import argparse
import base64
import json
import os
import statistics
import subprocess
import sys
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def post(url, payload, timeout=120):
    body = json.dumps(payload).encode()
    req = urllib.request.Request(
        url, data=body, headers={"Content-Type": "application/json"}, method="POST"
    )
    t0 = time.perf_counter()
    with urllib.request.urlopen(req, timeout=timeout) as r:
        raw = r.read()
    elapsed = (time.perf_counter() - t0) * 1000.0
    return elapsed, json.loads(raw)


def percentile(sorted_ms, p):
    """Nearest-rank percentile: the smallest value at or above p% of the sample.

    Chosen over interpolation because it always returns an observed measurement, which
    is easier to defend in a methods section than a number that never occurred.
    """
    k = max(1, int(-(-p * len(sorted_ms) // 100)))
    return sorted_ms[k - 1]


def gpu_memory_mib():
    """Resident GPU memory of our process, from the driver rather than from torch."""
    try:
        out = subprocess.run(
            ["nvidia-smi", "--query-compute-apps=pid,used_memory",
             "--format=csv,noheader,nounits"],
            capture_output=True, text=True, timeout=10,
        ).stdout.strip()
    except Exception:
        return None
    best = 0
    for line in out.splitlines():
        parts = [p.strip() for p in line.split(",")]
        if len(parts) == 2 and parts[1].isdigit():
            best = max(best, int(parts[1]))
    return best or None


def bench(label, url, payload, n, warmup):
    try:
        post(url, payload, timeout=20)
    except urllib.error.URLError as e:
        print("  %s: NOT REACHABLE at %s (%s)" % (label, url, e))
        return None
    except Exception as e:
        print("  %s: first request failed: %s" % (label, e))
        return None

    for _ in range(warmup - 1):
        post(url, payload)

    mem_during = None
    samples = []
    for i in range(n):
        ms, _ = post(url, payload)
        samples.append(ms)
        if i == n // 2:
            mem_during = gpu_memory_mib()
        sys.stdout.write("\r  %s: %d/%d" % (label, i + 1, n))
        sys.stdout.flush()
    sys.stdout.write("\r" + " " * 40 + "\r")
    return {"label": label, "url": url, "ms": sorted(samples), "mem": mem_during}


def report(r):
    ms = r["ms"]
    mean = statistics.fmean(ms)
    sd = statistics.stdev(ms) if len(ms) > 1 else 0.0
    print("  %-4s n=%d  mean %.1f  sd %.1f  median %.1f  p95 %.1f  min %.1f  max %.1f  "
          "%.2f img/s" % (r["label"], len(ms), mean, sd, statistics.median(ms),
                          percentile(ms, 95), ms[0], ms[-1], 1000.0 / mean))
    return {"mean": mean, "sd": sd, "median": statistics.median(ms),
            "p95": percentile(ms, 95), "min": ms[0], "max": ms[-1],
            "thr": 1000.0 / mean, "n": len(ms), "mem": r["mem"]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("-n", type=int, default=80, help="timed requests (default 80)")
    ap.add_argument("--warmup", type=int, default=10, help="discarded requests (default 10)")
    ap.add_argument("--frame", default="JODD-07", help="which stored frame to send")
    ap.add_argument("--web-port", type=int, default=int(os.environ.get("PORT", 3200)))
    ap.add_argument("--api-port", type=int,
                    default=int(os.environ.get("MANTANET_API_PORT", 8001)))
    a = ap.parse_args()

    jpg = os.path.join(HERE, "dist", "frames", a.frame + ".jpg")
    if not os.path.exists(jpg):
        sys.exit("No such frame image: %s" % jpg)
    raw = open(jpg, "rb").read()
    b64 = base64.b64encode(raw).decode()

    print("\n  frame     %s  (%d bytes)" % (a.frame, len(raw)))
    print("  protocol  %d timed requests, %d discarded warm-up, one in flight at a time"
          % (a.n, a.warmup))
    print("")

    results = []
    web = bench("web", "http://127.0.0.1:%d/api/predict" % a.web_port,
                {"upload": True, "image": b64, "threshold": 0}, a.n, a.warmup)
    if web:
        results.append(("web", report(web)))
    api = bench("api", "http://127.0.0.1:%d/predict" % a.api_port,
                {"image": b64, "threshold": 0}, a.n, a.warmup)
    if api:
        results.append(("api", report(api)))

    if not results:
        sys.exit("\nNothing was reachable. Is serve.sh running?")

    head = dict(results)["web"] if "web" in dict(results) else results[0][1]
    mem = head["mem"] or (dict(results).get("api", {}) or {}).get("mem")

    print("\n  ---- Table 4.7 ----\n")
    print("  Mean latency                      %.1f ms" % head["mean"])
    print("  Standard deviation                %.1f ms" % head["sd"])
    print("  Median latency                    %.1f ms" % head["median"])
    print("  95th percentile                   %.1f ms" % head["p95"])
    print("  Minimum / maximum                 %.1f / %.1f ms" % (head["min"], head["max"]))
    print("  Throughput, one request at a time %.2f images/s" % head["thr"])
    if mem:
        print("  GPU memory resident               %.2f GB  (%d MiB)" % (mem / 1024.0, mem))
    if len(results) == 2:
        d = dict(results)
        print("\n  console overhead (web - api)      %.1f ms"
              % (d["web"]["mean"] - d["api"]["mean"]))
    print("")


if __name__ == "__main__":
    main()
