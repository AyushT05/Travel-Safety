// What a tourist can still do with NO internet. The pack is refreshed whenever there is data and read from the phone when
// there is none. Everything here (distance, direction, emergency numbers, texting contacts, calling) works on cell signal
// alone, or with no signal at all for the read-out parts.
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { fetchNearbyServices } from './nearbyServices';

const KEY = 'offline_pack_v1';
const MAX_AGE_MS = 12 * 3600 * 1000;
const MOVE_KM = 5;

// India. Dialling works without mobile data; 112 works even without a SIM or balance on most networks.
export const EMERGENCY_NUMBERS = [
  { number: '112', label: 'Emergency (all services)' },
  { number: '100', label: 'Police' },
  { number: '108', label: 'Ambulance' },
  { number: '101', label: 'Fire' },
  { number: '1091', label: 'Women helpline' },
  { number: '1363', label: 'Tourist helpline' },
];

export function haversineKm(aLat, aLon, bLat, bLon) {
  const R = 6371, rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(bLat - aLat), dLon = rad(bLon - aLon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export function compass(aLat, aLon, bLat, bLon) {
  const rad = (d) => (d * Math.PI) / 180;
  const y = Math.sin(rad(bLon - aLon)) * Math.cos(rad(bLat));
  const x = Math.cos(rad(aLat)) * Math.sin(rad(bLat)) - Math.sin(rad(aLat)) * Math.cos(rad(bLat)) * Math.cos(rad(bLon - aLon));
  const deg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return DIRS[Math.round(deg / 45) % 8];
}

export async function loadPack() {
  try { const r = await AsyncStorage.getItem(KEY); return r ? JSON.parse(r) : null; } catch { return null; }
}

// Refresh from the server only when useful (none yet, older than 12 h, or moved 5+ km). Silent when offline.
export async function refreshPackIfNeeded(lat, lon, force = false) {
  if (lat == null || lon == null) return null;
  const cur = await loadPack();
  const stale = force || !cur || Date.now() - cur.savedAt > MAX_AGE_MS || haversineKm(cur.lat, cur.lon, lat, lon) > MOVE_KM;
  if (!stale) return cur;
  const net = await NetInfo.fetch().catch(() => null);
  if (!net || net.isConnected === false || net.isInternetReachable === false) return cur;
  try {
    const services = await fetchNearbyServices(lat, lon);
    const pack = { lat, lon, savedAt: Date.now(), services };
    await AsyncStorage.setItem(KEY, JSON.stringify(pack));
    return pack;
  } catch { return cur; }
}

// Nearest place per category from the cached pack, measured from where the traveller is NOW (pure maths, offline).
export function nearestFromPack(pack, lat, lon) {
  if (!pack?.services || lat == null || lon == null) return [];
  const out = [];
  for (const cat of pack.services) {
    const places = (cat.places || []).filter((p) => p.lat != null && p.lon != null);
    if (!places.length) continue;
    const best = places
      .map((p) => ({ ...p, km: haversineKm(lat, lon, p.lat, p.lon), dir: compass(lat, lon, p.lat, p.lon) }))
      .sort((a, b) => a.km - b.km)[0];
    out.push({ category: cat.category, label: cat.label, place: best });
  }
  return out;
}
