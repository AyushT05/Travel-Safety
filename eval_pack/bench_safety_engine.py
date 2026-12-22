"""Automated fault-injection and unavailable-source reliability benchmark for safety_engine.py.
Tests how safety_engine handles source failures, Overpass 200-with-remark timeouts, and multi-source degradation
without false isolation claims or silent failures."""
import json
import os
import sys
import time

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, REPO_ROOT)
import safety_engine as se  # noqa: E402


def counts(*totals):
    return {"elements": [{"type": "count", "tags": {"total": str(t)}} for t in totals]}


def wx_payload(code=0, rain=0.0, gust=10.0, is_day=1, hour="2026-11-01T12:00"):
    return {
        "current": {
            "weather_code": code, "precipitation": rain, "wind_speed_10m": gust / 2,
            "wind_gusts_10m": gust, "temperature_2m": 27.0, "apparent_temperature": 28.0,
            "visibility": 15000, "is_day": is_day, "time": hour,
        },
        "hourly": {"weather_code": [code, 0, 0, 0], "wind_gusts_10m": [gust, 5, 5, 5]},
    }


def dense_overpass(q):
    if 'amenity"~"^(hospital|police|fire_station)' in q:
        return {"elements": [
            {"type": "node", "lat": 12.30, "lon": 76.64, "tags": {"amenity": "police"}},
            {"type": "node", "lat": 12.29, "lon": 76.65, "tags": {"amenity": "hospital"}},
        ]}
    if "primary|secondary" in q:
        return counts(60, 400, 40, 50, 3, 10)
    if "protected_area" in q:
        return counts(0, 0, 0, 0, 0)
    return {"elements": []}


def sparse_overpass(q):
    if 'amenity"~"^(hospital|police|fire_station)' in q:
        return {"elements": [{"type": "node", "lat": 12.50, "lon": 76.64, "tags": {"amenity": "hospital"}}]}
    if "primary|secondary" in q:
        return counts(1, 0, 0, 0, 0, 0)
    if "protected_area" in q:
        return counts(0, 1, 0, 1, 0)
    return {"elements": []}


def remark_timeout_overpass(_q):
    return {"elements": [], "remark": 'runtime error: Query timed out in "query" at line 3 after 26 seconds.'}


PROFILES = [
    {"name": "dense_clear_day", "overpass": dense_overpass, "wx": wx_payload(), "geo_places": 60, "geo_em": [{"geometry": {"coordinates": [76.64, 12.30]}, "properties": {"categories": ["service.police"]}}], "net": {"is_connected": True, "type": "wifi"}},
    {"name": "dense_thunderstorm", "overpass": dense_overpass, "wx": wx_payload(code=95, rain=18.0, gust=82.0), "geo_places": 60, "geo_em": [{"geometry": {"coordinates": [76.64, 12.30]}, "properties": {"categories": ["service.police"]}}], "net": {"is_connected": True, "type": "cellular", "cellular_generation": "4g"}},
    {"name": "remote_clear_day", "overpass": sparse_overpass, "wx": wx_payload(), "geo_places": 1, "geo_em": [], "net": {"is_connected": True, "type": "cellular", "cellular_generation": "3g"}},
    {"name": "remote_storm_night", "overpass": sparse_overpass, "wx": wx_payload(code=95, rain=16.0, gust=78.0, is_day=0, hour="2026-11-01T23:30"), "geo_places": 1, "geo_em": [], "net": {"is_connected": False, "type": "none"}},
]

FAULT_MODES = [
    {"name": "all_healthy", "fail": set()},
    {"name": "overpass_http_error", "fail": {"overpass_err"}},
    {"name": "overpass_200_remark_timeout", "fail": {"overpass_remark"}},
    {"name": "geoapify_down", "fail": {"geoapify"}},
    {"name": "all_map_sources_down", "fail": {"overpass_err", "geoapify"}},
    {"name": "weather_down", "fail": {"weather"}},
    {"name": "air_quality_down", "fail": {"aq"}},
    {"name": "supabase_down", "fail": {"supabase"}},
    {"name": "all_external_down", "fail": {"overpass_err", "geoapify", "weather", "aq", "supabase"}},
]

