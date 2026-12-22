"""Run from the root of travel-safety-hmmlearn-main:  python 01_hsmm_multiseed.py
Repeats evaluate.py over several held-out seeds and reports mean +/- std (precision, recall, F1, false alarms, median delay)."""
import sys, os, statistics as st
sys.path.insert(0, os.getcwd())
import numpy as np
from evaluate import train, evaluate_detectors
from simulator import generate_dataset

TRAIN_SEED = 100
TEST_SEEDS = list(range(200, 210))          # 10 held-out batches of 250 trips
model, fitted = train(TRAIN_SEED)
rows = {"NAIVE": [], "HSMM": []}
for s in TEST_SEEDS:
    res = evaluate_detectors(generate_dataset(n_trips=250, seed=s), model, fitted)
    for k, r in res.items():
        tp, fp, fn = r["tp"], r["fp"], r["fn"]
        p = tp / (tp + fp) if tp + fp else float("nan"); rc = tp / (tp + fn) if tp + fn else float("nan")
        f1 = 2 * p * rc / (p + rc) if p + rc else float("nan")
        d = float(np.median(r["detect_delays"])) if r["detect_delays"] else float("nan")
        rows[k].append((p, rc, f1, fp, d))
def ms(v): return f"{np.nanmean(v):.3f} ± {np.nanstd(v, ddof=1):.3f}"
print(f"{len(TEST_SEEDS)} held-out batches x 250 trips (train seed {TRAIN_SEED})")
print(f"{'detector':8} {'precision':>16} {'recall':>16} {'F1':>16} {'false alarms':>16} {'median delay (min)':>20}")
for k, v in rows.items():
    a = np.array(v)
    print(f"{k:8} {ms(a[:,0]):>16} {ms(a[:,1]):>16} {ms(a[:,2]):>16} {np.mean(a[:,3]):>9.1f} ± {np.std(a[:,3],ddof=1):4.1f} {np.nanmean(a[:,4]):>13.1f} ± {np.nanstd(a[:,4],ddof=1):.1f}")
