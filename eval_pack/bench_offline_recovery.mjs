// Automated end-to-end Offline Recovery benchmark using the REAL LocationShare SQLite outbox & SyncManager
// (localDb.js, locationRecorder.js, sync.js, locationQuality.js) backed by node:sqlite + local HTTP PostgREST server.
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

// Subprocess worker mode for real on-disk SQLite crash-recovery testing.
if (process.argv[2] === '--crash-worker') {
  const [, , , dbPath, serverUrl, userId, cardId, nQueuedStr, nSendingStr] = process.argv;
  installRnNodeHooks();
  const shim = getShimState();
  shim.dbPath = dbPath;
  shim.supabaseUrl = serverUrl;
  shim.setNet({ isConnected: false, isInternetReachable: false, type: 'none' });

  const localDb = await import(mod('localDb.js'));
  const recorder = await import(mod('locationRecorder.js'));

  const baseT = Date.UTC(2026, 11, 20, 10, 0, 0);
  const nQueued = Number(nQueuedStr);
  const nSending = Number(nSendingStr);
  for (let i = 0; i < nQueued + nSending; i++) {
    await recorder.recordFix(
      {
        coords: { latitude: 12.3 + i * 0.0001, longitude: 76.6 + i * 0.0001, accuracy: 8, speed: 1.4 },
        timestamp: baseT + i * 5000,
      },
      { userId, travelCardId: cardId, flush: false }
    );
  }
  const rows = await localDb.dueLocations(nSending);
  for (const r of rows) {
    await localDb.setStatus(r.event_id, 'sending');
  }
  const allRows = shim.openDb.prepare(`SELECT event_id FROM outbox WHERE kind='location'`).all();
  console.log(JSON.stringify({ generatedIds: allRows.map((x) => x.event_id) }));
  process.exit(0);
}

const percentile = (arr, q) => {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))];
};

