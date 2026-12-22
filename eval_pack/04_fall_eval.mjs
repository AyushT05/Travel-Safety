// Fall-detector sensitivity / specificity / latency from RECORDED phone accelerometer traces.
//   node 04_fall_eval.mjs <path-to>/LocationShare/lib/fallDetector.js <trials_dir>
// trials_dir/falls/*.csv  and  trials_dir/adl/*.csv  (adl = activities that must NOT trigger: walk, sit, stairs, drop phone, pocket, bus)
// each CSV: header  t_ms,x,y,z[,speed]   (x,y,z in g, 1 g = resting phone; t_ms in ms; speed m/s optional)
// 'falls' CSVs should contain ONE deliberate fall (onto a mat) per file; the impact time is taken as the largest |a| sample.
import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const { FallDetector } = await import(pathToFileURL(path.resolve(process.argv[2])).href);
const dir = process.argv[3];
function load(f) { return fs.readFileSync(f, 'utf8').trim().split(/\r?\n/).slice(1).map(l => l.split(',').map(Number)); }
function run(rows) { const d = new FallDetector(); let hit = null, imp = [0, 0];
  for (const [t, x, y, z, s] of rows) { const m = Math.hypot(x, y, z); if (m > imp[1]) imp = [t, m]; const c = d.feed(x, y, z, t, Number.isFinite(s) ? s : null); if (c && !hit) hit = { ...c, t }; }
  return { hit, impactT: imp[0] }; }
const list = sub => fs.existsSync(path.join(dir, sub)) ? fs.readdirSync(path.join(dir, sub)).filter(f => f.endsWith('.csv')).map(f => path.join(dir, sub, f)) : [];
let tp = 0, fn = 0, delays = []; const missed = [];
for (const f of list('falls')) { const r = run(load(f)); if (r.hit) { tp++; delays.push((r.hit.t - r.impactT) / 1000); } else { fn++; missed.push(path.basename(f)); } }
let fp = 0, tn = 0; const falseAlarms = [];
for (const f of list('adl')) { const r = run(load(f)); if (r.hit) { fp++; falseAlarms.push(path.basename(f)); } else tn++; }
const sens = tp / (tp + fn), spec = tn / (tn + fp), prec = tp / (tp + fp), f1 = 2 * prec * sens / (prec + sens);
const med = a => a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : NaN;
console.log(`falls: ${tp + fn}  ADL: ${tn + fp}`);
console.log(`sensitivity ${sens.toFixed(3)} (${tp}/${tp + fn})  specificity ${spec.toFixed(3)} (${tn}/${tn + fp})  precision ${prec.toFixed(3)}  F1 ${f1.toFixed(3)}`);
console.log(`median impact-to-candidate latency ${med(delays).toFixed(1)} s   false alarms per ADL trial ${(fp / Math.max(1, tn + fp)).toFixed(3)}`);
if (missed.length) console.log('missed falls:', missed.join(', ')); if (falseAlarms.length) console.log('false alarms:', falseAlarms.join(', '));
