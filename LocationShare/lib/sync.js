// SyncManager: moves outbox events to Supabase.
//   * SOS first, then routine location history.
//   * At-least-once delivery + server-side idempotency (event_id unique index).
//   * An event leaves the queue only after the server confirmed it.
import { stripDeviceColumns } from './deviceStatusLogic';
import NetInfo from '@react-native-community/netinfo';
import { AppState } from 'react-native';
import { supabase } from './supabase';
import {
  getDb, recoverStuck, dueSos, sosAwaitingAck, dueLocations, dueDeviceEvents,
  deleteEvents, setStatus, bumpLocationFailure, pendingCounts, getSos, setSmsStatus,
} from './localDb';
import { sendSosSms } from './smsFallback';

const LOCATION_BATCH = 100;
const MAX_BATCHES_PER_FLUSH = 20;
const ACK_CHECK_EVERY_MS = 10000;
const TICK_MS = 5000;
const SOS_REQUEST_TIMEOUT_MS = 8000;

const listeners = new Set();
let flushing = false;
let rerun = false;
let locBackoffUntil = 0;
let locFailures = 0;
let lastAckCheck = 0;

export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }

// The server refuses fixes recorded after the trip was stopped / paused / completed (see the
// locations_tracking_gate trigger). Whoever owns tracking registers here to switch everything off,
// so a stray watcher cannot keep a phone's GPS and battery busy for nothing.
const rejectListeners = new Set();
export function onTrackingRejected(fn) { rejectListeners.add(fn); return () => rejectListeners.delete(fn); }
const isGateError = (e) => !!e && e.code === '23514' && /tracking_(stopped|paused|completed)/.test(e.message || '');
function emit() { for (const fn of listeners) { try { fn(); } catch { /* listener bug must not break sync */ } } }

const jitter = (ms) => ms * (0.75 + Math.random() * 0.5);

export function buildSosMessage(p) {
  const delayedS = Math.round((Date.now() - Date.parse(p.observed_at)) / 1000);
  const parts = [p.trigger === 'voice' ? 'Voice-keyword SOS (the traveller recited their secret phrase twice)'
    : p.trigger === 'fall' ? 'Automatic SOS: the phone detected a fall and the traveller did not cancel it'
    : 'Panic button triggered from mobile app'];
  if (p.lat == null) {
    parts.push('No location fix available at trigger time');
  } else {
    const fixAgeS = Math.round((Date.parse(p.observed_at) - Date.parse(p.location_observed_at)) / 1000);
    const acc = p.location_accuracy != null ? ` ±${Math.round(p.location_accuracy)} m` : '';
    parts.push(p.location_source === 'live'
      ? `Live fix${acc}`
      : `LAST KNOWN position${acc}, ${fixAgeS}s old at trigger time (not a live fix)`);
  }
  if (delayedS > 30) parts.push(`Pressed ${delayedS}s before delivery (phone was offline or retrying)`);
  return parts.join('. ');
}

function withTimeout(thenable, ms) {
  let timer;
  return Promise.race([
    thenable,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('request timed out')), ms); }),
  ]).finally(() => clearTimeout(timer));
}

// Text the SOS to the gateway phone, once per SOS. The server dedupes by event_id, so it is
// harmless if the internet attempt also succeeds.
const SMS_RETRY_MS = 30000;
const lastSmsTry = new Map();
const SMS_FINAL = new Set(['sent', 'composer_sent', 'unavailable', 'needs_user']);
async function trySmsFallback(eventId, payload) {
  const fresh = await getSos(eventId);
  if (!fresh || fresh.status === 'delivered' || fresh.status === 'acknowledged') return;
  // 'sent' / composer / unavailable are final. A failed attempt (no signal, airplane mode...) is retried every 30 s
  // while the internet route is still failing, because signal may come back.
  if (fresh.sms_status && (SMS_FINAL.has(fresh.sms_status) || fresh.sms_status === 'partial')) return;
  if (Date.now() - (lastSmsTry.get(eventId) || 0) < SMS_RETRY_MS) return;
  lastSmsTry.set(eventId, Date.now());
  await setSmsStatus(eventId, await sendSosSms(eventId, payload));
  emit();
}

export async function setSmsStatusAndNotify(eventId, status) {
  await setSmsStatus(eventId, status);
  emit();
}

