"""Dead-Zone Radio Twin hold-out accuracy.  Run from the root of travel-safety-hmmlearn-main:
    python 03_coverage_holdout.py locations.csv [min_users]
locations.csv columns needed: user_id, travel_card_id, lat, lon, accuracy, recorded_at, received_at, network_type, cellular_generation
Split BY TRIP (80% of trips build the map, 20% are the test trips); each test fix's own observed class (classify_fix) is the truth.
Reports: share of test fixes whose cell is known, 3-class accuracy on known cells, and dead/gray ('weak') precision, recall, F1.
Repeats for 10 random trip splits and prints mean +/- std."""
import sys, os, csv, random
sys.path.insert(0, os.getcwd())
import numpy as np
from agent.coverage import CoverageMap, classify_fix, cell_id
from agent.util import parse_ts
rows = list(csv.DictReader(open(sys.argv[1], encoding="utf-8")))
min_users = int(sys.argv[2]) if len(sys.argv) > 2 else 5
trips = sorted({r["travel_card_id"] for r in rows if r.get("travel_card_id")})
now = max(parse_ts(r["recorded_at"]) for r in rows)
res = []
for seed in range(10):
    rnd = random.Random(seed); rnd.shuffle(trips); cut = int(0.8 * len(trips)); train_t = set(trips[:cut])
    train = [r for r in rows if r.get("travel_card_id") in train_t]; test = [r for r in rows if r.get("travel_card_id") not in train_t]
    cov = CoverageMap.from_rows(train, now, min_users=min_users)
    tot = known = correct = 0; tp = fp = fn = 0
    for r in test:
        truth = classify_fix(r)
        if truth is None: continue
        tot += 1; pred = cov.lookup(float(r["lat"]), float(r["lon"]))
        if pred == "unknown": continue
        known += 1; correct += (pred == truth)
        tw, pw = truth in ("dead", "gray"), pred in ("dead", "gray")
        tp += tw and pw; fp += (not tw) and pw; fn += tw and (not pw)
    p = tp / (tp + fp) if tp + fp else float("nan"); rc = tp / (tp + fn) if tp + fn else float("nan")
    f = 2 * p * rc / (p + rc) if p == p and rc == rc and p + rc else float("nan")
    res.append((known / max(1, tot), correct / max(1, known), p, rc, f, tot))
a = np.array(res); m = lambda i: f"{np.nanmean(a[:,i]):.3f} ± {np.nanstd(a[:,i],ddof=1):.3f}"
print(f"trips={len(trips)} fixes={len(rows)} min_users={min_users}; test fixes per split ~{int(a[:,5].mean())}")
print("known-cell share :", m(0)); print("accuracy (known) :", m(1)); print("weak precision   :", m(2)); print("weak recall      :", m(3)); print("weak F1          :", m(4))
