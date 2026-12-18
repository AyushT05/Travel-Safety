// Voice-triggered SOS: the traveller says a secret phrase twice and a 10-second cancel countdown starts.
//
// BATTERY / PRIVACY DESIGN (an always-on microphone would be unacceptable, so this is deliberately NOT always on):
//   * It is ARMED by the traveller for a chosen time (15/30/60 min) and disarms itself at the end.
//   * Only while the app is in front. When the app goes to the background the recogniser is stopped, because Android
//     and iOS do not allow a normal app to keep the microphone running there without a persistent native service.
//   * On-device recognition is requested whenever the phone supports it: audio never leaves the phone, and it is
//     cheaper than streaming. Nothing is recorded or stored; only the recognised words are compared to the phrase.
//   * Android ends a session after silence, so listening is naturally in short bursts; when several bursts in a row hear
//     nothing the pause between them grows (0.4 s -> 5 s), cutting wake-ups in quiet surroundings.
//   * Errors back off exponentially and the session gives up after 8 in a row, instead of spinning the CPU.
//   * Disarms itself when the battery is <= 10% and not charging.
//   * A false trigger needs the phrase heard twice within 15 s AND survives the 10-second cancel countdown.
import { AppState, Vibration } from 'react-native';
import { RecitationDetector } from './voiceKeyword';
import { getDeviceStatus } from './deviceStatus';
import NetInfo from '@react-native-community/netinfo';

let SR = null;
try { SR = require('expo-speech-recognition'); } catch { SR = null; }
const M = SR?.ExpoSpeechRecognitionModule;

export const isVoiceSosSupported = () => !!M;

const BASE_DELAY_MS = 400;
const MAX_QUIET_DELAY_MS = 5000;
const MAX_ERRORS = 8;
const BATTERY_FLOOR = 10;


// ---------------------------------------------------------------------------------------------------------------------
// Pre-flight: can this phone recognise speech, and can it do so OFFLINE?
//   * Android only recognises speech without internet if an offline language pack is installed (Settings > Google >
//     Speech / "Offline speech recognition"). Without it, the recogniser quietly falls back to the network and fails
//     the moment there is no signal, which looks like "voice SOS does nothing".
//   * Returns { available, onDeviceReady, locale, installed, service }.
const PREFERRED_LOCALES = ['en-IN', 'en-US', 'en-GB', 'en-AU'];

export async function voiceSosPreflight() {
  if (!M) return { available: false, reason: 'unsupported' };
  let available = true;
  try { available = M.isRecognitionAvailable ? !!M.isRecognitionAvailable() : true; } catch { available = true; }
  if (!available) return { available: false, reason: 'no_service' };
  let installed = [];
  try {
    const r = await M.getSupportedLocales?.({});
    installed = r?.installedLocales || [];
  } catch { installed = []; }
  const locale = PREFERRED_LOCALES.find((l) => installed.includes(l))
    || installed.find((l) => /^en[-_]/i.test(l)) || null;
  let onDevice = false;
  try { onDevice = !!M.supportsOnDeviceRecognition?.(); } catch { onDevice = false; }
  return { available: true, onDeviceReady: onDevice && !!locale, locale, installed };
}

// Opens the system dialog / downloads the offline English pack. Returns the library's status string.
export async function downloadOfflineSpeechPack(locale = 'en-IN') {
  try {
    const r = await M?.androidTriggerOfflineModelDownload?.({ locale });
    return r?.status || 'unknown';
  } catch (e) { return `error:${String(e?.message || e)}`; }
}

export async function isOnline() {
  const n = await NetInfo.fetch().catch(() => null);
  return !!n && n.isConnected !== false && n.isInternetReachable !== false;
}