async function deliverSos(row) {
  const p = JSON.parse(row.payload);
  // Known offline: do not wait for the network attempt to time out before texting.
  const net = await NetInfo.fetch().catch(() => null);
  if (net && (net.isConnected === false || net.isInternetReachable === false)) {
    await trySmsFallback(row.event_id, p);
  }
  await setStatus(row.event_id, 'sending');
  emit();
  try {
    const row0 = {
      event_id: row.event_id,
      user_id: p.user_id,
      travel_card_id: p.travel_card_id ?? null,
      type: 'panic',
      severity: 'critical',
      lat: p.lat,
      lon: p.lon,
      location_accuracy: p.location_accuracy ?? null,
      location_observed_at: p.location_observed_at ?? null,
      observed_at: p.observed_at,
      message: buildSosMessage(p),
    };
    const upsertAlert = (r) => withTimeout(supabase.from('alerts').upsert(r, { onConflict: 'event_id', ignoreDuplicates: true }), SOS_REQUEST_TIMEOUT_MS);
    let { error } = await upsertAlert({ ...row0, source: p.trigger === 'voice' ? 'voice' : p.trigger === 'fall' ? 'fall' : 'app' });
    // An SOS must never fail because of a label: if the database has not had the newest migration (source check), retry without it.
    if (error && /source/i.test(error.message || '')) ({ error } = await upsertAlert(row0));
    if (error) throw error;

    // Do not trust the write blindly: read it back. "Delivered" means the row is really there.
    const { data, error: readErr } = await withTimeout(supabase
      .from('alerts').select('id,status').eq('event_id', row.event_id).maybeSingle(), SOS_REQUEST_TIMEOUT_MS);
    if (readErr) throw readErr;
    if (!data) throw new Error('SOS not visible on server after write');

    await setStatus(row.event_id, data.status === 'open' ? 'delivered' : 'acknowledged',
      { serverId: String(data.id) });
  } catch (e) {
    const attempts = row.attempts + 1;
    // SOS is retried quickly and forever; it is never dropped.
    const delay = Math.min(10000, jitter(1000 * 2 ** Math.min(attempts, 4)));
    await setStatus(row.event_id, 'queued',
      { lastError: String(e?.message ?? e), attempts, nextRetryAt: Date.now() + delay });
    // The internet attempt failed: use the cellular channel too.
    await trySmsFallback(row.event_id, p).catch(() => {});
  }
  emit();
}

async function checkAcknowledgements() {
  if (Date.now() - lastAckCheck < ACK_CHECK_EVERY_MS) return;
  lastAckCheck = Date.now();
  const rows = await sosAwaitingAck();
  for (const row of rows) {
    try {
      const { data } = await supabase.from('alerts').select('status').eq('event_id', row.event_id).maybeSingle();
      if (data && data.status !== 'open') { await setStatus(row.event_id, 'acknowledged'); emit(); }
    } catch { /* offline: try again next time */ }
  }
}

// If the database has not had 20261109_autonomy_device_status.sql applied, the battery/network columns do not exist and
// every upload would be rejected. Detect that once, then send fixes without them so tracking keeps working.
let deviceColsUnsupported = false;
const DEVICE_COL_ERR = /battery_level|battery_charging|battery_saver|network_type|cellular_generation|signal_bars/;
const parseLoc = (r) => { const p = JSON.parse(r.payload); return deviceColsUnsupported ? stripDeviceColumns(p) : p; };

async function flushIndividually(rows) {
  let rejected = false;
  for (const r of rows) {
    const { error } = await supabase.from('locations').upsert(
      [parseLoc(r)], { onConflict: 'event_id', ignoreDuplicates: true });
    if (!error) { await deleteEvents([r.event_id]); continue; }
    if (isGateError(error)) { await deleteEvents([r.event_id]); rejected = true; continue; }
    locFailures += 1;                              // transient: leave this row and the rest queued
    locBackoffUntil = Date.now() + jitter(Math.min(120000, 2000 * 2 ** Math.min(locFailures, 6)));
    await bumpLocationFailure([r.event_id], String(error.message ?? error));
    return { rejected, failed: true };
  }
  return { rejected, failed: false };
}

