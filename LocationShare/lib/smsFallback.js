// SMS fallback for SOS when there is no data connection.
//
// SMS travels over the cellular voice/SMS channel, so it works with NO internet as long as there is cell signal (and the
// phone is not in airplane mode). Two messages are sent, silently, one SMS per recipient:
//   1. a plain, human-readable alert to each of the traveller's emergency contacts, with a Google Maps link;
//   2. (only if EXPO_PUBLIC_SOS_SMS_NUMBER is set) the structured "SOS1|..." text to the gateway phone, so the dashboard
//      gets the alert too. The server's sms-panic function parses exactly this 8-field format and dedupes by event_id.
//
// Silent sending needs the native module in ./modules/sms-sender (Android build). Without it, the OS composer is opened
// for ONE recipient at a time (a multi-recipient composer message is often turned into a group MMS, which needs mobile
// data, and silently never leaves the phone when offline).
import { Platform, PermissionsAndroid } from 'react-native';
import * as SMS from 'expo-sms';
import SmsSender from '../modules/sms-sender';

const GATEWAY_NUMBER = (process.env.EXPO_PUBLIC_SOS_SMS_NUMBER || '').trim();

export const hasSilentSms = () => Platform.OS === 'android' && !!SmsSender;

// "+91 98765-43210" -> "+919876543210". Spaces, dashes and brackets break some SMS stacks.
export function normalizePhone(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const plus = s.startsWith('+') ? '+' : '';
  return plus + s.replace(/\D/g, '');
}

function mapsLink(lat, lon) {
  return `https://maps.google.com/?q=${lat.toFixed(6)},${lon.toFixed(6)}`;
}

// A short, readable SOS a human will understand at a glance. Pure function.
export function buildSosText(p = {}) {
  const who = (p.traveller_name || '').trim();
  const fall = p.trigger === 'fall';
  const lines = [who
    ? (fall ? `SOS - ${who} may have had a fall and has not answered.` : `SOS - ${who} needs help.`)
    : (fall ? 'SOS - I may have had a fall.' : 'SOS - I need help.')];
  if (p.lat != null && p.lon != null) {
    const acc = p.location_accuracy != null ? ` (within ~${Math.round(p.location_accuracy)} m)` : '';
    const kind = p.location_source === 'live' ? 'current location' : 'last known location';
    lines.push(`My ${kind}${acc}:`);
    lines.push(mapsLink(p.lat, p.lon));
    lines.push(`${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`);
  } else {
    lines.push('My location could not be determined (no GPS fix).');
  }
  const when = p.observed_at ? new Date(p.observed_at) : new Date();
  lines.push(`Sent ${when.toLocaleString()} via the Margarakshak safety app.`);
  if (p.trigger === 'voice') lines.push('(Triggered hands-free by voice.)');
  if (fall) lines.push('(Detected automatically by the phone, not pressed by hand.)');
  return lines.join('\n');
}

// Structured text for the gateway: SOS1|<uuid>|<lat>|<lon>|<accuracy_m>|<fix_epoch_s>|<press_epoch_s>|<L|K>
export function buildSos1(eventId, p = {}) {
  const num = (v, d = 6) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(d) : '');
  const epoch = (iso) => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? String(Math.round(t / 1000)) : ''; };
  const flag = p.location_source === 'live' ? 'L' : p.location_source === 'last_known' ? 'K' : '';
  return ['SOS1', eventId, num(p.lat), num(p.lon), p.location_accuracy != null ? String(Math.round(p.location_accuracy)) : '',
    epoch(p.location_observed_at), epoch(p.observed_at), flag].join('|');
}

// Phone numbers this SOS should be texted to (the traveller's emergency contacts), cleaned and de-duplicated.
export function recipientsFromPayload(p = {}) {
  const nums = (p.sms_recipients || [])
    .map((r) => (typeof r === 'string' ? r : r?.phone))
    .map(normalizePhone)
    .filter((n) => n.replace(/\D/g, '').length >= 6);
  return [...new Set(nums)];
}

export const gatewayNumber = () => normalizePhone(GATEWAY_NUMBER);

