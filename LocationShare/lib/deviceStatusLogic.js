// Pure mapping from what the phone reports to the compact fields uploaded with every fix. No React Native imports,
// so it is unit-tested in Node.
//
// "signal_bars" is a 0-4 indicator of connection QUALITY derived from the network TYPE (Android does not let apps read
// real cellular signal strength): 5G/Wi-Fi strong = 4 ... 2G = 1, none = 0. Wi-Fi uses its reported strength when present.
// A connection that is up but has no internet (captive portal, dead tower) is capped at 1 bar.

export function deriveSignalBars({ type, generation, strength, connected, reachable }) {
  if (type === 'none' || connected === false) return 0;
  let bars;
  if (type === 'wifi') {
    bars = typeof strength === 'number' && strength >= 0 && strength <= 100 ? Math.max(1, Math.ceil(strength / 25)) : 3;
  } else if (type === 'cellular') {
    bars = { '5g': 4, '4g': 3, '3g': 2, '2g': 1 }[String(generation || '').toLowerCase()] ?? 2;
  } else {
    bars = 2;
  }
  if (reachable === false) bars = Math.min(bars, 1);
  return bars;
}

// batteryState follows expo-battery: 0 unknown, 1 unplugged, 2 charging, 3 full.
export function buildDeviceStatus({ batteryLevel, batteryState, lowPower, net }) {
  const out = {};
  if (typeof batteryLevel === 'number' && batteryLevel >= 0) {
    out.battery_level = Math.max(0, Math.min(100, Math.round(batteryLevel * 100)));
    out.battery_charging = batteryState === 2 || batteryState === 3 ? true : batteryState === 1 ? false : null;
    if (typeof lowPower === 'boolean') out.battery_saver = lowPower;
  }
  if (net) {
    const type = net.type === 'wifi' || net.type === 'cellular' || net.type === 'none' ? net.type : (net.isConnected ? 'other' : 'none');
    const generation = type === 'cellular' ? (net.details?.cellularGeneration || null) : null;
    out.network_type = type;
    if (generation) out.cellular_generation = String(generation).toLowerCase();
    out.signal_bars = deriveSignalBars({
      type, generation, strength: net.details?.strength, connected: net.isConnected, reachable: net.isInternetReachable,
    });
  }
  return out;
}

export const DEVICE_COLUMNS = ['battery_level', 'battery_charging', 'battery_saver', 'network_type', 'cellular_generation', 'signal_bars'];

// Used by the uploader when the database has not been migrated yet, so tracking keeps working.
export function stripDeviceColumns(payload) {
  const p = { ...payload };
  for (const c of DEVICE_COLUMNS) delete p[c];
  return p;
}