// Breadcrumb events: at-least-once, idempotent through device_events.event_id when that column exists.
async function flushDeviceEvents() {
  const rows = await dueDeviceEvents();
  const done = [];
  for (const r of rows) {
    let p; try { p = JSON.parse(r.payload); } catch { done.push(r.event_id); continue; }
    const base = { user_id: p.user_id, travel_card_id: p.travel_card_id ?? null, kind: p.kind, data: p.data || {}, at: p.at };
    let { error } = await supabase.from('device_events').upsert({ ...base, event_id: r.event_id }, { onConflict: 'event_id', ignoreDuplicates: true });
    if (error && /event_id|on conflict/i.test(error.message || '')) ({ error } = await supabase.from('device_events').insert(base));
    if (!error) { done.push(r.event_id); continue; }
    // 23514 = kind not allowed by an older schema, 23503 = card gone: retrying can never succeed, drop it
    if (error.code === '23514' || error.code === '23503') { done.push(r.event_id); continue; }
    break; // offline or a transient error: keep the rest queued, try again on the next tick
  }
  await deleteEvents(done);
}

async function flushLocations(force) {
  for (let i = 0; i < MAX_BATCHES_PER_FLUSH; i++) {
    if (!force && Date.now() < locBackoffUntil) return;
    const rows = await dueLocations(LOCATION_BATCH);
    if (!rows.length) return;
    const ids = rows.map((r) => r.event_id);
    let { error } = await supabase.from('locations').upsert(
      rows.map(parseLoc),
      { onConflict: 'event_id', ignoreDuplicates: true }
    );
    if (error && !deviceColsUnsupported && DEVICE_COL_ERR.test(error.message || '')) {
      deviceColsUnsupported = true;                   // old schema: retry the same batch without the new fields
      ({ error } = await supabase.from('locations').upsert(
        rows.map(parseLoc), { onConflict: 'event_id', ignoreDuplicates: true }));
    }
    // Older projects may not yet have the event_id UNIQUE constraint. Keep
    // live tracking working while the migration is being applied; each queued
    // fix has a newly generated UUID, so this fallback is safe for a normal
    // first delivery (the constraint remains the durable retry safeguard).
    if (error && (error.code === '42P10' || /unique|conflict/i.test(error.message || ''))) {
      ({ error } = await supabase.from('locations').insert(
        rows.map(parseLoc)
      ));
    }
    if (error && error.code === '23503') {
      // Foreign-key violation: these fixes reference a travel card that was deleted
      // (by the user, or by the 7-day purge). Retrying can never succeed.
      await deleteEvents(ids);
      emit();
      continue;
    }
    if (error && isGateError(error)) {
      // A batch is all-or-nothing, so older legitimate fixes in it failed too. Send them one by
      // one; only the ones the server really refuses are dropped.
      const r = await flushIndividually(rows);
      emit();
      if (r.rejected) for (const fn of rejectListeners) { try { fn(); } catch { /* listener bug must not break sync */ } }
      if (r.failed) return;
      continue;
    }
    if (error) {
      locFailures += 1;
      locBackoffUntil = Date.now() + jitter(Math.min(120000, 2000 * 2 ** Math.min(locFailures, 6)));
      await bumpLocationFailure(ids, String(error.message ?? error));
      return;
    }
    locFailures = 0;
    locBackoffUntil = 0;
    await deleteEvents(ids);
    emit();
  }
}

export async function flush({ force = false } = {}) {
  if (flushing) { rerun = true; return; }
  flushing = true;
  try {
    do {
      rerun = false;
      for (const row of await dueSos()) await deliverSos(row);
      await checkAcknowledgements();
      await flushDeviceEvents().catch(() => {});
      await flushLocations(force);
    } while (rerun);
  } catch (e) {
    console.warn('sync flush failed:', e?.message ?? e);
  } finally {
    flushing = false;
    emit();
  }
}

// Call once when a user is signed in. Returns a stop function.
export async function startSync() {
  await getDb();
  await recoverStuck();

  const netSub = NetInfo.addEventListener((state) => {
    if (state.isConnected && state.isInternetReachable !== false) {
      locBackoffUntil = 0; locFailures = 0;   // network just came back: retry now, not after the backoff
      flush({ force: true });
    }
  });
  const appSub = AppState.addEventListener('change', (s) => { if (s === 'active') flush({ force: true }); });
  const timer = setInterval(async () => {
    const c = await pendingCounts();
    if (c.locations || c.sos) flush();
  }, TICK_MS);

  flush({ force: true });
  return () => { netSub(); appSub.remove(); clearInterval(timer); };
}