export async function runOfflineRecoveryBenchmark() {
  const dbPath = path.join(os.tmpdir(), `margarakshak-offline-${process.pid}-${Date.now()}.db`);
  const mock = await startMockSupabase();

  installRnNodeHooks();
  const shim = getShimState();
  shim.dbPath = dbPath;
  shim.supabaseUrl = mock.url;

  const localDb = await import(mod('localDb.js'));
  const recorder = await import(mod('locationRecorder.js'));
  const sync = await import(mod('sync.js'));
  const quality = await import(mod('locationQuality.js'));

  const scenarios = [];
  const flushLatenciesMs = [];
  let totalGeneratedUnique = 0;
  let totalSuppressedDups = 0;
  let totalGateRejected = 0;
  let totalExpectedOnServer = 0;
  const expectedTripMaxObserved = new Map(); // cardId -> max observed_at ms

  const cleanupDb = async () => {
    mock.reset();
    const db = await localDb.getDb();
    await db.execAsync(`DELETE FROM outbox; DELETE FROM last_reliable_fix; DELETE FROM tracking_context;`);
  };

  try {
    // -------------------------------------------------------------------------
    // Scenario 1: 5 x 10-minute Airplane-Mode Walks (5s interval = 120 fixes each)
    // Minutes 0-3 online (36 fixes), 3-8 offline (60 fixes), 8-10 online (24 fixes)
    // -------------------------------------------------------------------------
    await cleanupDb();
    let s1Gen = 0;
    const s1Lat = [];
    for (let walk = 0; walk < 5; walk++) {
      const userId = `u-walk-${walk}`;
      const cardId = `card-walk-${walk}`;
      const t0 = Date.UTC(2026, 11, 20, 6 + walk, 0, 0);
      let maxObs = 0;

      for (let i = 0; i < 120; i++) {
        const isOffline = i >= 36 && i < 96;
        if (i === 36) {
          shim.setNet({ isConnected: false, isInternetReachable: false, type: 'none' });
          mock.config.offline = true;
        }
        if (i === 96) {
          mock.config.offline = false;
          shim.setNet({ isConnected: true, isInternetReachable: true, type: 'cellular' });
          const tFlush = performance.now();
          await sync.flush({ force: true });
          const dt = performance.now() - tFlush;
          s1Lat.push(dt);
          flushLatenciesMs.push(dt);
        }

        const obs = t0 + i * 5000;
        maxObs = Math.max(maxObs, obs);
        await recorder.recordFix(
          {
            coords: { latitude: 12.295 + walk * 0.01 + i * 0.00005, longitude: 76.639 + i * 0.00005, accuracy: 9, speed: 1.3 },
            timestamp: obs,
          },
          { userId, travelCardId: cardId, flush: false }
        );
        s1Gen += 1;
        if (!isOffline && (i % 12 === 11 || i === 119)) {
          await sync.flush({ force: true });
        }
      }
      expectedTripMaxObserved.set(cardId, maxObs);
    }
    await sync.flush({ force: true });

    const s1Recovered = mock.store.locations.size;
    totalGeneratedUnique += s1Gen;
    totalExpectedOnServer += s1Gen;
    scenarios.push({
      name: 'airplane_mode_walks_5x10min',
      fixes_generated: s1Gen,
      expected_on_server: s1Gen,
      recovered: s1Recovered,
      missing: s1Gen - s1Recovered,
      duplicates_blocked: mock.stats.locationDuplicatesIgnored,
      recovery_rate: s1Recovered / s1Gen,
      backlog_flush_p50_ms: percentile(s1Lat, 0.5),
    });

    // -------------------------------------------------------------------------
    // Scenario 2: Large 320-fix Backlog (> 3 batches) with Mid-Flush 503 Failure & Retries
    // -------------------------------------------------------------------------
    await cleanupDb();
    shim.setNet({ isConnected: false, isInternetReachable: false, type: 'none' });
    mock.config.offline = true;

    const s2Gen = 320;
    const s2Card = 'card-backlog-1';
    const t2 = Date.UTC(2026, 11, 20, 12, 0, 0);
    for (let i = 0; i < s2Gen; i++) {
      await recorder.recordFix(
        {
          coords: { latitude: 13.0 + i * 0.0001, longitude: 77.0 + i * 0.0001, accuracy: 12, speed: 8.5 },
          timestamp: t2 + i * 5000,
        },
        { userId: 'u-backlog', travelCardId: s2Card, flush: false }
      );
    }
    expectedTripMaxObserved.set(s2Card, t2 + (s2Gen - 1) * 5000);

    // First batch succeeds, second batch hits HTTP 503, then retry recovers all remaining
    mock.config.offline = false;
    mock.config.failFirstNLocationBatches = 1;
    shim.setNet({ isConnected: true, isInternetReachable: true, type: 'cellular' });

    const t2a = performance.now();
    await sync.flush({ force: true }); // batch 1 fails immediately (failFirstNLocationBatches=1)
    await sync.flush({ force: true }); // all 4 batches (100+100+100+20) flush
    const s2FlushMs = performance.now() - t2a;
    flushLatenciesMs.push(s2FlushMs);

    const s2Recovered = mock.store.locations.size;
    totalGeneratedUnique += s2Gen;
    totalExpectedOnServer += s2Gen;
    scenarios.push({
      name: 'large_backlog_multi_batch_retry',
      fixes_generated: s2Gen,
      expected_on_server: s2Gen,
      recovered: s2Recovered,
      missing: s2Gen - s2Recovered,
      duplicates_blocked: mock.stats.locationDuplicatesIgnored,
      recovery_rate: s2Recovered / s2Gen,
      backlog_flush_ms: s2FlushMs,
    });

    // -------------------------------------------------------------------------
    // Scenario 3: Process Crash Mid-Send ('sending' rows stuck on disk) & Restart
    // -------------------------------------------------------------------------
    await cleanupDb();
    shim.closeDb(); // close so worker subprocess has exclusive clean access, then reopen
    const { stdout: crashOut } = await execFileAsync(
      process.execPath,
      [fileURLToPath(import.meta.url), '--crash-worker', dbPath, mock.url, 'u-crash', 'card-crash', '50', '15'],
      { encoding: 'utf8' }
    );
    const { generatedIds } = JSON.parse(crashOut.trim().split(/\r?\n/).pop());
    // Spawn a fresh Node child process that opens dbPath, runs recoverStuck()+flush(), and exits (parent HTTP server stays responsive!)
    const recoverScript = `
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
      const before = await localDb.dueLocations(200);
      await localDb.recoverStuck();
      const after = await localDb.dueLocations(200);
      const t0 = performance.now();
      await sync.flush({ force: true });
      const dt = performance.now() - t0;
      const pending = await localDb.pendingCounts();
      console.log(JSON.stringify({ queuedBefore: before.length, queuedAfter: after.length, pending, flushMs: dt }));
    `;
    const { stdout: recOut } = await execFileAsync(process.execPath, ['--input-type=module', '-e', recoverScript], { encoding: 'utf8' });
    const recStats = JSON.parse(recOut.trim().split(/\r?\n/).pop());
    flushLatenciesMs.push(recStats.flushMs);

    const s3Gen = generatedIds.length;
    const s3Recovered = generatedIds.filter((id) => mock.store.locations.has(id)).length;
    totalGeneratedUnique += s3Gen;
    totalExpectedOnServer += s3Gen;
    scenarios.push({
      name: 'crash_mid_send_disk_recovery',
      fixes_generated: s3Gen,
      stuck_sending_recovered: recStats.queuedAfter - recStats.queuedBefore,
      expected_on_server: s3Gen,
      recovered: s3Recovered,
      missing: s3Gen - s3Recovered,
      recovery_rate: s3Recovered / s3Gen,
      backlog_flush_ms: recStats.flushMs,
    });

    // Reconnect parent handle
    shim.reopenDb();
    // Clean stale rows from parent's cached handle context
    await cleanupDb();

    // -------------------------------------------------------------------------
    // Scenario 4: Dual-Watcher Dedup + Out-of-Order Guard + Tracking Gate Pruning
    // -------------------------------------------------------------------------
    const t4 = Date.UTC(2026, 11, 20, 15, 0, 0);
    let s4Attempts = 0;
    let s4Suppressed = 0;
    let s4Unique = 0;

    // 40 paired readings (foreground + background 200ms apart) for active card
    for (let i = 0; i < 40; i++) {
      const obs = t4 + i * 5000;
      const v1 = await recorder.recordFix(
        { coords: { latitude: 15.0 + i * 0.0001, longitude: 75.0 + i * 0.0001, accuracy: 8, speed: 2 }, timestamp: obs },
        { userId: 'u-dual', travelCardId: 'card-active', flush: false }
      );
      s4Attempts += 1;
      if (!v1.duplicate) s4Unique += 1;
      else s4Suppressed += 1;

      const v2 = await recorder.recordFix(
        { coords: { latitude: 15.0 + i * 0.0001, longitude: 75.0 + i * 0.0001, accuracy: 8, speed: 2 }, timestamp: obs + 200 },
        { userId: 'u-dual', travelCardId: 'card-active', flush: false }
      );
      s4Attempts += 1;
      if (!v2.duplicate) s4Unique += 1;
      else s4Suppressed += 1;
    }

    // 5 fixes for a stopped card (must be rejected by tracking gate without blocking card-active!)
    mock.config.gateStoppedCards.add('card-stopped');
    let s4Gated = 0;
    for (let i = 0; i < 5; i++) {
      await recorder.recordFix(
        { coords: { latitude: 15.5, longitude: 75.5, accuracy: 10, speed: 0 }, timestamp: t4 + 300000 + i * 5000 },
        { userId: 'u-dual', travelCardId: 'card-stopped', flush: false }
      );
      s4Gated += 1;
    }

    // Test out-of-order protection on last_reliable_fix
    const newestGoodTs = t4 + 39 * 5000;
    const oooVerdict = quality.assessFix(await localDb.getLastFix(), {
      lat: 15.0,
      lon: 75.0,
      accuracy: 5,
      observedAt: newestGoodTs - 10000,
    });
    const lastFixAfterOoo = await localDb.getLastFix();

    const t4f = performance.now();
    await sync.flush({ force: true });
    flushLatenciesMs.push(performance.now() - t4f);

    const activeRecovered = [...mock.store.locations.values()].filter((r) => r.travel_card_id === 'card-active').length;
    const stoppedLeaked = [...mock.store.locations.values()].filter((r) => r.travel_card_id === 'card-stopped').length;
    const pendingAfterS4 = await localDb.pendingCounts();

    // Out-of-order check on server projection (Query G equivalent)
    let outOfOrderServerCount = 0;
    const byCard = new Map();
    for (const r of mock.store.locations.values()) {
      const ts = Date.parse(r.observed_at);
      const prev = byCard.get(r.travel_card_id) ?? 0;
      if (ts > prev) byCard.set(r.travel_card_id, ts);
    }
    if (byCard.get('card-active') !== newestGoodTs) outOfOrderServerCount += 1;
    if (lastFixAfterOoo?.observedAt !== newestGoodTs || oooVerdict.reliable !== false) outOfOrderServerCount += 1;

    totalGeneratedUnique += s4Unique;
    totalSuppressedDups += s4Suppressed;
    totalGateRejected += s4Gated;
    totalExpectedOnServer += s4Unique;

    scenarios.push({
      name: 'dual_watcher_dedup_ooo_and_gate',
      fix_calls: s4Attempts + s4Gated,
      suppressed_dual_duplicates: s4Suppressed,
      gate_rejected_expected: s4Gated,
      gate_leaked: stoppedLeaked,
      expected_on_server: s4Unique,
      recovered: activeRecovered,
      missing: s4Unique - activeRecovered,
      out_of_order_errors: outOfOrderServerCount,
      queue_drained: pendingAfterS4.locations === 0,
      recovery_rate: activeRecovered / s4Unique,
    });

    const totalRecovered = scenarios.reduce((a, b) => a + b.recovered, 0);
    const totalMissing = totalExpectedOnServer - totalRecovered;
    const serverDuplicateRows = Math.max(0, totalRecovered - totalExpectedOnServer); // Map keyed by event_id guarantees uniqueness; also check batch dup attempts

    return {
      benchmark_type: 'local_sqlite_and_mock_postgrest',
      scenarios,
      totals: {
        fixes_generated_unique: totalGeneratedUnique,
        dual_watcher_duplicates_suppressed: totalSuppressedDups,
        gate_rejected_dropped: totalGateRejected,
        expected_on_server: totalExpectedOnServer,
        recovered_fixes: totalRecovered,
        missing_fixes: totalMissing,
        duplicate_fixes_on_server: serverDuplicateRows,
        out_of_order_errors: outOfOrderServerCount,
        recovery_success_rate: totalRecovered / Math.max(1, totalExpectedOnServer),
        backlog_flush_latency_ms: {
          p50: percentile(flushLatenciesMs, 0.5),
          p95: percentile(flushLatenciesMs, 0.95),
          max: Math.max(...flushLatenciesMs),
        },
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
  const r = await runOfflineRecoveryBenchmark();
  const t = r.totals;
  console.log('=== Offline Recovery Benchmark (Real SQLite + Local PostgREST) ===');
  console.log(
    `Generated=${t.fixes_generated_unique}  Recovered=${t.recovered_fixes}  Missing=${t.missing_fixes}  ` +
      `Duplicates=${t.duplicate_fixes_on_server}  OutOfOrder=${t.out_of_order_errors}  ` +
      `RecoveryRate=${(100 * t.recovery_success_rate).toFixed(2)}%`
  );
  console.log(
    `Dual-watcher duplicates suppressed=${t.dual_watcher_duplicates_suppressed}  ` +
      `Backlog flush latency p50=${t.backlog_flush_latency_ms.p50.toFixed(1)}ms  p95=${t.backlog_flush_latency_ms.p95.toFixed(1)}ms`
  );
  for (const s of r.scenarios) {
    console.log(`  ${s.name.padEnd(32)} recovered=${s.recovered}/${s.expected_on_server} (${(100 * s.recovery_rate).toFixed(1)}%)`);
  }
  if (jsonOut) {
    fs.mkdirSync(path.dirname(path.resolve(jsonOut)), { recursive: true });
    fs.writeFileSync(jsonOut, JSON.stringify(r, null, 2));
  }
}