# Expected unavailable factor keys per injected fault set
def expected_unavailable(fail):
    exp = set()
    if "overpass_err" in fail or "overpass_remark" in fail:
        exp.add("terrain")
    if ("overpass_err" in fail or "overpass_remark" in fail) and "geoapify" in fail:
        exp.update({"emergency_access", "infrastructure"})
    if ("overpass_err" in fail or "overpass_remark" in fail) and "supabase" in fail:
        exp.add("hazards")
    if "weather" in fail:
        exp.add("weather")
    if "aq" in fail:
        exp.add("air_quality")
    if "supabase" in fail:
        exp.update({"community_reports", "incident_history"})
    return exp


def install_fakes(profile, fail):
    se._cache = se.TTLCache()
    se._last.clear()
    se.SUPABASE_URL = "https://mock.supabase.local"
    se.SUPABASE_SERVICE_KEY = "mock-key"
    se.GEOAPIFY_API_KEY = "mock-geo-key"
    se.OVERPASS_MIRRORS = ["https://mock-overpass.local/api/interpreter"]

    def fake_overpass(q, timeout=25):
        if "overpass_err" in fail:
            raise se.OverpassError("injected overpass error")
        return profile["overpass"](q)

    def fake_http(url, data=None, headers=None, timeout=10, method=None):
        if "mock-overpass.local" in url:
            if "overpass_remark" in fail:
                return remark_timeout_overpass("")
            if "overpass_err" in fail:
                raise OSError("overpass http error")
        if "open-meteo.com/v1/forecast" in url:
            if "weather" in fail:
                raise OSError("weather down")
            return profile["wx"]
        if "air-quality" in url:
            if "aq" in fail:
                raise OSError("aq down")
            return {"current": {"us_aqi": 55}}
        if "geoapify.com" in url:
            if "geoapify" in fail:
                raise OSError("geoapify down")
            if "service.police" in url:
                return {"features": profile["geo_em"]}
            return {"features": [{}] * profile["geo_places"]}
        if "mock.supabase.local" in url:
            if "supabase" in fail:
                raise OSError("supabase down")
            return []
        raise OSError("unexpected " + url)

    # For remark_timeout tests, keep the REAL se.overpass() so its remark check is exercised end-to-end.
    if "overpass_remark" in fail:
        se.overpass = _ORIG_OVERPASS
    else:
        se.overpass = fake_overpass
    se._http_json = fake_http


_ORIG_OVERPASS = se.overpass


def percentile(vals, q):
    if not vals:
        return None
    s = sorted(vals)
    return s[min(len(s) - 1, max(0, round(q * (len(s) - 1))))]


