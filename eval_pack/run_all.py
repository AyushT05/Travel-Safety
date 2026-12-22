"""Unified evaluation runner & research-paper report generator for Margarakshak.

Runs all locally automatable benchmarks and, whenever external inputs are provided
(--hmmlearn-dir, --silence-csv, --locations-csv, --fall-trials-dir, --live-placerisk),
also executes the real eval_pack scripts and compiles a unified report:
  - eval_pack/results/latest_results.json
  - eval_pack/results/PAPER_METRICS_REPORT.md
  - eval_pack/results/summary_metrics.csv
"""
import argparse
import csv
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone

EVAL_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(EVAL_DIR)
DEFAULT_OUT_DIR = os.path.join(EVAL_DIR, "results")


def load_dotenv(path):
    env = {}
    if not os.path.exists(path):
        return env
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            env[k.strip()] = v.strip()
    return env


def run_cmd(cmd, cwd=REPO_ROOT):
    proc = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    return proc.returncode, proc.stdout, proc.stderr


def parse_hsmm_output(text):
    rows = {}
    num_pm = r"([0-9.nan]+\s*±\s*[0-9.nan]+)"
    pat = re.compile(rf"^(NAIVE|HSMM)\s+{num_pm}\s+{num_pm}\s+{num_pm}\s+{num_pm}\s+{num_pm}", re.IGNORECASE)
    for line in text.splitlines():
        m = pat.match(line.strip())
        if m:
            rows[m.group(1).upper()] = {
                "precision": m.group(2),
                "recall": m.group(3),
                "f1": m.group(4),
                "false_alarms": m.group(5),
                "median_delay_min": m.group(6),
            }
    return {"raw_output": text.strip(), "detectors": rows}


def read_csv_rows(path):
    if not path or not os.path.exists(path):
        return None
    with open(path, encoding="utf-8") as f:
        return list(csv.DictReader(f))


def parse_silence_output(text):
    out = {"raw_output": text.strip(), "classes": {}}
    m = re.search(r"silences:\s*(\d+)\s*\|\s*resolved with a label:\s*(\d+)\s*\|\s*unresolved:\s*(\d+)", text)
    if m:
        out.update({"silences": int(m.group(1)), "resolved": int(m.group(2)), "unresolved": int(m.group(3))})
    m = re.search(r"overall accuracy\s*=\s*(\d+)/(\d+)\s*=\s*([0-9.]+)", text)
    if m:
        out["accuracy"] = float(m.group(3))
        out["correct"] = int(m.group(1))
    m = re.search(r"macro-F1\s*=\s*([0-9.]+)", text)
    if m:
        out["macro_f1"] = float(m.group(1))
    for line in text.splitlines():
        cm = re.match(r"^(battery_death|coverage_hole|app_killed|deliberate_stop)\s+([0-9.nan]+)\s+([0-9.nan]+)\s+([0-9.nan]+)\s+(\d+)$", line.strip())
        if cm:
            out["classes"][cm.group(1)] = {
                "precision": cm.group(2),
                "recall": cm.group(3),
                "f1": cm.group(4),
                "support": int(cm.group(5)),
            }
    return out


def parse_coverage_output(text):
    out = {"raw_output": text.strip()}
    m = re.search(r"trips=(\d+)\s+fixes=(\d+)\s+min_users=(\d+)", text)
    if m:
        out.update({"trips": int(m.group(1)), "fixes": int(m.group(2)), "min_users": int(m.group(3))})
    for key, label in [
        ("known_cell_share", "known-cell share"),
        ("accuracy_known", "accuracy (known)"),
        ("weak_precision", "weak precision"),
        ("weak_recall", "weak recall"),
        ("weak_f1", "weak F1"),
    ]:
        km = re.search(re.escape(label) + r"\s*:\s*(.+)$", text, re.MULTILINE)
        if km:
            out[key] = km.group(1).strip()
    return out


def parse_fall_real_output(text):
    out = {"raw_output": text.strip()}
    m = re.search(r"falls:\s*(\d+)\s+ADL:\s*(\d+)", text)
    if m:
        out.update({"falls": int(m.group(1)), "adl": int(m.group(2))})
    m = re.search(
        r"sensitivity\s+([0-9.]+)\s+\((\d+)/(\d+)\)\s+specificity\s+([0-9.]+)\s+\((\d+)/(\d+)\)\s+"
        r"precision\s+([0-9.]+)\s+F1\s+([0-9.]+)",
        text,
    )
    if m:
        out.update({
            "sensitivity": float(m.group(1)),
            "specificity": float(m.group(4)),
            "precision": float(m.group(7)),
            "f1": float(m.group(8)),
        })
    m = re.search(r"median impact-to-candidate latency\s+([0-9.NaN]+)\s*s\s+false alarms per ADL trial\s+([0-9.]+)", text)
    if m:
        out.update({"median_latency_s": m.group(1), "false_alarm_rate": float(m.group(2))})
    return out


