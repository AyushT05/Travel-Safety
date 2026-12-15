// Every GPS fix goes to SQLite first; the SyncManager uploads it when it can.
// Used by both the foreground watcher (fallback) and the background task.
import { getDeviceStatusFast } from './deviceStatus';
import * as Crypto from 'expo-crypto';
import { enqueue, saveLastFix, getLastFix } from './localDb';
import { flush } from './sync';
import { assessFix } from './locationQuality';

// The foreground watcher and the background task can both be running (Android may not dispatch the background task
// while the app is in front, so both are kept on purpose). They receive the same GPS readings, so without this each
// reading was stored and uploaded twice: double traffic and battery, and every location-based score saw twice the
// points. A fix within DUP_WINDOW_MS of the last stored one for the same trip is the same reading.
const DUP_WINDOW_MS = 2500;
let lastStored = { card: null, at: 0 };

// opts.flush = false lets a caller that records several fixes in a row flush once at the end.
export async function recordFix(pos, { userId, travelCardId, flush: doFlush = true }) {
  const observedAt = pos.timestamp || Date.now(); // device observation time, not "now"
  if (lastStored.card === travelCardId && Math.abs(observedAt - lastStored.at) < DUP_WINDOW_MS) {
    return { reliable: false, duplicate: true };
  }
  lastStored = { card: travelCardId, at: observedAt };
  const eventId = Crypto.randomUUID();
  const device = await getDeviceStatusFast();   // battery + network; {} if unavailable, never blocks the fix

  // Always store and upload the raw observation (audit trail). Quality flags only decide
  // whether it may become the "last reliable fix" that an SOS falls back on.
  await enqueue({
    eventId,
    kind: 'location',
    payload: {
      event_id: eventId,
      user_id: userId,
      travel_card_id: travelCardId,
      lat: pos.coords.latitude,
      lon: pos.coords.longitude,
      accuracy: pos.coords.accuracy,
      speed: pos.coords.speed,
      observed_at: new Date(observedAt).toISOString(),
      ...device,
    },
  });

  const cur = { lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy, observedAt };
  const verdict = assessFix(await getLastFix(), cur);
  if (verdict.reliable) await saveLastFix(cur);

  if (doFlush) flush(); // fire-and-forget; respects backoff
  return verdict;
}
