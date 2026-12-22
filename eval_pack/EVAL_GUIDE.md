# Margarakshak – how to collect the real result numbers

Each item gives: what to do → which script → what to send back. Numbers go straight into Table III of the paper.

## 1. Silence Forensics accuracy (macro-F1, accuracy, confusion matrix)
Data: `silence_events` already stores the system's prediction (`mode_probs`) and the true outcome (`label`, learnt on reconnect).
Generate labelled silences with scripted trials on 2-3 phones (aim for >= 10 per class, 40+ total), recording a few minutes of tracking first:
- coverage_hole: switch on airplane mode for 5-10 min while walking/riding, then switch off
- battery_death: use a phone at 4-6 %, not charging, let it die; charge and reopen the app
- app_killed: swipe the app away / force-stop it (also try a Xiaomi/Samsung phone)
- deliberate_stop: press *Stop tracking*
Run: export (05_queries.sql A) -> `python 02_silence_confusion.py silence_events.csv`
Send: the full printed output.

## 2. Dead-Zone Radio Twin (known-cell share, accuracy, weak-zone precision/recall/F1)
Needs real trips from >= 5 different phones/users (map cells need k distinct users; if you have fewer, run with `min_users` 2 or 3 and state it).
Export (05_queries.sql B) -> from `travel-safety-hmmlearn-main/`: `python 03_coverage_holdout.py locations.csv 5`
Send: printed output + number of trips, users and total fixes. Optional: route test – drive one route 3 times, build the map from runs 1-2, report whether the "weak signal ahead" warning appeared before the real drop on run 3 and the warning distance in metres.

## 3. Fall detection (sensitivity, specificity, latency)
Record accelerometer CSV (columns `t_ms,x,y,z` in g, ~50 Hz) with a free logger (e.g. *Phyphox* or *Sensor Logger*; convert m/s^2 to g by dividing by 9.81) with the phone in a trouser pocket and in the hand.
- `falls/`: >= 20 deliberate falls onto a crash mat (forward, backward, sideways, from sitting; pocket and hand)
- `adl/`: >= 50 non-falls (walking, running, stairs, sitting down hard, phone dropped and picked up, phone put on a table, bus/bike ride with speed column)
Run: `node 04_fall_eval.mjs LocationShare/lib/fallDetector.js trials/` — Send: printed output.
(Do these with safe mats; no real fall from height.)

## 4. Latency and delivery (SOS, incident, SMS)
Press panic 30 times (15 on mobile data, 15 on Wi-Fi) over several days, and 15 SOS with data OFF (SMS path).
Run queries C, D, H in `05_queries.sql`. Send: the result tables (n, p50, p95).
Note: C includes Render cold-start when the service slept - report p50 and p95 and say which.

## 5. Offline recovery
Record a 10-minute walk, airplane mode ON for minutes 3-8, then OFF. Repeat 5 times.
Run query F (expected = 600 s / your interval) and G. Send: stored vs expected fixes, uploaded_late, duplicates (should be 0), out-of-order rows (should be none).

## 6. Fail-honest place-risk
`python 06_placerisk_probe.py <place-risk URL> <anon key> 50` run 3-4 times on different days. Send: printed output.

## 7. HSMM duration detector (done)
`01_hsmm_multiseed.py` – already run: 10 held-out seeds, mean +/- std (synthetic).

## 8. Optional but strong: false alarms in the field
Wear/carry the app for 5-7 normal days (3+ people). Query I gives incidents by level and dismissal reasons -> incidents per trip-day and the share dismissed as false positives; compare with the 35-minute timer by counting stops longer than 35 min in the same fixes.