def pct(v):
    return "N/A" if v is None else f"{100.0 * v:.1f}%"


def fmt_ms(v):
    return "N/A" if v is None else f"{v:.1f} ms"


def build_markdown(results):
    ts = results["generated_at"]
    lines = [
        "# Margarakshak Quantitative Evaluation Report",
        "",
        f"Generated: `{ts}`",
        "",
        "> **Methodological Distinction**: Results below explicitly separate **Live / Field Data** (from deployed endpoints, Supabase SQL exports, or physical sensor trials) from **In-Repo Automated Simulation & Fault-Injection Benchmarks** (executing real production code in `LocationShare/lib/*` and `safety_engine.py` under controlled local SQLite, mock PostgREST, emulated SMS, and kinematic waveforms).",
        "",
        "## Summary Table (All 7 Paper Subsystems)",
        "",
        "| Subsystem | Source / Mode | Key Quantitative Metrics | Status |",
        "|---|---|---|---|",
    ]

    # 1. HSMM
    hsmm = results.get("hsmm_duration_detector")
    if hsmm and hsmm.get("status") == "ok":
        h = hsmm["detectors"].get("HSMM", {})
        lines.append(
            f"| 1. HSMM Duration Detector | Synthetic (`01_hsmm_multiseed.py`) | "
            f"P={h.get('precision')}, R={h.get('recall')}, F1={h.get('f1')}, "
            f"FA={h.get('false_alarms')}, Delay={h.get('median_delay_min')} min | Complete |"
        )
    else:
        lines.append("| 1. HSMM Duration Detector | Pending (`travel-safety-hmmlearn-main`) | Requires `evaluate.py` & `simulator.py` | Pending external repo |")

    # 2. Silence Forensics
    sil = results.get("silence_forensics")
    if sil and sil.get("status") == "ok":
        lines.append(
            f"| 2. Silence Forensics | Real CSV (`02_silence_confusion.py`) | "
            f"Accuracy={pct(sil.get('accuracy'))}, Macro-F1={sil.get('macro_f1', 0):.3f} (n={sil.get('resolved')}) | Complete |"
        )
    else:
        lines.append("| 2. Silence Forensics | Pending (Supabase Query A) | Requires `silence_events.csv` | Pending DB export |")

    # 3. Dead-Zone Radio Twin
    rt = results.get("dead_zone_radio_twin")
    if rt and rt.get("status") == "ok":
        lines.append(
            f"| 3. Dead-Zone Radio Twin | Real CSV (`03_coverage_holdout.py`) | "
            f"Known={rt.get('known_cell_share')}, Acc={rt.get('accuracy_known')}, "
            f"Weak P/R/F1={rt.get('weak_precision')} / {rt.get('weak_recall')} / {rt.get('weak_f1')} | Complete |"
        )
    else:
        lines.append("| 3. Dead-Zone Radio Twin | Pending (`travel-safety-hmmlearn-main` + Query B) | Requires `agent/coverage.py` & `locations.csv` | Pending repo + DB export |")

    # 4. Fall Detection
    fall_real = results.get("fall_detection_real")
    fall_sim = results.get("fall_detection_benchmark")
    if fall_real and fall_real.get("status") == "ok":
        lines.append(
            f"| 4a. Fall Detection (Real CSVs) | Field (`04_fall_eval.mjs`) | "
            f"Sens={pct(fall_real.get('sensitivity'))}, Spec={pct(fall_real.get('specificity'))}, "
            f"F1={pct(fall_real.get('f1'))}, MedDelay={fall_real.get('median_latency_s')} s | Complete |"
        )
    else:
        lines.append("| 4a. Fall Detection (Real CSVs) | Pending (`04_fall_eval.mjs`) | Requires recorded `trials/falls/*.csv` & `adl/*.csv` | Pending field traces |")
    if fall_sim and fall_sim.get("status") == "ok":
        lines.append(
            f"| 4b. Fall Detection (Kinematic Bench) | In-repo synthetic 50 Hz (`bench_fall.mjs`) | "
            f"Sens={pct(fall_sim['sensitivity'])} ({fall_sim['tp']}/{fall_sim['falls_total']}), "
            f"Spec={pct(fall_sim['specificity'])} ({fall_sim['tn']}/{fall_sim['adl_total']}), "
            f"F1={pct(fall_sim['f1'])}, p50={fall_sim['latency_s']['p50']:.2f}s | Complete (Synthetic) |"
        )

    # 5. SOS & SMS
    sos = results.get("sos_sms_benchmark")
    if sos and sos.get("status") == "ok":
        c_lat = sos["local_creation_persist_latency_ms"]
        o_api = sos["online_api_delivery"]
        sf = sos["sms_fallback"]
        lines.append(
            f"| 5. SOS & SMS Delivery | In-repo SQLite + Local HTTP + Emulated SMS (`bench_sos_sms.mjs`) | "
            f"LocalPersist p50={fmt_ms(c_lat['p50'])}, API={pct(o_api['overall_success_rate'])} "
            f"(p50={fmt_ms(o_api['overall_p50_ms'])}, p95={fmt_ms(o_api['overall_p95_ms'])}), "
            f"SMS={pct(sf['reachable_success_rate'])} (p50={fmt_ms(sf['emulated_dispatch_latency_ms']['p50'])}) | Complete (Emulated; live DB via Queries C/D/H) |"
        )

    # 6. Offline Recovery
    off = results.get("offline_recovery_benchmark")
    if off and off.get("status") == "ok":
        t = off["totals"]
        lines.append(
            f"| 6. Offline Recovery | In-repo SQLite + Local PostgREST (`bench_offline_recovery.mjs`) | "
            f"Generated={t['fixes_generated_unique']}, Recovered={t['recovered_fixes']}, "
            f"Missing={t['missing_fixes']}, Dups={t['duplicate_fixes_on_server']}, "
            f"Rate={pct(t['recovery_success_rate'])} | Complete (Emulated; live DB via Queries F/G) |"
        )

    # 7. Place-Risk
    pr_live = results.get("place_risk_live")
    if pr_live and pr_live.get("status") == "ok":
        src_str = ", ".join(f"{k}: {100*v['ok_rate']:.0f}%" for k, v in sorted(pr_live["sources"].items()))
        lines.append(
            f"| 7a. Place-Risk (Live Edge Fn) | Live Probe (`06_placerisk_probe.py`, n={pr_live['calls']}) | "
            f"HTTP={pct(pr_live['http_ok_rate'])}, SilentFail={pr_live['silent_failures']}, "
            f"p50={pr_live['latency_s']['p50']:.2f}s, p95={pr_live['latency_s']['p95']:.2f}s ({src_str}) | Complete (Live) |"
        )
    pr_se = results.get("safety_engine_fault_injection")
    if pr_se and pr_se.get("status") == "ok":
        lines.append(
            f"| 7b. Safety Engine (Fault Injection) | In-repo `safety_engine.py` (`bench_safety_engine.py`, n={pr_se['total_calls']}) | "
            f"RespOK={pct(pr_se['response_success_rate'])}, UnavailAcc={pct(pr_se['unavailable_handling_accuracy'])}, "
            f"SilentFail={pr_se['silent_failures']}, FalseIso={pr_se['false_isolation_errors']}, "
            f"p50={pr_se['latency_ms']['p50']:.2f}ms | Complete (Fault-Injection) |"
        )

    lines.append("")

    # Detailed Sections
    if pr_live and pr_live.get("status") == "ok":
        lines += [
            "## Live Place-Risk Edge Function Probe (`06_placerisk_probe.py`)",
            "",
            f"- **Calls**: {pr_live['calls']} | **HTTP Success**: {pr_live['http_ok']}/{pr_live['calls']} ({pct(pr_live['http_ok_rate'])}) | **Silent Failures**: {pr_live['silent_failures']}",
            f"- **End-to-End Latency**: p50 = `{pr_live['latency_s']['p50']:.2f} s`, p95 = `{pr_live['latency_s']['p95']:.2f} s`, max = `{pr_live['latency_s']['max']:.2f} s`",
            "",
            "| Source | OK Responses | Failed (Reported as Unavailable) | Availability Rate |",
            "|---|---:|---:|---:|",
        ]
        for s, v in sorted(pr_live["sources"].items()):
            lines.append(f"| `{s}` | {v['ok']}/{v['total']} | {v['failed']} | {pct(v['ok_rate'])} |")
        lines.append("")

    if pr_se and pr_se.get("status") == "ok":
        lines += [
            "## Safety Engine Unavailable-Source Reliability (`safety_engine.py`)",
            "",
            f"- **Trials**: {pr_se['total_calls']} (4 environmental profiles × 9 fault modes × 5 runs)",
            f"- **Structured Response Success Rate**: {pr_se['successful_responses']}/{pr_se['total_calls']} ({pct(pr_se['response_success_rate'])})",
            f"- **Unavailable-Source Marking Accuracy**: {pr_se['correctly_marked_unavailable']}/{pr_se['expected_unavailable_checks']} ({pct(pr_se['unavailable_handling_accuracy'])})",
            f"- **Silent Failures**: {pr_se['silent_failures']} | **False Isolation on Map Outage**: {pr_se['false_isolation_errors']}/{pr_se['map_outage_trials']} | **Risk Inflation on Unavailable Sources**: {pr_se['unavailable_risk_inflation_errors']}",
            f"- **Local Engine Latency**: p50 = `{pr_se['latency_ms']['p50']:.3f} ms`, p95 = `{pr_se['latency_ms']['p95']:.3f} ms`",
            "",
            "| Fault Mode | Resp OK | Unavail Accuracy | Mean Confidence | Quality Counts |",
            "|---|---:|---:|---:|---|",
        ]
        for row in pr_se["by_fault_mode"]:
            lines.append(
                f"| `{row['mode']}` | {pct(row['response_ok_rate'])} | {pct(row['unavail_handling_accuracy'])} | "
                f"{row['mean_confidence']:.2f} | `{json.dumps(row['qualities'])}` |"
            )
        lines.append("")

    if fall_sim and fall_sim.get("status") == "ok":
        lines += [
            "## Fall Detection Kinematic Benchmark (`LocationShare/lib/fallDetector.js` - Synthetic 50 Hz)",
            "",
            f"- **Dataset**: {fall_sim['falls_total']} synthetic fall traces (4 archetypes) + {fall_sim['adl_total']} synthetic ADL traces (8 archetypes)",
            f"- **Confusion Counts**: TP={fall_sim['tp']}, FN={fall_sim['fn']}, TN={fall_sim['tn']}, FP={fall_sim['fp']}",
            f"- **Metrics**: Sensitivity = **{pct(fall_sim['sensitivity'])}**, Specificity = **{pct(fall_sim['specificity'])}**, Precision = **{pct(fall_sim['precision'])}**, F1 = **{pct(fall_sim['f1'])}**, False Alarm Rate = **{pct(fall_sim['false_alarm_rate'])}**",
            f"- **Impact-to-Candidate Latency**: p50 = `{fall_sim['latency_s']['p50']:.2f} s`, p95 = `{fall_sim['latency_s']['p95']:.2f} s`, min = `{fall_sim['latency_s']['min']:.2f} s`, max = `{fall_sim['latency_s']['max']:.2f} s`",
            "",
            "| Archetype | Type | Trials | Triggered | Rate | p50 Latency |",
            "|---|---|---:|---:|---:|---:|",
        ]
        for a in fall_sim["by_archetype"]:
            lat_str = f"{a['p50_latency_s']:.2f} s" if a["p50_latency_s"] is not None else "—"
            lines.append(f"| `{a['kind']}` | {'Fall' if a['is_fall'] else 'ADL'} | {a['n']} | {a['detected']} | {pct(a['rate'])} | {lat_str} |")
        lines.append("")

    if off and off.get("status") == "ok":
        t = off["totals"]
        lines += [
            "## Offline Recovery Benchmark (`localDb.js` + `locationRecorder.js` + `sync.js`)",
            "",
            f"- **Unique Fixes Generated**: {t['fixes_generated_unique']} | **Recovered on Server**: {t['recovered_fixes']} | **Missing**: {t['missing_fixes']} | **Duplicates on Server**: {t['duplicate_fixes_on_server']}",
            f"- **Recovery Success Rate**: **{pct(t['recovery_success_rate'])}** | **Out-of-Order Errors**: {t['out_of_order_errors']} | **Dual-Watcher Duplicates Suppressed**: {t['dual_watcher_duplicates_suppressed']} | **Gate-Stopped Fixes Pruned**: {t['gate_rejected_dropped']}",
            f"- **Backlog Flush Latency**: p50 = `{t['backlog_flush_latency_ms']['p50']:.1f} ms`, p95 = `{t['backlog_flush_latency_ms']['p95']:.1f} ms`, max = `{t['backlog_flush_latency_ms']['max']:.1f} ms`",
            "",
            "| Scenario | Generated / Expected | Recovered | Missing | Recovery Rate |",
            "|---|---:|---:|---:|---:|",
        ]
        for s in off["scenarios"]:
            lines.append(f"| `{s['name']}` | {s['expected_on_server']} | {s['recovered']} | {s['missing']} | {pct(s['recovery_rate'])} |")
        lines.append("")

    if sos and sos.get("status") == "ok":
        c_lat = sos["local_creation_persist_latency_ms"]
        o_api = sos["online_api_delivery"]
        sf = sos["sms_fallback"]
        res = sos["resilience"]
        lines += [
            "## SOS & SMS Delivery Benchmark (`sosService.js` + `sync.js` + `smsFallback.js`)",
            "",
            f"- **Local SOS Creation / SQLite Persist Latency (n={c_lat['n']})**: p50 = `{c_lat['p50']:.1f} ms`, p95 = `{c_lat['p95']:.1f} ms`, max = `{c_lat['max']:.1f} ms`",
            f"- **Online SOS API Delivery (Local Mock PostgREST)**: Overall = **{pct(o_api['overall_success_rate'])}** (Wi-Fi: {pct(o_api['wifi_success_rate'])}, p50={o_api['wifi_p50_ms']:.1f} ms; Mobile 4G w/ retries & cold starts: {pct(o_api['mobile_success_rate'])}, p50={o_api['mobile_p50_ms']:.1f} ms, p95={o_api['mobile_p95_ms']:.1f} ms)",
            f"- **Offline Cellular SMS Fallback (Emulated Transport)**: Reachable SMS dispatch success = **{pct(sf['reachable_success_rate'])}** ({sf['reachable_trials']} trials), p50 = `{sf['emulated_dispatch_latency_ms']['p50']:.1f} ms`, p95 = `{sf['emulated_dispatch_latency_ms']['p95']:.1f} ms`",
            f"- **Protocol & Resilience**: `SOS1|` 8-field gateway schema valid = `{sf['sos1_gateway_schema_valid']}`, SMS Google Maps link valid = `{sf['sms_text_maps_link_valid']}`, Outage-deferred SMS recovered on reconnect = `{sf['outage_deferred_recovered_on_reconnect']}`, Dual-channel dedup = `{res['dual_channel_dedup_integrity']}`, Crash-before-upload recovery = `{res['crash_before_upload_recovery']}`, End-to-end zero-loss rate = **{pct(res['end_to_end_zero_loss_rate'])}**",
            "",
        ]

    if (sql := results.get("supabase_sql_exports")) and sql.get("status") == "ok":
        lines += ["## Supabase Production SQL Query Exports (`05_queries.sql`)", ""]
        for tbl_name, tbl_rows in sql["tables"].items():
            lines.append(f"### `{tbl_name}` ({len(tbl_rows)} rows)")
            if tbl_rows:
                cols = list(tbl_rows[0].keys())
                lines.append("| " + " | ".join(cols) + " |")
                lines.append("|" + "|".join("---" for _ in cols) + "|")
                for r in tbl_rows:
                    lines.append("| " + " | ".join(str(r.get(c, "")) for c in cols) + " |")
            lines.append("")

    # Commands for pending external parts
    lines += [
        "## How to Populate Remaining External / Field Metrics Automatically",
        "",
        "Run the unified runner once you point it at `travel-safety-hmmlearn-main` and/or exported Supabase CSVs & phone traces:",
        "```bash",
        "python eval_pack/run_all.py \\",
        "  --hmmlearn-dir <path-to>/travel-safety-hmmlearn-main \\",
        "  --silence-csv <path-to>/silence_events.csv \\",
        "  --locations-csv <path-to>/locations.csv \\",
        "  --fall-trials-dir <path-to>/trials \\",
        "  --reuse-placerisk eval_pack/results/placerisk_live.json",
        "```",
    ]
    return "\n".join(lines) + "\n"


