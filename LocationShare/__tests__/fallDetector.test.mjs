import test from 'node:test';
import assert from 'node:assert/strict';
import { FallDetector } from '../lib/fallDetector.js';

const HZ = 50, DT = 1000 / HZ;
// Builds a trace: list of [durationMs, fn(i) -> [x,y,z]] and runs it through a detector; returns first candidate.
function run(segments, { speed = null, det = new FallDetector() } = {}) {
  let t = 1_000_000, hit = null;
  for (const [ms, gen] of segments) {
    for (let i = 0; i < Math.round(ms / DT); i++) {
      const [x, y, z] = gen(i);
      const c = det.feed(x, y, z, t, speed);
      if (c && !hit) hit = c;
      t += DT;
    }
  }
  return hit;
}
const still = () => [0.01, 0.02, 1.0];
const freefall = () => [0.05, 0.05, 0.1];
const impact = (g) => () => [0.5, 0.5, g];
const walking = (i) => [0.2 * Math.sin(i / 4), 0.3 * Math.cos(i / 4), 1 + 0.4 * Math.sin(i / 4)];

test('free-fall, impact, then lying still => candidate', () => {
  const c = run([[2000, walking], [100, freefall], [60, impact(4)], [1500, () => [0.3, 0.2, 1.1]], [9000, still]]);
  assert.ok(c); assert.equal(c.freefall, true); assert.ok(c.peakG >= 3.9);
});

test('a very hard impact without a seen free-fall still counts (phone in a pocket)', () => {
  const c = run([[2000, walking], [40, impact(5.2)], [1500, () => [0.2, 0.2, 1.05]], [9000, still]]);
  assert.ok(c); assert.equal(c.freefall, false);
});

test('normal walking never triggers', () => {
  assert.equal(run([[60000, walking]]), null);
});

test('putting the phone down on a table (spike, no free-fall) does not trigger', () => {
  assert.equal(run([[2000, walking], [40, impact(2.9)], [12000, still]]), null);
});

test('dropping the phone and picking it up again (movement resumes) does not trigger', () => {
  const shaky = (i) => [0.6 * Math.sin(i / 2), 0.5 * Math.cos(i / 2), 1 + 0.7 * Math.sin(i / 3)];
  assert.equal(run([[100, freefall], [60, impact(4)], [1500, still], [6000, shaky], [3000, still]]), null);
});

test('the person gets up after the fall within a few seconds (movement) does not trigger', () => {
  const shaky = (i) => [0.7 * Math.sin(i / 2), 0.6 * Math.cos(i / 2), 1 + 0.6 * Math.sin(i / 3)];
  assert.equal(run([[100, freefall], [60, impact(4)], [1500, still], [4000, shaky], [8000, still]]), null);
});

test('in a vehicle (GPS speed above the gate) is ignored', () => {
  assert.equal(run([[100, freefall], [60, impact(4)], [9000, still]], { speed: 14 }), null);
});

test('cooldown: one candidate, not a stream of them', () => {
  const det = new FallDetector();
  let n = 0, t = 5_000_000;
  const push = (ms, gen) => { for (let i = 0; i < Math.round(ms / DT); i++) { const [x, y, z] = gen(i); if (det.feed(x, y, z, t, null)) n++; t += DT; } };
  push(100, freefall); push(60, impact(4)); push(1500, still); push(9000, still);
  push(100, freefall); push(60, impact(4)); push(1500, still); push(9000, still);   // second one inside the 60 s cooldown
  assert.equal(n, 1);
});