export function createVoiceSos({ keyword, durationMin = 30, onTrigger, onStatus }) {
  const detector = new RecitationDetector({ keyword, required: 2, windowMs: 15000 });
  let armed = false, paused = false, triggered = false;
  let listeners = [], restartTimer = null, deadlineTimer = null, batteryTimer = null, appSub = null;
  let errors = 0, quietSessions = 0, heardSomething = false, deadline = 0;
  // Some devices report on-device recognition as supported but then fail to start it. After a couple
  // of failures we stop asking for on-device and let the OS use its network recogniser instead, so a
  // missing on-device model does not silently keep voice SOS from ever listening.
  let onDeviceOk = true;
  let pre = null;            // result of voiceSosPreflight() taken when arming
  let lastErrorCode = null;

  const status = (s, extra = {}) => { try { onStatus?.({ state: s, remainingMs: Math.max(0, deadline - Date.now()), ...extra }); } catch { /* UI bug must not stop listening */ } };
  const clear = () => { clearTimeout(restartTimer); restartTimer = null; };

  function attach() {
    if (listeners.length) return;
    listeners = [
      M.addListener('result', (e) => {
        if (!armed || paused) return;
        heardSomething = true;
        const texts = (e?.results || []).map((r) => r.transcript).filter(Boolean);
        if (texts.length && detector.feed(texts, { isFinal: !!e.isFinal })) fire();
      }),
      M.addListener('end', () => {
        detector.endUtterance();
        if (!armed || paused || triggered) return;
        quietSessions = heardSomething ? 0 : quietSessions + 1;
        heardSomething = false;
        schedule(Math.min(MAX_QUIET_DELAY_MS, BASE_DELAY_MS * 2 ** Math.max(0, quietSessions - 4)));
      }),
      M.addListener('error', (e) => {
        const code = e?.error;
        if (code === 'no-speech' || code === 'speech-timeout' || code === 'aborted') return;   // normal: 'end' follows
        lastErrorCode = code || null;
        errors += 1;
        // No internet AND no offline pack: retrying can never work. Say so instead of spinning for minutes.
        if ((code === 'network' || code === 'server' || code === 'language-not-supported' || code === 'service-not-allowed') && !pre?.onDeviceReady) {
          stop('needs_pack', { code, message: e?.message || code }); return;
        }
        if (onDeviceOk && errors >= 2 && !(code === 'network')) onDeviceOk = false;   // fall back to the network recogniser (needs internet)
        if (errors >= MAX_ERRORS) { stop('error', { message: e?.message || code, code }); return; }
        schedule(Math.min(30000, 1000 * 2 ** errors));
      }),
    ];
  }

  function detach() { listeners.forEach((l) => l?.remove?.()); listeners = []; }

  async function startSession() {
    if (!armed || paused || triggered) return;
    try {
      const onDevice = onDeviceOk && !!pre?.onDeviceReady;
      M.start({
        lang: pre?.locale || 'en-IN', interimResults: true, continuous: true, maxAlternatives: 3,
        requiresOnDeviceRecognition: onDevice, contextualStrings: [keyword],
      });
      errors = Math.max(0, errors - 1);
      status('listening', { onDevice });
    } catch (e) {
      errors += 1;
      if (errors >= MAX_ERRORS) stop('error', { message: String(e?.message || e) });
      else schedule(Math.min(30000, 1000 * 2 ** errors));
    }
  }

  function schedule(ms) { clear(); restartTimer = setTimeout(startSession, ms); }

  function fire() {
    if (triggered) return;
    triggered = true;
    clear();
    try { M.abort(); } catch { /* ignore */ }
    Vibration.vibrate([0, 400, 150, 400, 150, 400]);
    status('triggered');
    onTrigger?.();
  }

  async function checkBattery() {
    try {
      const d = await getDeviceStatus({ force: true });
      if (d.battery_level != null && d.battery_level <= BATTERY_FLOOR && d.battery_charging !== true) stop('battery');
    } catch { /* ignore */ }
  }

  async function start() {
    if (!M) { status('unsupported'); return false; }
    const perm = await M.requestPermissionsAsync();
    if (!perm?.granted) { status('denied'); return false; }
    pre = await voiceSosPreflight();
    if (!pre.available) { status(pre.reason === 'no_service' ? 'no_service' : 'unsupported'); return false; }
    // Offline right now and no offline pack: it would never hear anything. Tell the traveller what to do.
    if (!pre.onDeviceReady && !(await isOnline())) { status('needs_pack', { offline: true }); return false; }
    armed = true; paused = false; triggered = false; errors = 0; quietSessions = 0; onDeviceOk = true;
    detector.reset();
    deadline = Date.now() + durationMin * 60000;
    attach();
    deadlineTimer = setTimeout(() => stop('timeout'), durationMin * 60000);
    batteryTimer = setInterval(checkBattery, 60000);
    appSub = AppState.addEventListener('change', (st) => {
      if (!armed) return;
      if (st === 'active') { paused = false; status('listening'); schedule(300); }
      else { paused = true; clear(); try { M.abort(); } catch { /* ignore */ } status('paused_background'); }
    });
    await startSession();
    return true;
  }

  function stop(reason = 'user', extra = {}) {
    armed = false; paused = false;
    clear(); clearTimeout(deadlineTimer); clearInterval(batteryTimer); appSub?.remove?.();
    try { M?.abort(); } catch { /* ignore */ }
    detach();
    status(`ended:${reason}`, extra);
  }

  // After the traveller cancels the countdown: back to listening for the rest of the armed time.
  function resume() {
    if (!armed) return;
    triggered = false; detector.reset(); status('listening'); schedule(500);
  }

  return { start, stop, resume, isArmed: () => armed };
}