def run_benchmark(repeats=5):
    total_calls = 0
    successful_responses = 0
    total_expected_unavail = 0
    correctly_marked_unavail = 0
    silent_failures = 0
    map_outage_trials = 0
    false_isolation_errors = 0
    unavail_risk_inflation_errors = 0
    latencies_ms = []
    by_mode = {}

    for mode in FAULT_MODES:
        mstat = {
            "mode": mode["name"],
            "calls": 0,
            "ok": 0,
            "correct_unavail": 0,
            "expected_unavail": 0,
            "silent_failures": 0,
            "false_isolations": 0,
            "confidences": [],
            "qualities": {},
        }
        exp_unavail = expected_unavailable(mode["fail"])

        for _ in range(repeats):
            for prof in PROFILES:
                install_fakes(prof, mode["fail"])
                total_calls += 1
                mstat["calls"] += 1
                t0 = time.perf_counter()
                try:
                    a = se.compute_assessment(12.2958, 76.6394, "eval-user", "eval-card", [], prof["net"], 0)
                    dt_ms = (time.perf_counter() - t0) * 1000.0
                    latencies_ms.append(dt_ms)
                    successful_responses += 1
                    mstat["ok"] += 1
                except Exception:
                    continue

                by_key = {f["key"]: f for f in a["score_breakdown"]}
                for k in exp_unavail:
                    total_expected_unavail += 1
                    mstat["expected_unavail"] += 1
                    f = by_key.get(k)
                    if f and not f["available"] and f["score"] is None and f["contribution"] == 0.0:
                        correctly_marked_unavail += 1
                        mstat["correct_unavail"] += 1
                    else:
                        silent_failures += 1
                        mstat["silent_failures"] += 1
                        if f and f.get("contribution", 0.0) > 0:
                            unavail_risk_inflation_errors += 1

                # Verify Overpass remark/down never produces false isolation when map data is unavailable
                if "infrastructure" in exp_unavail:
                    map_outage_trials += 1
                    has_iso_factor = any(r.get("type") == "isolation" for r in a.get("risk_factors", []))
                    if a.get("isolation_score") is not None or has_iso_factor:
                        false_isolation_errors += 1
                        mstat["false_isolations"] += 1

                mstat["confidences"].append(a["confidence"])
                q = a["data_quality"]
                mstat["qualities"][q] = mstat["qualities"].get(q, 0) + 1

        by_mode[mode["name"]] = {
            "mode": mode["name"],
            "calls": mstat["calls"],
            "response_ok_rate": mstat["ok"] / mstat["calls"],
            "unavail_handling_accuracy": (
                mstat["correct_unavail"] / mstat["expected_unavail"] if mstat["expected_unavail"] else 1.0
            ),
            "silent_failures": mstat["silent_failures"],
            "false_isolations": mstat["false_isolations"],
            "mean_confidence": sum(mstat["confidences"]) / max(1, len(mstat["confidences"])),
            "qualities": mstat["qualities"],
        }

    return {
        "benchmark_type": "local_safety_engine_fault_injection",
        "total_calls": total_calls,
        "successful_responses": successful_responses,
        "response_success_rate": successful_responses / max(1, total_calls),
        "expected_unavailable_checks": total_expected_unavail,
        "correctly_marked_unavailable": correctly_marked_unavail,
        "unavailable_handling_accuracy": correctly_marked_unavail / max(1, total_expected_unavail),
        "silent_failures": silent_failures,
        "map_outage_trials": map_outage_trials,
        "false_isolation_errors": false_isolation_errors,
        "false_isolation_rate": false_isolation_errors / max(1, map_outage_trials),
        "unavailable_risk_inflation_errors": unavail_risk_inflation_errors,
        "latency_ms": {
            "p50": percentile(latencies_ms, 0.5),
            "p95": percentile(latencies_ms, 0.95),
            "max": max(latencies_ms) if latencies_ms else None,
        },
        "by_fault_mode": list(by_mode.values()),
    }


if __name__ == "__main__":
    json_out = None
    if "--json-out" in sys.argv:
        idx = sys.argv.index("--json-out")
        if idx + 1 < len(sys.argv):
            json_out = sys.argv[idx + 1]
    res = run_benchmark()
    print("=== Safety Engine / Place-Risk Fault-Injection Benchmark ===")
    print(
        f"Calls={res['total_calls']}  Successful={res['successful_responses']}/{res['total_calls']} "
        f"({100*res['response_success_rate']:.1f}%)  "
        f"Unavailable-handling={res['correctly_marked_unavailable']}/{res['expected_unavailable_checks']} "
        f"({100*res['unavailable_handling_accuracy']:.1f}%)"
    )
    print(
        f"Silent failures={res['silent_failures']}  False isolations on map outage="
        f"{res['false_isolation_errors']}/{res['map_outage_trials']} ({100*res['false_isolation_rate']:.1f}%)  "
        f"Latency p50={res['latency_ms']['p50']:.3f}ms p95={res['latency_ms']['p95']:.3f}ms"
    )
    for row in res["by_fault_mode"]:
        print(
            f"  {row['mode']:30} ok={100*row['response_ok_rate']:5.1f}%  "
            f"unavail_acc={100*row['unavail_handling_accuracy']:5.1f}%  "
            f"conf={row['mean_confidence']:.2f}  qual={row['qualities']}"
        )
    if json_out:
        os.makedirs(os.path.dirname(os.path.abspath(json_out)), exist_ok=True)
        with open(json_out, "w", encoding="utf-8") as f:
            json.dump(res, f, indent=2)
