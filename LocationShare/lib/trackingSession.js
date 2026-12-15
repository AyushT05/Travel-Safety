// App-level tracking session: owns everything that must keep working while the traveller is sharing, no matter
// which screen is open.
//
// WHY (issue 8): the foreground GPS watcher survives leaving the Active Journey screen (by design), but everything
// else was tied to that screen's React component:
//   * the fix handler was a closure over the unmounted component (setState on nothing, arrival alerts lost);
//   * the 30 s safety assessment loop lived in SafetyBanner, so it STOPPED when you went back to Home while GPS kept
//     uploading, leaving the dashboard's safety reading stale;
//   * AI safety-analyst questions and geofence/route-deviation alerts only polled while the screen was mounted, so
//     a "are you OK?" question could go unseen and unanswered;
//   * the sharing state leaked into the NEXT card you opened.
// Now the handler and the assessment loop live here (plain module state), and screens just subscribe to it.
import { Alert } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { recordFix } from './locationRecorder';
import { afterFix } from './tripLegs';
import { stopAllTracking } from './trackingControl';
import { requestSafetyAssessment } from './safetyAssessment';

const ASSESS_EVERY_MS = 30000;

const EMPTY = {
  cardId: null, userId: null,
  isSharing: false,
  locationData: null,      // { name, lat, lon, accuracy, speed, observedAt } of the newest foreground fix
  background: false,
  bgNote: null,
  permissionAsked: false,
  assessing: false,
  legEnded: null,          // 'paused' | 'completed' once, so a mounted screen can update its own status
};

let state = { ...EMPTY };
const subs = new Set();
let timer = null;
let busy = false;
let prevLocations = [];

export const getSession = () => state;
export const sessionFor = (cardId) => (state.cardId === cardId ? state : EMPTY);

export function subscribeSession(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}

export function patchSession(patch) {
  state = { ...state, ...patch };
  syncAssessmentLoop();
  subs.forEach((fn) => { try { fn(state); } catch { /* a subscriber must not break the others */ } });
}

export function resetSession() {
  prevLocations = [];
  patchSession({ ...EMPTY });
}

// -------------------------------------------------------------------- foreground fixes
// Used as the watcher callback. Not bound to any component.
export async function handleForegroundFix(pos, { userId, card }) {
  const loc = {
    name: userId, lat: pos.coords.latitude, lon: pos.coords.longitude,
    accuracy: pos.coords.accuracy, speed: pos.coords.speed, observedAt: pos.timestamp || Date.now(),
  };
  const last = prevLocations[prevLocations.length - 1];
  if (!last || last.lat !== loc.lat || last.lon !== loc.lon) prevLocations = [...prevLocations, { lat: loc.lat, lon: loc.lon }].slice(-5);
  patchSession({ cardId: card.id, userId, locationData: loc });

  // Durable first: SQLite outbox, then the SyncManager uploads (batched, retried, idempotent).
  try { await recordFix(pos, { userId, travelCardId: card.id }); }
  catch (e) { console.warn('could not store fix locally:', e?.message ?? e); }

  const ended = await afterFix(pos, { stopTracking: stopAllTracking });
  if (ended) {
    patchSession({ isSharing: false, locationData: null, background: false, bgNote: null, legEnded: ended });
    Alert.alert(
      ended === 'paused' ? 'You have arrived' : 'Welcome back',
      ended === 'paused'
        ? `Tracking is paused. It resumes on ${card.return_date}, when you head back.`
        : 'Your trip is complete and tracking has stopped.'
    );
  }
}

// -------------------------------------------------------------------- safety assessment loop
function syncAssessmentLoop() {
  if (state.isSharing && state.userId && !timer) {
    timer = setInterval(runAssessment, ASSESS_EVERY_MS);
    setTimeout(runAssessment, 1500);          // first reading as soon as there is a position, not 30 s later
  } else if (!state.isSharing && timer) {
    clearInterval(timer);
    timer = null;
    busy = false;
  }
}

async function runAssessment() {
  const loc = state.locationData;
  if (busy || !state.isSharing || !loc || !state.userId) return;
  busy = true;
  patchSession({ assessing: true });
  try {
    const net = await NetInfo.fetch().catch(() => null);
    const result = await requestSafetyAssessment(
      loc.lat, loc.lon, state.userId, state.cardId, loc.speed ?? 0, prevLocations,
      net ? {
        is_connected: net.isConnected, is_internet_reachable: net.isInternetReachable, type: net.type,
        cellular_generation: net.details?.cellularGeneration ?? null, signal_strength: net.details?.strength ?? null,
      } : undefined
    );
    if (result?.persisted === false) console.warn('Safety assessment was not saved:', result.persist_detail);
  } catch (e) {
    console.warn('Safety assessment request failed:', e?.message ?? e);
  } finally {
    busy = false;
    patchSession({ assessing: false });
  }
}
