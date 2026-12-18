import test from 'node:test';
import assert from 'node:assert/strict';
import { progressAlongRoute, aheadOf, expectedWindow, describeAhead } from '../lib/coverageAheadLogic.js';

// 20 km due east along latitude 12.3
const ROUTE = [[12.3, 76.60], [12.3, 76.69], [12.3, 76.78]];
const OUTLOOK = { segments: [{ state: 'dead', start_m: 8000, end_m: 12000 }] };
const NOW = Date.UTC(2026, 11, 18, 6, 0, 0);

test('progress along the route is metres from the start, and off-route distance is reported', () => {
  const p = progressAlongRoute(ROUTE, 12.3, 76.645);
  assert.ok(Math.abs(p.progressM - 4900) < 150, `got ${p.progressM}`);
  assert.ok(p.offRouteM < 5);
  const off = progressAlongRoute(ROUTE, 12.31, 76.645);
  assert.ok(off.offRouteM > 1000);
  assert.equal(progressAlongRoute([[1, 1]], 1, 1), null);
});

test('warns about a dead stretch ahead within the horizon, with an expected window', () => {
  const a = aheadOf({ outlook: OUTLOOK, polyline: ROUTE, lat: 12.3, lon: 76.645, mode: 'car', nowMs: NOW });
  assert.equal(a.inside, false);
  assert.ok(Math.abs(a.enterM - 3100) < 200 && a.lengthM === 4000);
  assert.ok(a.window.tMax > a.window.tMin && a.window.tMin > NOW);
});

test('inside a stretch: remaining distance and a window measured from now', () => {
  const a = aheadOf({ outlook: OUTLOOK, polyline: ROUTE, lat: 12.3, lon: 76.69 - 0.0, mode: 'walk', nowMs: NOW });
  // 76.69 is about 9.8 km along: inside 8-12 km
  assert.equal(a.inside, true);
  assert.ok(a.remainingM > 1500 && a.remainingM < 2500);
  assert.ok(a.window.tMin >= NOW + (a.remainingM / 1.7) * 1000 - 1000);
});

test('nothing to say when the stretch is beyond the horizon, already passed, or the traveller is off the route', () => {
  assert.equal(aheadOf({ outlook: { segments: [{ state: 'dead', start_m: 19000, end_m: 19500 }] }, polyline: ROUTE, lat: 12.3, lon: 76.60, mode: 'car', nowMs: NOW }), null);
  assert.equal(aheadOf({ outlook: OUTLOOK, polyline: ROUTE, lat: 12.3, lon: 76.76, mode: 'car', nowMs: NOW }), null);
  assert.equal(aheadOf({ outlook: OUTLOOK, polyline: ROUTE, lat: 12.4, lon: 76.645, mode: 'car', nowMs: NOW }), null);
  assert.equal(aheadOf({ outlook: { segments: [] }, polyline: ROUTE, lat: 12.3, lon: 76.6, mode: 'car', nowMs: NOW }), null);
});

test('expected window matches the formula used by the server', () => {
  const w = expectedWindow(0, 12000, 'car');
  assert.equal(Math.round(w.tMin / 1000), Math.round(12000 / 22));
  assert.equal(Math.round(w.tMax / 1000), Math.round(12000 / 4 + 900));
  assert.ok(expectedWindow(0, 12000, 'car', { gamma: 1.6 }).tMax > w.tMax);
  assert.equal(expectedWindow(0, 3000, 'walk').tMax - 3000 / 0.6 * 1000, 25 * 60 * 1000);
});

test('messages name the kind, distance and the window', () => {
  const a = aheadOf({ outlook: OUTLOOK, polyline: ROUTE, lat: 12.3, lon: 76.645, mode: 'car', nowMs: NOW });
  const d = describeAhead(a);
  assert.match(d.title, /No mobile signal ahead in/);
  assert.match(d.body, /back online between/);
  assert.equal(describeAhead(null), null);
});
