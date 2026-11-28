import base64, json, requests

ref = {f["id"]: f for f in json.load(open("reference/predictions.json"))}
worst = {"conf": 0.0, "box": 0.0, "share": 0.0}
ok = True
for fid, want in sorted(ref.items()):
    b64 = base64.b64encode(open(f"reference/{want['image']}", "rb").read()).decode()
    got = requests.post("http://localhost:8001/predict",
                        json={"image": b64, "threshold": 0.0}, timeout=120).json()
    assert got.get("ok"), (fid, got)
    gi, wi = got["instances"], want["instances"]
    W, H = want["width"], want["height"]
    print(f"{fid}  instances service {len(gi)} / reference {len(wi)}")
    # compare the confident part in full; the low tail can reorder on near-ties
    for g, w in zip([i for i in gi if i["conf"] >= 0.3], [i for i in wi if i["conf"] >= 0.3]):
        dc = abs(g["conf"] - w["conf"])
        db = max(abs(a - b) * s for a, b, s in zip(g["box"], w["box"], (W, H, W, H)))
        worst["conf"], worst["box"] = max(worst["conf"], dc), max(worst["box"], db)
        flag = "" if (g["cls"] == w["cls"] and dc < 0.01 and db < 2.0) else "   <-- MISMATCH"
        ok &= not flag
        print(f"   cls {g['cls']:>2} vs {w['cls']:>2}  conf {g['conf']:.4f} vs {w['conf']:.4f}  "
              f"box err {db:.2f}px{flag}")
    gs = {s["cls"]: s["share"] for s in got["semantic"]}
    ws = {s["cls"]: s["share"] for s in want["semantic"]}
    for c in sorted(set(gs) | set(ws)):
        d = abs(gs.get(c, 0) - ws.get(c, 0)); worst["share"] = max(worst["share"], d)
        flag = "" if d < 0.5 else "   <-- MISMATCH"
        ok &= not flag
        print(f"   semantic cls {c:>2}: share {gs.get(c, 0):.2f} vs {ws.get(c, 0):.2f}{flag}")
print("worst:", worst)
print("PASS" if ok else "FAIL")
