"""Fail-honest place-risk: availability and latency of each hazard source over repeated real calls.
    python 06_placerisk_probe.py https://<project>.supabase.co/functions/v1/place-risk <anon_key> [N=50] [--json-out out.json]
Run it a few times a day for 2-3 days.  Reports per-source ok-rate (how often a source failed and was reported as 'could not check'),
and end-to-end latency p50/p95.  Every failure must be visible as ok:false - verify 'silent failures' = 0."""
import sys, os, json, time, urllib.request, collections

args = [a for a in sys.argv[1:] if a != "--json-out"]
json_out = None
if "--json-out" in sys.argv:
    idx = sys.argv.index("--json-out")
    if idx + 1 < len(sys.argv):
        json_out = sys.argv[idx + 1]
        args = [a for i, a in enumerate(sys.argv[1:], start=1) if i not in (idx, idx + 1)]

url, key = args[0], args[1]
N = int(args[2]) if len(args) > 2 else 50
PLACES = [("Munnar",10.0889,77.0595),("Udupi",13.3409,74.7421),("Jaipur",26.9124,75.7873),("Shillong",25.5788,91.8933),("Leh",34.1526,77.5771),("Puri",19.8135,85.8312)]
ok = collections.Counter(); tot = collections.Counter(); lat = []; http_fail = 0; silent_fail = 0; warning_calls = 0; warnings_total = 0; errors = []
for i in range(N):
    n, la, lo = PLACES[i % len(PLACES)]
    req = urllib.request.Request(url, json.dumps({"name": n, "lat": la, "lon": lo}).encode(), {"Content-Type": "application/json", "Authorization": f"Bearer {key}", "apikey": key})
    t = time.time()
    try:
        d = json.load(urllib.request.urlopen(req, timeout=90))
    except Exception as e:
        http_fail += 1; errors.append({"call": i, "place": n, "error": str(e)}); print("HTTP failure:", e); continue
    lat.append(time.time() - t)
    sources = d.get("checked") if isinstance(d.get("checked"), list) else d.get("status")
    if not isinstance(sources, list) or not sources:
        silent_fail += 1
    else:
        for s in sources:
            if not isinstance(s, dict) or "source" not in s or not isinstance(s.get("ok"), bool):
                silent_fail += 1
                continue
            tot[s["source"]] += 1
            ok[s["source"]] += int(bool(s["ok"]))
    w = d.get("warnings")
    if isinstance(w, list) and w:
        warning_calls += 1
        warnings_total += len(w)
    time.sleep(1)

s_lat = sorted(lat)
p50 = s_lat[len(s_lat)//2] if s_lat else float("nan")
p95 = s_lat[int(0.95 * (len(s_lat) - 1))] if s_lat else float("nan")
pmax = s_lat[-1] if s_lat else float("nan")
http_ok = N - http_fail
print(f"calls={N} http_ok={http_ok}/{N} ({100*http_ok/max(1,N):.1f}%) http_failures={http_fail} silent_failures={silent_fail}  latency p50={p50:.2f}s p95={p95:.2f}s max={pmax:.2f}s")
for s in sorted(tot):
    print(f"{s:10} ok {ok[s]}/{tot[s]} = {ok[s]/tot[s]:.3f} ({100*ok[s]/tot[s]:.1f}%)   reported-as-failed {tot[s]-ok[s]}")

if json_out:
    summary = {
        "calls": N,
        "http_ok": http_ok,
        "http_ok_rate": http_ok / max(1, N),
        "http_failures": http_fail,
        "silent_failures": silent_fail,
        "warning_calls": warning_calls,
        "warnings_total": warnings_total,
        "latency_s": {"p50": p50, "p95": p95, "max": pmax, "samples": lat},
        "sources": {s: {"ok": ok[s], "total": tot[s], "ok_rate": ok[s]/tot[s], "failed": tot[s]-ok[s]} for s in sorted(tot)},
        "errors": errors,
    }
    os.makedirs(os.path.dirname(os.path.abspath(json_out)), exist_ok=True)
    with open(json_out, "w", encoding="utf-8") as f:
        json.dump(summary, f, indent=2)