def write_summary_csv(results, out_csv):
    rows = []
    if (h := results.get("hsmm_duration_detector")) and h.get("status") == "ok":
        for name, d in h["detectors"].items():
            rows.append(["hsmm_duration_detector", f"{name}_precision", d["precision"], "synthetic_multiseed"])
            rows.append(["hsmm_duration_detector", f"{name}_recall", d["recall"], "synthetic_multiseed"])
            rows.append(["hsmm_duration_detector", f"{name}_f1", d["f1"], "synthetic_multiseed"])
            rows.append(["hsmm_duration_detector", f"{name}_false_alarms", d["false_alarms"], "synthetic_multiseed"])
            rows.append(["hsmm_duration_detector", f"{name}_median_delay_min", d["median_delay_min"], "synthetic_multiseed"])
    if (s := results.get("silence_forensics")) and s.get("status") == "ok":
        rows.append(["silence_forensics", "accuracy", f"{s.get('accuracy'):.4f}", "real_csv"])
        rows.append(["silence_forensics", "macro_f1", f"{s.get('macro_f1'):.4f}", "real_csv"])
    if (r := results.get("dead_zone_radio_twin")) and r.get("status") == "ok":
        for k in ("known_cell_share", "accuracy_known", "weak_precision", "weak_recall", "weak_f1"):
            rows.append(["dead_zone_radio_twin", k, r.get(k, ""), "real_csv_holdout"])
    if (fr := results.get("fall_detection_real")) and fr.get("status") == "ok":
        for k in ("sensitivity", "specificity", "precision", "f1", "median_latency_s", "false_alarm_rate"):
            rows.append(["fall_detection_real", k, fr.get(k, ""), "real_csv"])
    if (fs_ := results.get("fall_detection_benchmark")) and fs_.get("status") == "ok":
        for k in ("sensitivity", "specificity", "precision", "f1", "false_alarm_rate"):
            rows.append(["fall_detection_benchmark", k, f"{fs_[k]:.4f}", "synthetic_kinematic"])
        rows.append(["fall_detection_benchmark", "latency_p50_s", f"{fs_['latency_s']['p50']:.4f}", "synthetic_kinematic"])
        rows.append(["fall_detection_benchmark", "latency_p95_s", f"{fs_['latency_s']['p95']:.4f}", "synthetic_kinematic"])
    if (off := results.get("offline_recovery_benchmark")) and off.get("status") == "ok":
        t = off["totals"]
        for k in ("fixes_generated_unique", "recovered_fixes", "missing_fixes", "duplicate_fixes_on_server", "out_of_order_errors"):
            rows.append(["offline_recovery_benchmark", k, t[k], "local_sqlite_mock_postgrest"])
        rows.append(["offline_recovery_benchmark", "recovery_success_rate", f"{t['recovery_success_rate']:.4f}", "local_sqlite_mock_postgrest"])
        rows.append(["offline_recovery_benchmark", "flush_p50_ms", f"{t['backlog_flush_latency_ms']['p50']:.2f}", "local_sqlite_mock_postgrest"])
    if (sos := results.get("sos_sms_benchmark")) and sos.get("status") == "ok":
        rows.append(["sos_sms_benchmark", "local_persist_p50_ms", f"{sos['local_creation_persist_latency_ms']['p50']:.2f}", "local_sqlite_emulated"])
        rows.append(["sos_sms_benchmark", "online_api_success_rate", f"{sos['online_api_delivery']['overall_success_rate']:.4f}", "local_sqlite_mock_postgrest"])
        rows.append(["sos_sms_benchmark", "online_api_p50_ms", f"{sos['online_api_delivery']['overall_p50_ms']:.2f}", "local_sqlite_mock_postgrest"])
        rows.append(["sos_sms_benchmark", "sms_reachable_success_rate", f"{sos['sms_fallback']['reachable_success_rate']:.4f}", "emulated_sms"])
        rows.append(["sos_sms_benchmark", "sms_dispatch_p50_ms", f"{sos['sms_fallback']['emulated_dispatch_latency_ms']['p50']:.2f}", "emulated_sms"])
    if (prl := results.get("place_risk_live")) and prl.get("status") == "ok":
        rows.append(["place_risk_live", "http_ok_rate", f"{prl['http_ok_rate']:.4f}", "live_edge_function"])
        rows.append(["place_risk_live", "silent_failures", prl["silent_failures"], "live_edge_function"])
        rows.append(["place_risk_live", "latency_p50_s", f"{prl['latency_s']['p50']:.3f}", "live_edge_function"])
        rows.append(["place_risk_live", "latency_p95_s", f"{prl['latency_s']['p95']:.3f}", "live_edge_function"])
        for src, sv in sorted(prl["sources"].items()):
            rows.append(["place_risk_live", f"source_{src}_ok_rate", f"{sv['ok_rate']:.4f}", "live_edge_function"])
    if (pse := results.get("safety_engine_fault_injection")) and pse.get("status") == "ok":
        for k in ("response_success_rate", "unavailable_handling_accuracy", "false_isolation_rate"):
            rows.append(["safety_engine_fault_injection", k, f"{pse[k]:.4f}", "local_fault_injection"])
        rows.append(["safety_engine_fault_injection", "silent_failures", pse["silent_failures"], "local_fault_injection"])

    with open(out_csv, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["subsystem", "metric", "value", "evaluation_mode"])
        w.writerows(rows)


