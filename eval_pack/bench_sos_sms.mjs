// Automated end-to-end SOS & SMS Delivery benchmark using REAL LocationShare modules
// (sosService.js, sync.js, smsFallback.js, localDb.js) backed by node:sqlite, local HTTP PostgREST,
// and an emulated Android SmsSender cellular transport.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';

const execFileAsync = promisify(execFile);
import { installRnNodeHooks, getShimState, LOCATIONSHARE_LIB } from './lib/rn_node_shim.mjs';
import { startMockSupabase } from './lib/mock_supabase.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const mod = (name) => pathToFileURL(path.join(LOCATIONSHARE_LIB, name)).href;

// Subprocess worker for crash-right-after-SOS-enqueue testing
if (process.argv[2] === '--crash-sos-worker') {
  const [, , , dbPath, serverUrl, userId, cardId] = process.argv;
  process.env.EXPO_PUBLIC_SOS_SMS_NUMBER = '+919999000000';
  installRnNodeHooks();
  const shim = getShimState();
  shim.dbPath = dbPath;
  shim.supabaseUrl = serverUrl;
  shim.locationPermissionGranted = true;
  // Slow GPS so process exits while SOS is safely persisted in SQLite on disk
  shim.liveFixHandler = () => new Promise((resolve) => setTimeout(() => resolve({ coords: { latitude: 12.3, longitude: 76.6, accuracy: 8 }, timestamp: Date.now() }), 100));

  const localDb = await import(mod('localDb.js'));
  const sos = await import(mod('sosService.js'));
  await localDb.saveLastFix({ lat: 12.2958, lon: 76.6394, accuracy: 15, observedAt: Date.now() - 20000 });
  const eventId = await sos.triggerSos({
    user: { id: userId, user_metadata: { full_name: 'Crash Tester' } },
    travelCardId: cardId,
    contacts: [{ phone: '+919876543210' }],
  });
  console.log(JSON.stringify({ eventId }));
  process.exit(0);
}

const percentile = (arr, q) => {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))];
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitUntil(pred, timeoutMs = 6000, stepMs = 10) {
  const start = performance.now();
  while (performance.now() - start < timeoutMs) {
    if (await pred()) return true;
    await sleep(stepMs);
  }
  return false;
}

