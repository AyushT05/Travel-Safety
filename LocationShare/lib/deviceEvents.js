// Best-effort breadcrumbs the safety agent uses to tell a deliberate action from a silence
// (tracking_stopped / tracking_started / voice_sos_*). Failing to write one must never affect the user, and an offline
// phone simply skips it: the agent also reads the battery/network carried by the location fixes.
import { supabase } from './supabase';

export async function logDeviceEvent(kind, { userId, travelCardId = null, data = {} }) {
  try {
    await Promise.race([
      supabase.from('device_events').insert({ user_id: userId, travel_card_id: travelCardId, kind, data }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000)),
    ]);
  } catch { /* breadcrumb only */ }
}
