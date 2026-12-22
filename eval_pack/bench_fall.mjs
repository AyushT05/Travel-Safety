// Automated quantitative kinematic benchmark for LocationShare/lib/fallDetector.js
// Generates multi-seed 50 Hz synthetic accelerometer traces across fall & ADL archetypes.
// NOTE: Synthetic kinematic benchmark (validates detector sensitivity/specificity/latency under controlled waveforms;
// real crash-mat / ADL phone CSVs should still be evaluated with eval_pack/04_fall_eval.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..');
const DETECTOR_PATH = path.join(REPO_ROOT, 'LocationShare', 'lib', 'fallDetector.js');
const { FallDetector } = await import(pathToFileURL(DETECTOR_PATH).href);

const HZ = 50;
const DT = 1000 / HZ;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randRange(rng, lo, hi) {
  return lo + (hi - lo) * rng();
}

function gauss(rng, std = 1) {
  const u1 = Math.max(1e-9, rng());
  const u2 = rng();
  return std * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

// Convert target magnitude |a| along random unit direction + sensor noise
function vecWithMag(rng, mag, noiseStd = 0.015) {
  const theta = rng() * Math.PI * 2;
  const phi = Math.acos(2 * rng() - 1);
  return [
    mag * Math.sin(phi) * Math.cos(theta) + gauss(rng, noiseStd),
    mag * Math.sin(phi) * Math.sin(theta) + gauss(rng, noiseStd),
    mag * Math.cos(phi) + gauss(rng, noiseStd),
  ];
}

function pushPhase(samples, rng, ms, magFn, speedFn = () => null, noiseStd = 0.02) {
  const n = Math.max(1, Math.round(ms / DT));
  for (let i = 0; i < n; i++) {
    const mag = Math.max(0.02, magFn(i, n));
    const [x, y, z] = vecWithMag(rng, mag, noiseStd);
    samples.push([x, y, z, speedFn(i, n)]);
  }
}

function buildFallCases(nPerType = 20) {
  const cases = [];

  // 1. Free-fall + impact + short settle + stillness (forward/backward/sideways falls)
  for (let i = 0; i < nPerType; i++) {
    const rng = mulberry32(1000 + i);
    const s = [];
    pushPhase(s, rng, 2500, (k) => 1.0 + 0.35 * Math.sin(k / 3.5)); // walking before fall
    pushPhase(s, rng, randRange(rng, 90, 260), () => randRange(rng, 0.12, 0.38)); // free-fall
    const impactIdx = s.length;
    const peakG = randRange(rng, 3.1, 6.2);
    pushPhase(s, rng, 60, (k) => (k === 1 ? peakG : randRange(rng, 2.0, peakG * 0.75)));
    pushPhase(s, rng, randRange(rng, 700, 1400), () => randRange(rng, 0.8, 1.35)); // bounce/settle
    pushPhase(s, rng, 8500, () => 1.0, () => null, 0.025); // lying still
    cases.push({ kind: 'fall_freefall_still', isFall: true, impactIdx, samples: s });
  }

  // 2. Pocket / coarse sampling hard impact without observable free-fall
  for (let i = 0; i < nPerType; i++) {
    const rng = mulberry32(2000 + i);
    const s = [];
    pushPhase(s, rng, 2500, (k) => 1.05 + 0.4 * Math.sin(k / 3.2));
    const impactIdx = s.length;
    const peakG = randRange(rng, 4.7, 7.4);
    pushPhase(s, rng, 40, () => peakG);
    pushPhase(s, rng, randRange(rng, 600, 1200), () => randRange(rng, 0.85, 1.35));
    pushPhase(s, rng, 8500, () => 1.0, () => null, 0.025);
    cases.push({ kind: 'fall_pocket_hard_impact', isFall: true, impactIdx, samples: s });
  }

  // 3. Stumble / fall from sitting height (brief free-fall 50-100ms, moderate impact 2.95-4.3g)
  for (let i = 0; i < nPerType; i++) {
    const rng = mulberry32(3000 + i);
    const s = [];
    pushPhase(s, rng, 1500, () => 1.0, () => null, 0.03);
    pushPhase(s, rng, randRange(rng, 55, 105), () => randRange(rng, 0.18, 0.40));
    const impactIdx = s.length;
    const peakG = randRange(rng, 2.95, 4.3);
    pushPhase(s, rng, 60, (k) => (k === 1 ? peakG : peakG * 0.7));
    pushPhase(s, rng, 1200, () => randRange(rng, 0.88, 1.25));
    pushPhase(s, rng, 8500, () => 1.0, () => null, 0.025);
    cases.push({ kind: 'fall_stumble_sit', isFall: true, impactIdx, samples: s });
  }

  // 4. Slow-settling fall (person rolls/moans for 2-3.5s before lying motionless within 25s window)
  for (let i = 0; i < nPerType; i++) {
    const rng = mulberry32(4000 + i);
    const s = [];
    pushPhase(s, rng, 2000, (k) => 1.0 + 0.3 * Math.sin(k / 4));
    pushPhase(s, rng, randRange(rng, 100, 200), () => randRange(rng, 0.15, 0.36));
    const impactIdx = s.length;
    pushPhase(s, rng, 60, () => randRange(rng, 3.4, 5.8));
    pushPhase(s, rng, randRange(rng, 2000, 3800), (k) => 1.0 + 0.22 * Math.sin(k / 5)); // mild roll < moveBandG=0.30
    pushPhase(s, rng, 8000, () => 1.0, () => null, 0.025);
    cases.push({ kind: 'fall_delayed_settle', isFall: true, impactIdx, samples: s });
  }

  return cases;
}

function buildAdlCases(nPerType = 20) {
  const cases = [];

  // 1. Normal walking (30s)
  for (let i = 0; i < nPerType; i++) {
    const rng = mulberry32(5000 + i);
    const s = [];
    const amp = randRange(rng, 0.25, 0.65);
    const freq = randRange(rng, 3.0, 4.5);
    pushPhase(s, rng, 30000, (k) => 1.0 + amp * Math.sin(k / freq), () => 1.3);
    cases.push({ kind: 'adl_walking', isFall: false, samples: s });
  }

  // 2. Running / jogging (30s, spikes up to 3.2g)
  for (let i = 0; i < nPerType; i++) {
    const rng = mulberry32(6000 + i);
    const s = [];
    const amp = randRange(rng, 0.9, 1.9);
    pushPhase(s, rng, 30000, (k) => 1.0 + amp * Math.sin(k / 2.2), () => 3.2);
    cases.push({ kind: 'adl_running', isFall: false, samples: s });
  }

  // 3. Stairs ascent/descent (20s)
  for (let i = 0; i < nPerType; i++) {
    const rng = mulberry32(7000 + i);
    const s = [];
    pushPhase(s, rng, 20000, (k) => (k % 18 === 0 ? randRange(rng, 2.0, 2.9) : 1.0 + 0.45 * Math.sin(k / 3)), () => 0.9);
    cases.push({ kind: 'adl_stairs', isFall: false, samples: s });
  }

  // 4. Hard sit into chair (spike 2.5-4.0g, no free-fall, then still)
  for (let i = 0; i < nPerType; i++) {
    const rng = mulberry32(8000 + i);
    const s = [];
    pushPhase(s, rng, 2000, (k) => 1.0 + 0.3 * Math.sin(k / 4));
    pushPhase(s, rng, 40, () => randRange(rng, 2.5, 4.1));
    pushPhase(s, rng, 11000, () => 1.0, () => 0);
    cases.push({ kind: 'adl_sit_hard', isFall: false, samples: s });
  }

  // 5. Phone placed/slapped onto table (no free-fall, spike 2.8-4.2g -> still)
  for (let i = 0; i < nPerType; i++) {
    const rng = mulberry32(9000 + i);
    const s = [];
    pushPhase(s, rng, 1500, (k) => 1.0 + 0.25 * Math.sin(k / 4));
    pushPhase(s, rng, 40, () => randRange(rng, 2.8, 4.2));
    pushPhase(s, rng, 11000, () => 1.0, () => 0);
    cases.push({ kind: 'adl_table_place', isFall: false, samples: s });
  }

  // 6. Phone dropped from hand & picked back up (free-fall + impact, then pickup motion > 0.35g)
  for (let i = 0; i < nPerType; i++) {
    const rng = mulberry32(10000 + i);
    const s = [];
    pushPhase(s, rng, 1500, (k) => 1.0 + 0.2 * Math.sin(k / 4));
    pushPhase(s, rng, randRange(rng, 100, 200), () => randRange(rng, 0.12, 0.35));
    pushPhase(s, rng, 60, () => randRange(rng, 3.5, 5.8));
    pushPhase(s, rng, 1500, () => 1.0);
    pushPhase(s, rng, 4500, (k) => 1.0 + 0.65 * Math.sin(k / 2.5)); // picked up
    pushPhase(s, rng, 4000, () => 1.0);
    cases.push({ kind: 'adl_drop_pickup', isFall: false, samples: s });
  }

  // 7. Stumble/fall followed by getting straight back up (recovers within 2-4s)
  for (let i = 0; i < nPerType; i++) {
    const rng = mulberry32(11000 + i);
    const s = [];
    pushPhase(s, rng, 1500, (k) => 1.0 + 0.3 * Math.sin(k / 4));
    pushPhase(s, rng, 120, () => randRange(rng, 0.15, 0.35));
    pushPhase(s, rng, 60, () => randRange(rng, 3.5, 5.5));
    pushPhase(s, rng, 1600, () => 1.05);
    pushPhase(s, rng, 6000, (k) => 1.0 + 0.6 * Math.sin(k / 2.5)); // stood up and walking
    cases.push({ kind: 'adl_quick_recovery', isFall: false, samples: s });
  }

  // 8. Vehicle ride over speed bump/pothole (GPS speed > 5 m/s)
  for (let i = 0; i < nPerType; i++) {
    const rng = mulberry32(12000 + i);
    const s = [];
    const spd = randRange(rng, 8.0, 24.0);
    pushPhase(s, rng, 2000, () => 1.0, () => spd, 0.04);
    pushPhase(s, rng, 100, () => randRange(rng, 0.15, 0.38), () => spd);
    pushPhase(s, rng, 60, () => randRange(rng, 4.0, 6.2), () => spd);
    pushPhase(s, rng, 10000, () => 1.0, () => spd, 0.02);
    cases.push({ kind: 'adl_vehicle_pothole', isFall: false, samples: s });
  }

  return cases;
}

const percentile = (sorted, q) => {
  if (!sorted.length) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))));
  return sorted[idx];
};