export async function runSosSmsBenchmark() {
  process.env.EXPO_PUBLIC_SOS_SMS_NUMBER = '+919999000000';
  const dbPath = path.join(os.tmpdir(), `margarakshak-sos-${process.pid}-${Date.now()}.db`);
  const mock = await startMockSupabase();

  installRnNodeHooks();
  const shim = getShimState();
  shim.dbPath = dbPath;
  shim.supabaseUrl = mock.url;

  const localDb = await import(mod('localDb.js'));
  const sos = await import(mod('sosService.js'));
  const sync = await import(mod('sync.js'));
  const sms = await import(mod('smsFallback.js'));

  const createPersistLatenciesMs = [];
  const wifiApiLatenciesMs = [];
  const mobileApiLatenciesMs = [];
  const smsDispatchLatenciesMs = [];

  let wifiOk = 0;
  let mobileOk = 0;
  let smsReachableTrials = 0;
  let smsReachableDelivered = 0;
  let smsGatewaySchemaValid = 0;
  let smsGatewayTotal = 0;
  let smsOutageRecoveredAfterSignal = 0;
  let smsOutageTotal = 0;
  let crashRecovered = 0;
  let dedupVerified = 0;

  const user = { id: 'u-eval-1', user_metadata: { full_name: 'Asha Rao' } };
  const contacts = [{ phone: '+91 98765-43210' }, { phone: '+919876543211' }, { phone: '+919876543212' }];

  const dbg = (...a) => { if (process.env.DEBUG_BENCH) console.error('[sos-bench]', ...a); };
  const clearState = async () => {
    mock.reset();
    const db = await localDb.getDb();
    await db.execAsync(`DELETE FROM outbox; DELETE FROM last_reliable_fix;`);
    await localDb.saveLastFix({ lat: 12.2958, lon: 76.6394, accuracy: 12, observedAt: Date.now() - 15000 });
  };

  try {
    dbg('Phase 1 start');
    await clearState();
    shim.setNet({ isConnected: true, isInternetReachable: true, type: 'wifi' });
    shim.locationPermissionGranted = true;
    mock.config.baseLatencyMs = 25;
    mock.config.jitterMs = 25;
    mock.config.coldStartProb = 0;

    for (let i = 0; i < 15; i++) {
      shim.liveFixHandler = async () => {
        await sleep(10 + (i % 4) * 5);
        return { coords: { latitude: 12.2958, longitude: 76.6394, accuracy: 8 }, timestamp: Date.now() };
      };
      const t0 = performance.now();
      const eventId = await sos.triggerSos({ user, travelCardId: 'card-wifi', contacts });
      const rowQueued = await localDb.getSos(eventId);
      createPersistLatenciesMs.push(performance.now() - t0);

      const delivered = await waitUntil(async () => {
        const r = await localDb.getSos(eventId);
        return r && r.status === 'delivered';
      }, 5000);
      const apiDt = performance.now() - t0;
      if (rowQueued && delivered && mock.store.alerts.has(eventId)) {
        wifiOk += 1;
        wifiApiLatenciesMs.push(apiDt);
      }
    }

    dbg('Phase 2 start', { wifiOk });
    await clearState();
    shim.setNet({ isConnected: true, isInternetReachable: true, type: 'cellular', details: { cellularGeneration: '4g' } });
    mock.config.baseLatencyMs = 110;
    mock.config.jitterMs = 120;
    mock.config.coldStartProb = 0.15;
    mock.config.coldStartMs = 450;

    for (let i = 0; i < 15; i++) {
      const gpsWorks = i < 13; // last 2 test permission-off / instant last_known fallback
      shim.locationPermissionGranted = gpsWorks;
      shim.liveFixHandler = async () => {
        await sleep(25);
        return { coords: { latitude: 12.301, longitude: 76.645, accuracy: 14 }, timestamp: Date.now() };
      };
      const t0 = performance.now();
      const eventId = await sos.triggerSos({ user, travelCardId: 'card-mobile', trigger: i % 5 === 0 ? 'fall' : null, contacts });
      createPersistLatenciesMs.push(performance.now() - t0);

      if (i % 5 === 0) mock.config.failOnceEvents.add(eventId);
      let ok = await waitUntil(async () => (await localDb.getSos(eventId))?.status === 'delivered', i % 5 === 0 ? 3200 : 2500);
      if (!ok) {
        await sync.flush({ force: true });
        ok = await waitUntil(async () => (await localDb.getSos(eventId))?.status === 'delivered', 3000);
      }
      if (!ok) {
        await sleep(1500);
        await sync.flush({ force: true });
        ok = await waitUntil(async () => (await localDb.getSos(eventId))?.status === 'delivered', 2000);
      }
      const apiDt = performance.now() - t0;
      if (ok && mock.store.alerts.has(eventId)) {
        mobileOk += 1;
        mobileApiLatenciesMs.push(apiDt);
      }
    }

    dbg('Phase 3 start', { mobileOk });
    await clearState();
    shim.setNet({ isConnected: false, isInternetReachable: false, type: 'none' });
    mock.config.offline = true;
    shim.locationPermissionGranted = false; // offline without GPS wait -> instant last_known fallback

    const sentSmsPayloads = [];
    for (let i = 0; i < 15; i++) {
      const scenario = i < 11 ? 'healthy' : i < 13 ? 'partial' : 'dead_then_recover';
      let callNum = 0;
      shim.smsSendHandler = async (to, body) => {
        callNum += 1;
        await sleep(15 + (i % 3) * 10);
        if (scenario === 'partial' && callNum === 2) {
          const err = new Error('radio busy');
          err.code = 'E_SMS_GENERIC_FAILURE';
          throw err;
        }
        if (scenario === 'dead_then_recover') {
          const err = new Error('no service');
          err.code = i === 13 ? 'E_SMS_NO_SERVICE' : 'E_SMS_RADIO_OFF';
          throw err;
        }
        sentSmsPayloads.push({ to, body });
        return { status: 'sent' };
      };

      const t0 = performance.now();
      const eventId = await sos.triggerSos({ user, travelCardId: 'card-sms', trigger: i % 3 === 0 ? 'voice' : null, contacts });
      createPersistLatenciesMs.push(performance.now() - t0);

      await waitUntil(async () => {
        const r = await localDb.getSos(eventId);
        return r && r.sms_status != null;
      }, 3000);
      const smsDt = performance.now() - t0;
      const row = await localDb.getSos(eventId);

      // Verify SOS1| gateway format on every reachable trial
      const gwMsg = sentSmsPayloads.filter((m) => m.to === '+919999000000' && m.body.includes(eventId)).pop();
      if (gwMsg) {
        smsGatewayTotal += 1;
        const fields = gwMsg.body.split('|');
        if (fields.length === 8 && fields[0] === 'SOS1' && fields[1] === eventId && ['L', 'K', ''].includes(fields[7])) {
          smsGatewaySchemaValid += 1;
        }
      }

      if (scenario === 'healthy' || scenario === 'partial') {
        smsReachableTrials += 1;
        if (row?.sms_status === 'sent' || row?.sms_status === 'partial') {
          smsReachableDelivered += 1;
          smsDispatchLatenciesMs.push(smsDt);
        }
      } else {
        smsOutageTotal += 1;
        // Wait past first-attempt SOS backoff (<= 2500 ms after HTTP failure), then restore cell + internet and flush.
        await sleep(3000);
        mock.config.offline = false;
        shim.setNet({ isConnected: true, isInternetReachable: true, type: 'cellular' });
        await sync.flush({ force: true });
        if (mock.store.alerts.has(eventId)) smsOutageRecoveredAfterSignal += 1;
        mock.config.offline = true;
        shim.setNet({ isConnected: false, isInternetReachable: false, type: 'none' });
      }
    }

    dbg('Phase 4a start', { smsReachableDelivered, smsOutageRecoveredAfterSignal });
    await clearState();
    mock.config.offline = false;
    shim.setNet({ isConnected: true, isInternetReachable: true, type: 'wifi' });
    shim.locationPermissionGranted = false;
    for (let i = 0; i < 10; i++) {
      const eventId = await sos.triggerSos({ user, travelCardId: 'card-dedup', contacts });
      // Pre-insert via simulated SMS gateway webhook before online sync runs
      mock.store.alerts.set(eventId, { id: `gw-${i}`, event_id: eventId, source: 'sms', status: 'open' });
      await sync.flush({ force: true });
      const r = await localDb.getSos(eventId);
      const count = [...mock.store.alerts.values()].filter((a) => a.event_id === eventId).length;
      if (r?.status === 'delivered' && count === 1) dedupVerified += 1;
    }

    dbg('Phase 4b start', { dedupVerified });
    for (let i = 0; i < 5; i++) {
      await clearState();
      shim.closeDb();
      const { stdout: out } = await execFileAsync(
        process.execPath,
        [fileURLToPath(import.meta.url), '--crash-sos-worker', dbPath, mock.url, user.id, 'card-crash-sos'],
        { encoding: 'utf8' }
      );
      const { eventId } = JSON.parse(out.trim().split(/\r?\n/).pop());
      const recScript = `
        import { installRnNodeHooks, getShimState, LOCATIONSHARE_LIB } from ${JSON.stringify(pathToFileURL(path.join(HERE, 'lib', 'rn_node_shim.mjs')).href)};
        import path from 'node:path';
        import { pathToFileURL } from 'node:url';
        installRnNodeHooks();
        const shim = getShimState();
        shim.dbPath = ${JSON.stringify(dbPath)};
        shim.supabaseUrl = ${JSON.stringify(mock.url)};
        shim.setNet({ isConnected: true, isInternetReachable: true, type: 'wifi' });
        const localDb = await import(pathToFileURL(path.join(LOCATIONSHARE_LIB, 'localDb.js')).href);
        const sync = await import(pathToFileURL(path.join(LOCATIONSHARE_LIB, 'sync.js')).href);
        await localDb.recoverStuck();
        await sync.flush({ force: true });
        const row = await localDb.getSos(${JSON.stringify(eventId)});
        console.log(JSON.stringify({ status: row?.status }));
      `;
      const { stdout: recOut } = await execFileAsync(process.execPath, ['--input-type=module', '-e', recScript], { encoding: 'utf8' });
      const { status } = JSON.parse(recOut.trim().split(/\r?\n/).pop());
      if (status === 'delivered' && mock.store.alerts.has(eventId)) crashRecovered += 1;
      shim.reopenDb();
    }

    // Sanity check buildSosText formatting
    const sampleText = sms.buildSosText({
      traveller_name: 'Asha Rao',
      lat: 12.2958,
      lon: 76.6394,
      location_accuracy: 10,
      location_source: 'live',
      observed_at: new Date().toISOString(),
    });
    const textHasMapAndCoords = sampleText.includes('https://maps.google.com/?q=12.295800,76.639400');

    const allOnlineApi = [...wifiApiLatenciesMs, ...mobileApiLatenciesMs];
    return {
      benchmark_type: 'local_sqlite_mock_postgrest_and_emulated_sms',
      local_creation_persist_latency_ms: {
        n: createPersistLatenciesMs.length,
        p50: percentile(createPersistLatenciesMs, 0.5),
        p95: percentile(createPersistLatenciesMs, 0.95),
        max: Math.max(...createPersistLatenciesMs),
      },
      online_api_delivery: {
        wifi_success_rate: wifiOk / 15,
        wifi_p50_ms: percentile(wifiApiLatenciesMs, 0.5),
        wifi_p95_ms: percentile(wifiApiLatenciesMs, 0.95),
        mobile_success_rate: mobileOk / 15,
        mobile_p50_ms: percentile(mobileApiLatenciesMs, 0.5),
        mobile_p95_ms: percentile(mobileApiLatenciesMs, 0.95),
        overall_success_rate: (wifiOk + mobileOk) / 30,
        overall_p50_ms: percentile(allOnlineApi, 0.5),
        overall_p95_ms: percentile(allOnlineApi, 0.95),
      },
      sms_fallback: {
        reachable_trials: smsReachableTrials,
        reachable_success_rate: smsReachableDelivered / Math.max(1, smsReachableTrials),
        emulated_dispatch_latency_ms: {
          p50: percentile(smsDispatchLatenciesMs, 0.5),
          p95: percentile(smsDispatchLatenciesMs, 0.95),
        },
        sos1_gateway_schema_valid: `${smsGatewaySchemaValid}/${smsGatewayTotal}`,
        sms_text_maps_link_valid: textHasMapAndCoords,
        outage_deferred_recovered_on_reconnect: `${smsOutageRecoveredAfterSignal}/${smsOutageTotal}`,
      },
      resilience: {
        dual_channel_dedup_integrity: `${dedupVerified}/10`,
        crash_before_upload_recovery: `${crashRecovered}/5`,
        end_to_end_zero_loss_rate: (wifiOk + mobileOk + smsReachableDelivered + smsOutageRecoveredAfterSignal + dedupVerified + crashRecovered) / 60,
      },
    };
  } finally {
    await mock.close();
    shim.closeDb();
    for (const ext of ['', '-wal', '-shm']) {
      try {
        fs.unlinkSync(dbPath + ext);
      } catch {
        // ignore
      }
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const jsonIdx = args.indexOf('--json-out');
  const jsonOut = jsonIdx >= 0 ? args[jsonIdx + 1] : null;
  const r = await runSosSmsBenchmark();
  console.log('=== SOS & SMS Delivery Benchmark (Real SQLite + Local HTTP + Emulated SMS) ===');
  console.log(
    `Local SOS persist latency (n=${r.local_creation_persist_latency_ms.n}): ` +
      `p50=${r.local_creation_persist_latency_ms.p50.toFixed(1)}ms  p95=${r.local_creation_persist_latency_ms.p95.toFixed(1)}ms`
  );
  console.log(
    `Online SOS API delivery: ${(100 * r.online_api_delivery.overall_success_rate).toFixed(1)}% ` +
      `(Wi-Fi p50=${r.online_api_delivery.wifi_p50_ms.toFixed(1)}ms, Mobile p50=${r.online_api_delivery.mobile_p50_ms.toFixed(1)}ms, ` +
      `Overall p95=${r.online_api_delivery.overall_p95_ms.toFixed(1)}ms)`
  );
  console.log(
    `SMS fallback (reachable): ${(100 * r.sms_fallback.reachable_success_rate).toFixed(1)}% (${r.sms_fallback.reachable_trials} trials)  ` +
      `emulated dispatch p50=${r.sms_fallback.emulated_dispatch_latency_ms.p50.toFixed(1)}ms  SOS1 schema=${r.sms_fallback.sos1_gateway_schema_valid}`
  );
  console.log(
    `Resilience: dedup=${r.resilience.dual_channel_dedup_integrity}  crash_recovery=${r.resilience.crash_before_upload_recovery}  ` +
      `zero_loss=${(100 * r.resilience.end_to_end_zero_loss_rate).toFixed(1)}%`
  );
  if (jsonOut) {
    fs.mkdirSync(path.dirname(path.resolve(jsonOut)), { recursive: true });
    fs.writeFileSync(jsonOut, JSON.stringify(r, null, 2));
  }
}
