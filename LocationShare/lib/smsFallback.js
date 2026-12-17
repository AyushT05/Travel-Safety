// SMS fallback for SOS when there is no data connection.
//
// The message is a PLAIN, human-readable alert addressed to the traveller's own emergency contacts
// (carried in the SOS payload as `sms_recipients`), with a tappable Google Maps link to their last
// position. That way an offline SOS reaches the people who can actually help, with zero server or
// gateway infrastructure — on any phone the OS SMS composer opens pre-filled and the traveller taps
// send. (Silent, tap-free sending needs a native module + the SEND_SMS permission; when that native
// module is present we still use it, otherwise we fall back to the composer, which every phone has.)
import { Platform, PermissionsAndroid } from 'react-native';
import * as SMS from 'expo-sms';
import SmsSender from '../modules/sms-sender';

// Optional: a relay/gateway number (e.g. "SMS Gateway for Android"). Only used as a fallback
// recipient when the SOS has no emergency-contact numbers attached.
const GATEWAY_NUMBER = process.env.EXPO_PUBLIC_SOS_SMS_NUMBER;

function mapsLink(lat, lon) {
  return `https://maps.google.com/?q=${lat.toFixed(6)},${lon.toFixed(6)}`;
}

// A short, readable SOS a human will understand at a glance. Pure function (no RN imports used here).
export function buildSosText(p = {}) {
  const who = (p.traveller_name || '').trim();
  const lines = [who ? `SOS - ${who} needs help.` : 'SOS - I need help.'];
  if (p.lat != null && p.lon != null) {
    const acc = p.location_accuracy != null ? ` (within ~${Math.round(p.location_accuracy)} m)` : '';
    const kind = p.location_source === 'live' ? 'current location' : 'last known location';
    lines.push(`My ${kind}${acc}:`);
    lines.push(mapsLink(p.lat, p.lon));
  } else {
    lines.push('My location could not be determined (no GPS fix).');
  }
  const when = p.observed_at ? new Date(p.observed_at) : new Date();
  lines.push(`Sent ${when.toLocaleString()} via the Margarakshak safety app.`);
  if (p.trigger === 'voice') lines.push('(Triggered hands-free by voice.)');
  return lines.join('\n');
}

// Phone numbers this SOS should be texted to: the traveller's emergency contacts, else the gateway.
export function recipientsFromPayload(p = {}) {
  const nums = (p.sms_recipients || [])
    .map((r) => (typeof r === 'string' ? r : r?.phone))
    .map((s) => String(s || '').trim())
    .filter(Boolean);
  if (nums.length) return [...new Set(nums)];
  return GATEWAY_NUMBER ? [GATEWAY_NUMBER] : [];
}

// Ask for the SEND_SMS permission early (when the trip starts), never in the middle of an emergency.
// Only relevant on Android where a native module can send silently; harmless no-op otherwise.
export async function ensureSmsPermission() {
  if (Platform.OS !== 'android' || !SmsSender) return false;
  const P = PermissionsAndroid.PERMISSIONS.SEND_SMS;
  if (await PermissionsAndroid.check(P)) return true;
  const r = await PermissionsAndroid.request(P, {
    title: 'Allow SOS text messages?',
    message: 'If you press SOS with no internet, Margarakshak can text your position to your emergency contacts. Your carrier may charge for the SMS.',
    buttonPositive: 'Allow',
    buttonNegative: 'Not now',
  });
  return r === PermissionsAndroid.RESULTS.GRANTED;
}

// Returns: 'sent' (handed to the SIM silently) | 'needs_user' (the composer button must be tapped)
//          | 'unavailable' (no recipients / no SMS on this device)
export async function sendSosSms(eventId, payload) {
  const recipients = recipientsFromPayload(payload);
  if (!recipients.length) return 'unavailable';
  const body = buildSosText(payload);
  // Silent send only if the native module is actually present AND the permission is granted.
  if (Platform.OS === 'android' && SmsSender
      && await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.SEND_SMS)) {
    try {
      for (const to of recipients) await SmsSender.send(to, body);
      return 'sent';
    } catch { /* fall through to the composer */ }
  }
  return (await SMS.isAvailableAsync().catch(() => false)) ? 'needs_user' : 'unavailable';
}

// Called from the "Send SOS by SMS" button. Opens the OS composer pre-filled, addressed to the
// emergency contacts. Returns 'composer_sent' | 'cancelled' | 'unavailable'.
export async function openSmsComposer(eventId, payload) {
  const recipients = recipientsFromPayload(payload);
  if (!recipients.length) return 'unavailable';
  if (!(await SMS.isAvailableAsync().catch(() => false))) return 'unavailable';
  const { result } = await SMS.sendSMSAsync(recipients, buildSosText(payload));
  return result === 'cancelled' ? 'cancelled' : 'composer_sent';
}
