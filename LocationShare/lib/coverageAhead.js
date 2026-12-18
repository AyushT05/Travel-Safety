// Downloads (and caches) where the signal is expected to be weak along this trip's planned route.
// Fetched while there is data, read from the phone when there is none: the warning has to work exactly where the data is not.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabase';

const key = (cardId) => `coverage_outlook_v1_${cardId}`;

export async function loadCachedOutlook(cardId) {
  try { const r = await AsyncStorage.getItem(key(cardId)); return r ? JSON.parse(r) : null; } catch { return null; }
}

// Returns the freshest outlook available: from the server if reachable, else the cached copy.
export async function refreshOutlook(cardId) {
  const cached = await loadCachedOutlook(cardId);
  try {
    const { data, error } = await Promise.race([
      supabase.from('trip_coverage_outlook').select('segments,total_m,known_share,updated_at').eq('travel_card_id', cardId).maybeSingle(),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 6000)),
    ]);
    if (error || !data) return cached;                 // table not migrated yet, no row yet, or offline: keep what we have
    await AsyncStorage.setItem(key(cardId), JSON.stringify(data));
    return data;
  } catch { return cached; }
}
