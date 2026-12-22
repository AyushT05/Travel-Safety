"""Silence Forensics accuracy from REAL data - no extra instrumentation needed.
The server already stores what it predicted (silence_events.mode_probs) and what really happened (silence_events.label,
learnt when the phone reconnects).  Export the table from Supabase (Table editor -> Export CSV, or the SQL in 05_queries.sql)
and run:   python 02_silence_confusion.py silence_events.csv
"""
import sys, json, csv, collections
MODES = ["battery", "coverage_hole", "app_killed", "abrupt_cut", "fall_like", "deliberate"]
TO_LABEL = {"battery": "battery_death", "coverage_hole": "coverage_hole", "app_killed": "app_killed", "deliberate": "deliberate_stop"}
LABELS = ["battery_death", "coverage_hole", "app_killed", "deliberate_stop"]
rows = list(csv.DictReader(open(sys.argv[1], encoding="utf-8")))
conf = collections.Counter(); n_res = n_unres = n_noprob = 0; unexplained = 0
for r in rows:
    lab = (r.get("label") or "").strip()
    mp = r.get("mode_probs")
    if not mp: n_noprob += 1; continue
    probs = json.loads(mp) if isinstance(mp, str) else mp
    top = max(MODES, key=lambda m: probs.get(m, 0))
    if lab in ("", "unresolved"): n_unres += 1; continue
    n_res += 1
    if top in TO_LABEL: conf[(lab, TO_LABEL[top])] += 1
    else: conf[(lab, "other(" + top + ")")] += 1; unexplained += 1
preds = sorted({p for (_, p) in conf}, key=lambda x: (x.startswith("other"), x))
print(f"silences: {len(rows)} | resolved with a label: {n_res} | unresolved: {n_unres} | no prediction stored: {n_noprob}\n")
print(f"{'true \\ predicted':18}" + "".join(f"{p:>20}" for p in preds) + f"{'n':>6}")
for l in LABELS:
    tot = sum(conf[(l, p)] for p in preds); print(f"{l:18}" + "".join(f"{conf[(l,p)]:>20}" for p in preds) + f"{tot:>6}")
correct = sum(conf[(l, l)] for l in LABELS)
print(f"\noverall accuracy = {correct}/{n_res} = {correct/max(1,n_res):.3f}   (predictions of abrupt_cut/fall_like count as wrong: {unexplained})")
f1s = []
print(f"\n{'class':16}{'precision':>10}{'recall':>8}{'F1':>7}{'support':>9}")
for l in LABELS:
    tp = conf[(l, l)]; fp = sum(conf[(t, l)] for t in LABELS if t != l); fn = sum(conf[(l, p)] for p in preds if p != l)
    p = tp / (tp + fp) if tp + fp else float("nan"); rc = tp / (tp + fn) if tp + fn else float("nan")
    f = 2 * p * rc / (p + rc) if p == p and rc == rc and p + rc else float("nan"); f1s.append(f)
    print(f"{l:16}{p:>10.3f}{rc:>8.3f}{f:>7.3f}{tp+fn:>9}")
print(f"macro-F1 = {sum(x for x in f1s if x==x)/max(1,len([x for x in f1s if x==x])):.3f}")
