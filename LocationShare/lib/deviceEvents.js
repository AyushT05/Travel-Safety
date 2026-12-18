// Breadcrumbs the safety agent uses to tell a deliberate action from a silence (tracking_stopped, voice_sos_*,
// fall_detected, app_started ...). They are written to the local outbox FIRST and delivered when there is internet, so an
// event that happens inside a coverage hole is not lost: it reaches the server, with its real timestamp, when the phone
// reconnects. Failing to write one must never affect the user.
import * as Crypto from 'expo-crypto';
import { supabase } from './supabase';
import { enqueue } from './localDb';

export async function logDeviceEvent(kind, { userId, travelCardId = null, data = {} }) {
  const eventId = Crypto.randomUUID();
  const at = new Date().toISOString();
  try {
    await enqueue({ eventId, kind: 'device_event', payload: { user_id: userId, travel_card_id: travelCardId, kind, data, at } });
    // nudge the sync loop (lazy import avoids a cycle at module load)
    import('./sync').then((m) => m.flush()).catch(() => {});
  } catch {
    try {
      await Promise.race([
        supabase.from('device_events').insert({ user_id: userId, travel_card_id: travelCardId, kind, data }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000)),
      ]);
    } catch { /* breadcrumb only */ }
  }
}
