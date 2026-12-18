// "Weak signal ahead" logic, pure (no React Native imports) so it is unit-tested in Node and runs OFFLINE.
// Input is the per-trip outlook the server publishes (weak stretches along the planned route, in metres from the start)
// plus the planned route polyline [[lat, lon], ...] that is already on the phone.
// The expected-return formula mirrors agent/coverage.py:  t_min = t_enter + L/v_max ; t_max = t_enter + gamma*L/v_min + buffer.

export const MODE_SPEED = {
  walk: [0.6, 1.7], cycle: [2.0, 7.0], bike: [3.0, 16.0], car: [4.0, 22.0], bus: [3.0, 18.0], train: [8.0, 35.0], flight: [50.0, 250.0],
};
export const BUFFER_MIN = { walk: 25, cycle: 20, flight: 30 };   // others 15
export const HORIZON_M = 15000;
const R = 6371000;
const rad = (d) => (d * Math.PI) / 180;

export function haversineM(a, b) {
  const h = Math.sin(rad(b[0] - a[0]) / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(rad(b[1] - a[1]) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Distance along the route of the traveller's nearest point, and how far from the route they are.
export function progressAlongRoute(polyline, lat, lon) {
  if (!polyline || polyline.length < 2) return null;
  let cum = 0, best = { dist: Infinity, progress: 0 };
  const kx = Math.cos(rad(lat)) * 111320, ky = 110540;           // local metres per degree
  for (let i = 0; i + 1 < polyline.length; i++) {
    const a = polyline[i], b = polyline[i + 1];
    const segLen = haversineM(a, b);
    const ax = (a[1] - lon) * kx, ay = (a[0] - lat) * ky, bx = (b[1] - lon) * kx, by = (b[0] - lat) * ky;
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
    const dist = Math.hypot(ax + t * dx, ay + t * dy);
    if (dist < best.dist) best = { dist, progress: cum + t * segLen };
    cum += segLen;
  }
  return { progressM: best.progress, offRouteM: best.dist, totalM: cum };
}

export function expectedWindow(nowMs, lengthM, mode, { gamma = 1, vRecent = null, enterInMs = 0 } = {}) {
  let [vmin, vmax] = MODE_SPEED[mode] || MODE_SPEED.car;
  if (vRecent && vRecent > 0) { vmin = Math.max(vmin, Math.min(0.5 * vRecent, vmax * 0.9)); vmax = Math.min(vmax, Math.max(1.6 * vRecent, vmin * 1.1)); }
  const buf = (BUFFER_MIN[mode] ?? 15) * 60 * 1000;
  const tEnter = nowMs + enterInMs;
  return { tMin: tEnter + (lengthM / vmax) * 1000, tMax: tEnter + (Math.max(1, gamma) * lengthM / vmin) * 1000 + buf };
}

// -> null (nothing to say) | { inside, state, enterM, lengthM, remainingM, key, window:{tMin,tMax} }
export function aheadOf({ outlook, polyline, lat, lon, mode, nowMs = Date.now(), vRecent = null, horizonM = HORIZON_M }) {
  const segs = outlook?.segments;
  if (!segs?.length) return null;
  const pr = progressAlongRoute(polyline, lat, lon);
  if (!pr || pr.offRouteM > 1500) return null;                    // not on the planned route: we cannot say anything honest
  const p = pr.progressM;
  const inside = segs.find((s) => s.start_m <= p && p <= s.end_m);
  const typical = vRecent && vRecent > 0 ? vRecent : (() => { const [a, b] = MODE_SPEED[mode] || MODE_SPEED.car; return Math.sqrt(a * b); })();
  if (inside) {
    const rem = inside.end_m - p;
    return { inside: true, state: inside.state, remainingM: Math.round(rem), lengthM: inside.end_m - inside.start_m, key: `${inside.start_m}-${inside.end_m}`,
      window: expectedWindow(nowMs, rem, mode, { vRecent }) };
  }
  const next = segs.filter((s) => s.start_m > p).sort((a, b) => a.start_m - b.start_m)[0];
  if (!next || next.start_m - p > horizonM) return null;
  const enterM = next.start_m - p, len = next.end_m - next.start_m;
  return { inside: false, state: next.state, enterM: Math.round(enterM), lengthM: len, key: `${next.start_m}-${next.end_m}`,
    window: expectedWindow(nowMs, len, mode, { vRecent, enterInMs: (enterM / typical) * 1000 }) };
}

const hhmm = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
export function describeAhead(a) {
  if (!a) return null;
  const kind = a.state === 'dead' ? 'No mobile signal' : 'Weak mobile signal';
  const km = (m) => (m >= 1000 ? `${(m / 1000).toFixed(m >= 10000 ? 0 : 1)} km` : `${Math.round(m / 10) * 10} m`);
  const win = `expect to be back online between ${hhmm(a.window.tMin)} and ${hhmm(a.window.tMax)}`;
  return a.inside
    ? { title: `${kind} here`, body: `About ${km(a.remainingM)} left until signal usually returns; ${win}. Your contacts will not worry before then. SOS by SMS and fall detection still work.` }
    : { title: `${kind} ahead in ${km(a.enterM)}`, body: `For about ${km(a.lengthM)}; ${win}. Texts and calls may fail there. Send a check-in now if you want your contacts to know.` };
}