// Ask for SEND_SMS early (when the app opens or a trip starts), never in the middle of an emergency.
export async function ensureSmsPermission() {
  if (Platform.OS !== 'android' || !SmsSender) return false;
  const P = PermissionsAndroid.PERMISSIONS.SEND_SMS;
  if (await PermissionsAndroid.check(P)) return true;
  const r = await PermissionsAndroid.request(P, {
    title: 'Allow SOS text messages?',
    message: 'With no internet, Margarakshak can text your position to your emergency contacts. Your carrier may charge for the SMS.',
    buttonPositive: 'Allow',
    buttonNegative: 'Not now',
  });
  return r === PermissionsAndroid.RESULTS.GRANTED;
}

const reasonOf = (e) => String(e?.code || e?.message || e || 'failed').replace(/^E_SMS_/, '').toLowerCase();

// Sends one SMS silently. Resolves { ok } or { ok:false, reason } (never throws).
async function sendOne(to, body) {
  try { await SmsSender.send(to, body); return { ok: true }; }
  catch (e) { return { ok: false, reason: reasonOf(e) }; }
}

// Returns a status string stored with the SOS and shown to the traveller:
//   'sent'            every recipient accepted by the network
//   'partial'         some recipients accepted
//   'failed_<reason>' none accepted (no_service | radio_off | generic_failure | timeout | no_permission ...)
//   'needs_user'      silent sending is not possible here; the composer button must be tapped
//   'unavailable'     nobody to text, or this device cannot send SMS
export async function sendSosSms(eventId, payload) {
  const contacts = recipientsFromPayload(payload);
  const gw = gatewayNumber();
  if (!contacts.length && !gw) return 'unavailable';

  if (hasSilentSms() && await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.SEND_SMS)) {
    const text = buildSosText(payload);
    const jobs = contacts.map((to) => sendOne(to, text));
    if (gw && !contacts.includes(gw)) jobs.push(sendOne(gw, buildSos1(eventId, payload)));
    const res = await Promise.all(jobs);
    const ok = res.filter((r) => r.ok).length;
    if (ok === res.length) return 'sent';
    if (ok > 0) return 'partial';
    const reason = res.find((r) => r.reason)?.reason || 'failed';
    return `failed_${reason}`;
  }
  if (!contacts.length) return 'unavailable';
  return (await SMS.isAvailableAsync().catch(() => false)) ? 'needs_user' : 'unavailable';
}

// "Send SOS by SMS" button fallback: opens the OS composer for ONE recipient (index), pre-filled.
// Returns 'composer_sent' | 'cancelled' | 'unavailable'.
export async function openSmsComposer(eventId, payload, index = 0) {
  const to = recipientsFromPayload(payload)[index];
  if (!to) return 'unavailable';
  if (!(await SMS.isAvailableAsync().catch(() => false))) return 'unavailable';
  const { result } = await SMS.sendSMSAsync([to], buildSosText(payload));
  return result === 'cancelled' ? 'cancelled' : 'composer_sent';
}

// Offline "I am OK" check-in: texts each contact the current/last position. No internet needed.
export async function sendCheckInSms(contacts, { name, lat, lon, accuracy, observedAt, note = 'I am OK.' }) {
  const nums = recipientsFromPayload({ sms_recipients: contacts });
  if (!nums.length) return { status: 'unavailable', sent: 0, total: 0 };
  const lines = [`${name ? `${name}: ` : ''}${note}`];
  if (lat != null && lon != null) {
    const age = observedAt ? Math.max(0, Math.round((Date.now() - observedAt) / 60000)) : null;
    lines.push(`Position${age != null && age > 1 ? ` (${age} min ago)` : ''}${accuracy != null ? ` ~${Math.round(accuracy)} m` : ''}:`);
    lines.push(mapsLink(lat, lon));
  }
  lines.push('Sent via Margarakshak (offline check-in).');
  const body = lines.join('\n');
  if (hasSilentSms() && await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.SEND_SMS)) {
    const res = await Promise.all(nums.map((to) => sendOne(to, body)));
    const ok = res.filter((r) => r.ok).length;
    return { status: ok === res.length ? 'sent' : ok ? 'partial' : `failed_${res.find((r) => r.reason)?.reason || 'failed'}`, sent: ok, total: res.length };
  }
  if (!(await SMS.isAvailableAsync().catch(() => false))) return { status: 'unavailable', sent: 0, total: nums.length };
  const { result } = await SMS.sendSMSAsync([nums[0]], body);
  return { status: result === 'cancelled' ? 'cancelled' : 'composer_sent', sent: result === 'cancelled' ? 0 : 1, total: 1 };
}
