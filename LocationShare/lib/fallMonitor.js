// Connects the accelerometer to the pure FallDetector. expo-sensors is loaded defensively: if the package is not in the
// build yet (npx expo install expo-sensors), fall detection is simply reported as unavailable instead of crashing.
import { FallDetector } from './fallDetector';

let Sensors = null;
try { Sensors = require('expo-sensors'); } catch { Sensors = null; }

export async function isFallSensorAvailable() {
  try { return !!Sensors?.Accelerometer && await Sensors.Accelerometer.isAvailableAsync(); } catch { return false; }
}

// getSpeed() returns the latest GPS speed in m/s or null. Returns a stop function.
export function startFallMonitor({ onCandidate, getSpeed = () => null }) {
  if (!Sensors?.Accelerometer) return () => {};
  const det = new FallDetector();
  Sensors.Accelerometer.setUpdateInterval(20); // 50 Hz: needed to see a short free-fall
  const sub = Sensors.Accelerometer.addListener(({ x, y, z }) => {
    const c = det.feed(x, y, z, Date.now(), getSpeed());
    if (c) onCandidate(c);
  });
  return () => { try { sub.remove(); } catch { /* ignore */ } };
}
