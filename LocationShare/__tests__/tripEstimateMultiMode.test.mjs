import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateTrip, estimateMultiModeTrip, legMoving, MODES } from '../lib/tripEstimate.js';

const MYS_BLR = { from: 'Mysuru', to: 'Bengaluru', roadKm: 150, roadMin: 170, straightKm: 128 };

test('single-mode estimateTrip is unchanged', () => {
  const r = estimateTrip({ mode: 'car', legs: [MYS_BLR], departureTime: '06:00' });
  assert.equal(r.mode, 'car');
  assert.ok(r.total_min > 0);
});

test('multi-mode sums each leg under its own mode and reports the modes used', () => {
  const legs = [
    { from: 'A', to: 'B', roadKm: 150, roadMin: 170, straightKm: 128, mode: 'car' },
    { from: 'B', to: 'C', straightKm: 1400, roadKm: 1900, roadMin: 1900, mode: 'flight' },
  ];
  const r = estimateMultiModeTrip({ legs, departureTime: '06:00' });
  assert.equal(r.mode, 'mixed');
  assert.deepEqual(r.modes, ['car', 'flight']);
  assert.equal(r.moving_min, legMoving('car', legs[0]).movingMin + legMoving('flight', legs[1]).movingMin);
  assert.equal(r.legs[0].mode, 'car');
  assert.equal(r.legs[1].mode, 'flight');
  // boarding/exit buffer comes from the first and last legs' modes (set out once, arrive once)
  assert.equal(r.buffer_min, MODES.car.preMin + MODES.flight.postMin);
});

test('all non-stopping modes (train + flight) plan no en-route breaks', () => {
  const r = estimateMultiModeTrip({ legs: [
    { straightKm: 500, mode: 'train' }, { straightKm: 1400, mode: 'flight' },
  ], departureTime: '09:00' });
  assert.equal(r.break_min, 0);
});

test('a long road leg still plans meal/rest breaks', () => {
  const r = estimateMultiModeTrip({ legs: [{ roadKm: 600, roadMin: 650, mode: 'car' }], departureTime: '06:00' });
  assert.ok(r.break_min > 0);
});

test('no known legs => null; unknown mode leg is skipped, not fatal', () => {
  assert.equal(estimateMultiModeTrip({ legs: [{ from: 'x', to: 'y', mode: 'car' }] }), null); // no distance
  const r = estimateMultiModeTrip({ legs: [
    { roadKm: 100, roadMin: 90, mode: 'hovercraft' },
    { roadKm: 100, roadMin: 90, mode: 'car' },
  ], departureTime: '06:00' });
  assert.equal(r.legs[0].moving_min, null);     // unknown mode contributes nothing
  assert.equal(r.legs[1].mode, 'car');
  assert.deepEqual(r.modes, ['car']);           // only real modes listed
  assert.ok(r.moving_min > 0);
});