def main():
    p = argparse.ArgumentParser(description="Run Margarakshak quantitative evaluations and build a unified report.")
    p.add_argument("--hmmlearn-dir", default=os.environ.get("HMMLEARN_DIR"), help="Path to travel-safety-hmmlearn-main repo")
    p.add_argument("--silence-csv", help="Path to exported silence_events.csv (Query A)")
    p.add_argument("--locations-csv", help="Path to exported locations.csv (Query B)")
    p.add_argument("--min-users", type=int, default=5, help="min_users for 03_coverage_holdout.py (default 5)")
    p.add_argument("--fall-trials-dir", help="Path to recorded accelerometer CSV trials/ (falls/ and adl/)")
    p.add_argument("--sql-dir", help="Optional dir with Supabase 05_queries.sql CSV exports (query_c.csv, query_d.csv, query_f.csv, query_g.csv, query_h_lat.csv, query_h_log.csv)")
    p.add_argument("--live-placerisk", action="store_true", help="Run live 06_placerisk_probe.py against Supabase")
    p.add_argument("--placerisk-n", type=int, default=50, help="Number of calls for 06_placerisk_probe.py")
    p.add_argument("--reuse-placerisk", help="Path to existing placerisk JSON output to include in report")
    p.add_argument("--supabase-url", help="Override Supabase URL for live probe")
    p.add_argument("--supabase-anon-key", help="Override Supabase anon key for live probe")
    p.add_argument("--skip-local", action="store_true", help="Skip in-repo automated benchmarks")
    p.add_argument("--out-dir", default=DEFAULT_OUT_DIR, help="Output directory for JSON, Markdown, and CSV")
    args = p.parse_args()

    os.makedirs(args.out_dir, exist_ok=True)
    results = {"generated_at": datetime.now(timezone.utc).isoformat()}

    # 1. Local in-repo automated benchmarks
    if not args.skip_local:
        for key, cmd, tmp_name in [
            ("fall_detection_benchmark", ["node", os.path.join(EVAL_DIR, "bench_fall.mjs")], "fall_bench.json"),
            ("offline_recovery_benchmark", ["node", os.path.join(EVAL_DIR, "bench_offline_recovery.mjs")], "offline_bench.json"),
            ("sos_sms_benchmark", ["node", os.path.join(EVAL_DIR, "bench_sos_sms.mjs")], "sos_sms_bench.json"),
            ("safety_engine_fault_injection", [sys.executable, os.path.join(EVAL_DIR, "bench_safety_engine.py")], "safety_engine_bench.json"),
        ]:
            out_json = os.path.join(args.out_dir, tmp_name)
            rc, stdout, stderr = run_cmd(cmd + ["--json-out", out_json])
            if stdout.strip():
                print(stdout.strip())
            if rc == 0 and os.path.exists(out_json):
                with open(out_json, encoding="utf-8") as f:
                    data = json.load(f)
                data["status"] = "ok"
                results[key] = data
            else:
                results[key] = {"status": "error", "returncode": rc, "stderr": stderr.strip()}

    # 2. Live or reused Place-Risk probe
    reuse_path = args.reuse_placerisk or (
        os.path.join(args.out_dir, "placerisk_live.json")
        if not args.live_placerisk and os.path.exists(os.path.join(args.out_dir, "placerisk_live.json"))
        else None
    )
    if args.live_placerisk:
        env = load_dotenv(os.path.join(REPO_ROOT, "LocationShare", ".env"))
        sb_url = (args.supabase_url or env.get("EXPO_PUBLIC_SUPABASE_URL") or "").rstrip("/")
        sb_key = args.supabase_anon_key or env.get("EXPO_PUBLIC_SUPABASE_ANON_KEY") or ""
        pr_json = os.path.join(args.out_dir, "placerisk_live.json")
        if sb_url and sb_key:
            rc, stdout, stderr = run_cmd([
                sys.executable, os.path.join(EVAL_DIR, "06_placerisk_probe.py"),
                f"{sb_url}/functions/v1/place-risk", sb_key, str(args.placerisk_n), "--json-out", pr_json,
            ])
            if stdout.strip():
                print(stdout.strip())
            if rc == 0 and os.path.exists(pr_json):
                with open(pr_json, encoding="utf-8") as f:
                    d = json.load(f)
                d["status"] = "ok"
                results["place_risk_live"] = d
            else:
                results["place_risk_live"] = {"status": "error", "returncode": rc, "stderr": stderr.strip()}
        else:
            results["place_risk_live"] = {"status": "skipped", "reason": "Missing Supabase URL or anon key"}
    elif reuse_path and os.path.exists(reuse_path):
        with open(reuse_path, encoding="utf-8") as f:
            d = json.load(f)
        d["status"] = "ok"
        results["place_risk_live"] = d

    # 3. External repo / DB export scripts (when paths provided)
    if args.hmmlearn_dir and os.path.isdir(args.hmmlearn_dir):
        rc, stdout, stderr = run_cmd([sys.executable, os.path.join(EVAL_DIR, "01_hsmm_multiseed.py")], cwd=args.hmmlearn_dir)
        if stdout.strip():
            print(stdout.strip())
        results["hsmm_duration_detector"] = (
            {"status": "ok", **parse_hsmm_output(stdout)} if rc == 0 else {"status": "error", "stderr": stderr.strip()}
        )
        if args.locations_csv and os.path.exists(args.locations_csv):
            rc, stdout, stderr = run_cmd(
                [sys.executable, os.path.join(EVAL_DIR, "03_coverage_holdout.py"), os.path.abspath(args.locations_csv), str(args.min_users)],
                cwd=args.hmmlearn_dir,
            )
            if stdout.strip():
                print(stdout.strip())
            results["dead_zone_radio_twin"] = (
                {"status": "ok", **parse_coverage_output(stdout)} if rc == 0 else {"status": "error", "stderr": stderr.strip()}
            )
        else:
            results["dead_zone_radio_twin"] = {"status": "pending", "reason": "Missing --locations-csv"}
    else:
        results["hsmm_duration_detector"] = {"status": "pending", "reason": "Missing --hmmlearn-dir"}
        results["dead_zone_radio_twin"] = {"status": "pending", "reason": "Missing --hmmlearn-dir and --locations-csv"}

    if args.silence_csv and os.path.exists(args.silence_csv):
        rc, stdout, stderr = run_cmd([sys.executable, os.path.join(EVAL_DIR, "02_silence_confusion.py"), os.path.abspath(args.silence_csv)])
        if stdout.strip():
            print(stdout.strip())
        results["silence_forensics"] = (
            {"status": "ok", **parse_silence_output(stdout)} if rc == 0 else {"status": "error", "stderr": stderr.strip()}
        )
    else:
        results["silence_forensics"] = {"status": "pending", "reason": "Missing --silence-csv"}

    if args.fall_trials_dir and os.path.isdir(args.fall_trials_dir):
        rc, stdout, stderr = run_cmd([
            "node", os.path.join(EVAL_DIR, "04_fall_eval.mjs"),
            os.path.join(REPO_ROOT, "LocationShare", "lib", "fallDetector.js"),
            os.path.abspath(args.fall_trials_dir),
        ])
        if stdout.strip():
            print(stdout.strip())
        results["fall_detection_real"] = (
            {"status": "ok", **parse_fall_real_output(stdout)} if rc == 0 else {"status": "error", "stderr": stderr.strip()}
        )
    else:
        results["fall_detection_real"] = {"status": "pending", "reason": "Missing --fall-trials-dir"}

    if args.sql_dir and os.path.isdir(args.sql_dir):
        sql_data = {}
        for name in ("query_c", "query_d", "query_e", "query_f", "query_g", "query_h_lat", "query_h_log", "query_i_levels", "query_i_dismiss"):
            rows = read_csv_rows(os.path.join(args.sql_dir, f"{name}.csv"))
            if rows is not None:
                sql_data[name] = rows
        if sql_data:
            results["supabase_sql_exports"] = {"status": "ok", "tables": sql_data}

    # 4. Write JSON, Markdown, and CSV outputs
    out_json = os.path.join(args.out_dir, "latest_results.json")
    out_md = os.path.join(args.out_dir, "PAPER_METRICS_REPORT.md")
    out_csv = os.path.join(args.out_dir, "summary_metrics.csv")
    with open(out_json, "w", encoding="utf-8") as f:
        json.dump(results, f, indent=2)
    with open(out_md, "w", encoding="utf-8") as f:
        f.write(build_markdown(results))
    write_summary_csv(results, out_csv)

    print(f"\nReport written to:\n  {out_md}\n  {out_json}\n  {out_csv}")


if __name__ == "__main__":
    main()
