// Straight-line gap between a traveller and the planned route (issue 5: the dotted red "how far off route" line).
const DEG_TO_M = 111319.5;

// Nearest point on a [[lat, lon], ...] polyline to `pos` ([lat, lon]).
// Returns { point: [lat, lon], distanceM } or null. Local planar projection per segment, like the server's
// geofence/deviation.py, so the number on the map matches the number in the alert.
export function nearestOnPolyline(pos, polyline) {
  if (!Array.isArray(pos) || !Array.isArray(polyline) || polyline.length < 2) return null;
  let best = null;
  for (let i = 0; i < polyline.length - 1; i++) {
    const [aLat, aLon] = polyline[i];
    const [bLat, bLon] = polyline[i + 1];
    const cos = Math.cos((((aLat + bLat) / 2) * Math.PI) / 180) || 1e-6;
    const bx = (bLon - aLon) * cos * DEG_TO_M, by = (bLat - aLat) * DEG_TO_M;
    const px = (pos[1] - aLon) * cos * DEG_TO_M, py = (pos[0] - aLat) * DEG_TO_M;
    const len2 = bx * bx + by * by;
    const t = len2 <= 1e-6 ? 0 : Math.max(0, Math.min(1, (px * bx + py * by) / len2));
    const cx = t * bx, cy = t * by;
    const d = Math.hypot(px - cx, py - cy);
    if (!best || d < best.distanceM) {
      best = { distanceM: d, point: [aLat + cy / DEG_TO_M, aLon + cx / DEG_TO_M / cos] };
    }
  }
  return best;
}

export function formatDistance(m) {
  if (m == null) return "";
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`;
}

// Old deviation alerts were stored with a "(Progress: 0%)" suffix. It was the position of the nearest route point
// along the route (0% = the traveller never reached the route), which tells an operator nothing, so it is hidden.
export function cleanAlertMessage(message) {
  return typeof message === "string" ? message.replace(/\s*\(\s*Progress:\s*\d+(\.\d+)?\s*%\s*\)\.?/gi, ".").replace(/\.\.+/g, ".").trim() : message;
}
