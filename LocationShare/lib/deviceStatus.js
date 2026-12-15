// What THIS phone reports about itself (battery, charging, battery saver, network type/quality), cached briefly so the
// 5-second location loop never waits on native calls. The fields ride along with every uploaded fix.
//
// expo-battery is loaded defensively: on a build that does not contain it yet, battery fields are simply left out
// and location sharing is unaffected.
import NetInfo from '@react-native-community/netinfo';
import { buildDeviceStatus } from './deviceStatusLogic';

let Battery = null;
try { Battery = require('expo-battery'); } catch { Battery = null; }

const TTL_MS = 20000;
let cache = null;
let cacheAt = 0;
let inflight = null;

async function read() {
  let batteryLevel = null, batteryState = 0, lowPower;
  if (Battery) {
    try { batteryLevel = await Battery.getBatteryLevelAsync(); } catch { /* module missing in this build */ }
    try { batteryState = await Battery.getBatteryStateAsync(); } catch { /* ignore */ }
    try { lowPower = await Battery.isLowPowerModeEnabledAsync(); } catch { /* ignore */ }
  }
  const net = await NetInfo.fetch().catch(() => null);
  return buildDeviceStatus({ batteryLevel, batteryState, lowPower, net });
}

export async function getDeviceStatus({ force = false } = {}) {
  if (!force && cache && Date.now() - cacheAt < TTL_MS) return cache;
  if (!inflight) {
    inflight = read().then((v) => { cache = v; cacheAt = Date.now(); return v; }).finally(() => { inflight = null; });
  }
  return inflight;
}

// For the fix loop: never hold up a location because a native call is slow.
export async function getDeviceStatusFast(ms = 1500) {
  return Promise.race([getDeviceStatus(), new Promise((r) => setTimeout(() => r(cache || {}), ms))]);
}

export const lastDeviceStatus = () => cache;
