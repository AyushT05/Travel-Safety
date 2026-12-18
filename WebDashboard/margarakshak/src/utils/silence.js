// Pure helpers for the Silence Forensics / Radio Twin dashboard layer.
export const COARSE_DEG = 0.02;                 // corridor areas are 4x the 1/200 degree coverage cell (see agent/coverage.py)
const DAY_MS = 24 * 3600 * 1000;
const OUTAGE_MS = 3 * 3600 * 1000;

// "1365:4432" -> [[south, west], [north, east]]
export function areaBounds(area) {
  const [a, b] = String(area).split(":").map(Number);
  return [[a * COARSE_DEG, b * COARSE_DEG], [(a + 1) * COARSE_DEG, (b + 1) * COARSE_DEG]];
}

export const CAUSE = {
  battery: "Phone battery ran out",
  coverage_hole: "Dead or weak-signal zone",
  app_killed: "App stopped by the phone",
  abrupt_cut: "Abrupt stop, healthy phone",
  fall_like: "Sudden stop / possible fall",
  deliberate: "Tracking stopped on purpose",
};
// Cause hints that should alarm a responder (the rest are usually benign).
export const URGENT = new Set(["abrupt_cut", "fall_like"]);

export function rankCauses(probs = {}) {
  return Object.entries(probs).filter(([, p]) => p > 0).sort((a, b) => b[1] - a[1]).map(([mode, p]) => ({ mode, p, label: CAUSE[mode] || mode }));
}

// The silence a controller should see for each traveller: still open (no end, no label), started within 24 h.
export function pickActiveSilence(rows, now = Date.now()) {
  const out = {};
  for (const r of rows || []) {
    if (r.ended_at || r.label || !r.travel_card_id) continue;
    if (now - new Date(r.started_at).getTime() > DAY_MS) continue;
    const cur = out[r.travel_card_id];
    if (!cur || new Date(r.started_at) > new Date(cur.started_at)) out[r.travel_card_id] = r;
  }
  return out;
}

// One advisory per area: the newest, still unrecovered, seen within 3 h.
export function pickActiveOutages(rows, now = Date.now()) {
  const byArea = {};
  for (const r of rows || []) {
    if (r.recovered_at) continue;
    if (now - new Date(r.last_dark).getTime() > OUTAGE_MS) continue;
    const cur = byArea[r.area];
    if (!cur || new Date(r.last_dark) > new Date(cur.last_dark)) byArea[r.area] = r;
  }
  return Object.values(byArea);
}

export const mapsLink = (lat, lon) => `https://maps.google.com/?q=${Number(lat).toFixed(6)},${Number(lon).toFixed(6)}`;

export function regionSummary(region) {
  if (!region?.properties) return null;
  const p = region.properties;
  return { km50: p.area_km2_50, km90: p.area_km2_90, truncated: !!p.truncated_at_max_radius, label: p.label, dem: p.dem, mode: p.mode,
    elapsedMin: Math.round((p.elapsed_s || 0) / 60), points: region.look_first || [] };
}