export function runFallBenchmark({ nPerType = 25 } = {}) {
  const all = [...buildFallCases(nPerType), ...buildAdlCases(nPerType)];
  const byKind = {};
  let tp = 0, fn = 0, fp = 0, tn = 0;
  const latenciesS = [];

  for (const c of all) {
    const det = new FallDetector();
    let t = 1_700_000_000_000;
    let hit = null;
    let peakIdx = 0;
    let peakMag = 0;

    for (let i = 0; i < c.samples.length; i++) {
      const [x, y, z, spd] = c.samples[i];
      const mag = Math.hypot(x, y, z);
      if (mag > peakMag) {
        peakMag = mag;
        peakIdx = i;
      }
      const cand = det.feed(x, y, z, t, spd);
      if (cand && !hit) hit = { ...cand, t, idx: i };
      t += DT;
    }

    const bucket = (byKind[c.kind] ||= { kind: c.kind, isFall: c.isFall, n: 0, detected: 0, latenciesS: [] });
    bucket.n += 1;
    if (c.isFall) {
      if (hit) {
        tp += 1;
        bucket.detected += 1;
        const refIdx = c.impactIdx ?? peakIdx;
        const latS = Math.max(0, ((hit.idx - refIdx) * DT) / 1000);
        latenciesS.push(latS);
        bucket.latenciesS.push(latS);
      } else {
        fn += 1;
      }
    } else {
      if (hit) {
        fp += 1;
        bucket.detected += 1;
      } else {
        tn += 1;
      }
    }
  }

  const sens = tp / Math.max(1, tp + fn);
  const spec = tn / Math.max(1, tn + fp);
  const prec = tp / Math.max(1, tp + fp);
  const f1 = prec + sens > 0 ? (2 * prec * sens) / (prec + sens) : 0;
  const sortedLat = [...latenciesS].sort((a, b) => a - b);

  return {
    benchmark_type: 'synthetic_kinematic',
    sample_rate_hz: HZ,
    falls_total: tp + fn,
    adl_total: tn + fp,
    tp,
    fn,
    fp,
    tn,
    sensitivity: sens,
    specificity: spec,
    precision: prec,
    f1,
    false_alarm_rate: fp / Math.max(1, tn + fp),
    latency_s: {
      min: sortedLat[0] ?? null,
      mean: sortedLat.length ? sortedLat.reduce((a, b) => a + b, 0) / sortedLat.length : null,
      p50: percentile(sortedLat, 0.5),
      p95: percentile(sortedLat, 0.95),
      max: sortedLat[sortedLat.length - 1] ?? null,
    },
    by_archetype: Object.values(byKind).map((b) => ({
      kind: b.kind,
      is_fall: b.isFall,
      n: b.n,
      detected: b.detected,
      rate: b.detected / b.n,
      p50_latency_s: percentile([...b.latenciesS].sort((x, y) => x - y), 0.5),
    })),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const jsonIdx = args.indexOf('--json-out');
  const jsonOut = jsonIdx >= 0 ? args[jsonIdx + 1] : null;
  const r = runFallBenchmark();
  console.log('=== Fall Detection Kinematic Benchmark (Synthetic 50 Hz Traces) ===');
  console.log(`Falls: ${r.falls_total} (TP=${r.tp}, FN=${r.fn}) | ADL: ${r.adl_total} (TN=${r.tn}, FP=${r.fp})`);
  console.log(
    `Sensitivity=${(100 * r.sensitivity).toFixed(1)}%  Specificity=${(100 * r.specificity).toFixed(1)}%  ` +
      `Precision=${(100 * r.precision).toFixed(1)}%  F1=${(100 * r.f1).toFixed(1)}%  FAR=${(100 * r.false_alarm_rate).toFixed(2)}%`
  );
  console.log(
    `Impact-to-candidate latency: p50=${r.latency_s.p50?.toFixed(2)}s  p95=${r.latency_s.p95?.toFixed(2)}s  ` +
      `min=${r.latency_s.min?.toFixed(2)}s  max=${r.latency_s.max?.toFixed(2)}s`
  );
  console.log('\nArchetype breakdown:');
  for (const a of r.by_archetype) {
    const label = a.is_fall ? 'detected' : 'false_alarm';
    console.log(`  ${a.kind.padEnd(24)} n=${String(a.n).padStart(3)}  ${label}=${String(a.detected).padStart(3)} (${(100 * a.rate).toFixed(1)}%)`);
  }
  if (jsonOut) {
    fs.mkdirSync(path.dirname(path.resolve(jsonOut)), { recursive: true });
    fs.writeFileSync(jsonOut, JSON.stringify(r, null, 2));
  }
}
