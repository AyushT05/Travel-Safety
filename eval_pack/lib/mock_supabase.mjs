// Local HTTP PostgREST server emulating Supabase tables (locations, alerts, device_events)
// with real event_id unique-constraint deduplication, tracking gate checks, and fault injection.
import http from 'node:http';
import crypto from 'node:crypto';

export async function startMockSupabase() {
  const store = {
    locations: new Map(), // event_id -> row (with server received_at)
    alerts: new Map(), // event_id -> row
    device_events: new Map(), // event_id -> row
  };
  const stats = {
    requests: 0,
    locationUpsertBatches: 0,
    locationRowAttempts: 0,
    locationDuplicatesIgnored: 0,
    locationGateRejections: 0,
    alertUpsertCalls: 0,
    alertDuplicatesIgnored: 0,
    deviceEventCalls: 0,
    injectedFailures: 0,
  };
  const config = {
    offline: false,
    baseLatencyMs: 15,
    jitterMs: 10,
    coldStartProb: 0,
    coldStartMs: 0,
    failFirstNRequests: 0,
    failFirstNLocationBatches: 0,
    gateStoppedCards: new Set(),
    failOnceEvents: new Set(),
  };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function sendJson(res, status, payload) {
    const body = JSON.stringify(payload);
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body),
    });
    res.end(body);
  }

  const server = http.createServer(async (req, res) => {
    stats.requests += 1;
    if (config.offline) {
      stats.injectedFailures += 1;
      res.socket?.destroy(new Error('network unreachable'));
      return;
    }

    let rawBody = '';
    for await (const chunk of req) rawBody += chunk;

    let delay = config.baseLatencyMs + Math.random() * config.jitterMs;
    if (config.coldStartProb > 0 && Math.random() < config.coldStartProb) {
      delay += config.coldStartMs;
    }
    if (delay > 0) await sleep(delay);

    if (config.failFirstNRequests > 0) {
      config.failFirstNRequests -= 1;
      stats.injectedFailures += 1;
      return sendJson(res, 503, { code: '503', message: 'transient server unavailable' });
    }

    const u = new URL(req.url, 'http://127.0.0.1');
    const table = u.pathname.replace(/^\/rest\/v1\//, '');
    const prefer = String(req.headers.prefer || '');
    const ignoreDup = prefer.includes('ignore-duplicates');
    const hasConflict = u.searchParams.get('on_conflict') === 'event_id';

    if (req.method === 'GET' && table === 'alerts') {
      const eqEvent = u.searchParams.get('event_id');
      const idVal = eqEvent?.startsWith('eq.') ? eqEvent.slice(3) : null;
      const row = idVal ? store.alerts.get(idVal) : null;
      if (!row) return sendJson(res, 200, null);
      return sendJson(res, 200, { id: row.id, status: row.status });
    }

    if (req.method === 'POST') {
      let parsed;
      try {
        parsed = rawBody ? JSON.parse(rawBody) : [];
      } catch {
        return sendJson(res, 400, { message: 'invalid json' });
      }
      const rows = Array.isArray(parsed) ? parsed : [parsed];

      if (table === 'locations') {
        stats.locationUpsertBatches += 1;
        if (config.failFirstNLocationBatches > 0) {
          config.failFirstNLocationBatches -= 1;
          stats.injectedFailures += 1;
          return sendJson(res, 503, { code: '503', message: 'injected batch failure' });
        }
        for (const r of rows) {
          if (config.gateStoppedCards.has(r.travel_card_id)) {
            stats.locationGateRejections += 1;
            return sendJson(res, 400, { code: '23514', message: 'tracking_stopped: trip is stopped' });
          }
        }
        for (const r of rows) {
          stats.locationRowAttempts += 1;
          if (store.locations.has(r.event_id)) {
            if (hasConflict && ignoreDup) {
              stats.locationDuplicatesIgnored += 1;
              continue;
            }
            return sendJson(res, 409, { code: '23505', message: 'duplicate event_id' });
          }
          store.locations.set(r.event_id, {
            ...r,
            received_at: new Date().toISOString(),
          });
        }
        return sendJson(res, 201, []);
      }

      if (table === 'alerts') {
        stats.alertUpsertCalls += 1;
        for (const r of rows) {
          if (config.failOnceEvents.has(r.event_id)) {
            config.failOnceEvents.delete(r.event_id);
            stats.injectedFailures += 1;
            return sendJson(res, 504, { code: '504', message: 'injected alert timeout' });
          }
          if (store.alerts.has(r.event_id)) {
            if (hasConflict && ignoreDup) {
              stats.alertDuplicatesIgnored += 1;
              continue;
            }
            return sendJson(res, 409, { code: '23505', message: 'duplicate event_id' });
          }
          store.alerts.set(r.event_id, {
            id: crypto.randomUUID(),
            status: 'open',
            created_at: new Date().toISOString(),
            ...r,
          });
        }
        return sendJson(res, 201, []);
      }

      if (table === 'device_events') {
        stats.deviceEventCalls += 1;
        for (const r of rows) {
          if (!store.device_events.has(r.event_id)) {
            store.device_events.set(r.event_id, { ...r, received_at: new Date().toISOString() });
          }
        }
        return sendJson(res, 201, []);
      }
    }

    return sendJson(res, 404, { message: 'not found' });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  return {
    url: `http://127.0.0.1:${port}`,
    store,
    stats,
    config,
    reset() {
      store.locations.clear();
      store.alerts.clear();
      store.device_events.clear();
      Object.keys(stats).forEach((k) => {
        stats[k] = 0;
      });
      config.offline = false;
      config.failFirstNRequests = 0;
      config.failFirstNLocationBatches = 0;
      config.gateStoppedCards.clear();
      config.failOnceEvents.clear();
    },
    close() {
      server.closeAllConnections?.();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
