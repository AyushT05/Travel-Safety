// Fall / collapse detector from the phone's accelerometer. Pure logic (no React Native imports) so it is unit-tested in Node.
//
// A real fall that leaves the person unable to move looks like this to the sensor (units: g, 1 g = resting phone):
//   1. free-fall   : total acceleration drops well below 1 g for a few samples (the phone is falling with the person);
//   2. impact      : a sharp spike well above 1 g within about a second of the free-fall;
//   3. stillness   : after settling, the phone stays almost perfectly still for several seconds.
// Everyday things that must NOT trigger: walking (about 1.1-1.8 g peaks, never still afterwards), sitting down hard,
// putting a phone on a table (spike but no free-fall), dropping the phone and picking it up (movement resumes),
// riding in a vehicle (GPS speed gate).
//
// This only produces a CANDIDATE. The app then gives the traveller a cancel countdown before any SOS is sent.
export const FALL_DEFAULTS = {
  freefallG: 0.45,        // below this counts as free-fall
  freefallMinSamples: 2,  // consecutive samples (about 40 ms at 50 Hz)
  impactG: 2.8,           // spike after a free-fall
  hardImpactG: 4.5,       // very hard spike, accepted without a seen free-fall (phone in a pocket, coarse sampling)
  impactWindowMs: 1200,   // impact must follow free-fall within this
  settleMs: 1500,         // ignore the bounce right after impact
  stillBandG: 0.12,       // |magnitude - 1| below this = still
  moveBandG: 0.30,        // above this = clearly moving
  stillNeededMs: 6000,    // must then stay still this long
  moveCancelMs: 1500,     // this much cumulative movement after impact = the person got up
  giveUpMs: 25000,        // stop waiting for stillness after this
  cooldownMs: 60000,      // quiet period after a candidate
  maxGpsSpeedMps: 5,      // faster than this = in a vehicle: ignore
};

export class FallDetector {
  constructor(opts = {}) {
    this.o = { ...FALL_DEFAULTS, ...opts };
    this.reset();
    this.cooldownUntil = 0;
  }

  reset() {
    this.ffCount = 0;
    this.ffAt = 0;
    this.impactAt = 0;
    this.peak = 0;
    this.stillSince = 0;
    this.moveMs = 0;
    this.lastT = 0;
  }

  // x, y, z in g; tMs epoch ms; speedMps = latest GPS speed (or null). Returns a candidate object once, else null.
  feed(x, y, z, tMs, speedMps = null) {
    const o = this.o;
    const m = Math.hypot(x, y, z);
    if (!Number.isFinite(m)) return null;
    const dt = this.lastT ? Math.min(500, tMs - this.lastT) : 0;
    this.lastT = tMs;
    if (tMs < this.cooldownUntil) return null;
    if (speedMps != null && speedMps > o.maxGpsSpeedMps) { this.reset(); return null; }

    // phase 1: free-fall
    if (!this.impactAt) {
      if (m < o.freefallG) {
        this.ffCount += 1;
        if (this.ffCount >= o.freefallMinSamples) this.ffAt = tMs;
      } else {
        this.ffCount = 0;
      }
      // phase 2: impact
      const afterFreefall = this.ffAt && tMs - this.ffAt <= o.impactWindowMs;
      if ((afterFreefall && m >= o.impactG) || m >= o.hardImpactG) {
        this.impactAt = tMs;
        this.peak = m;
        this.stillSince = 0;
        this.moveMs = 0;
        this.sawFreefall = !!afterFreefall;
      }
      return null;
    }

    // phase 3: stillness after impact
    this.peak = Math.max(this.peak, m);
    const sinceImpact = tMs - this.impactAt;
    if (sinceImpact < o.settleMs) return null;
    if (sinceImpact > o.giveUpMs) { this.reset(); return null; }

    const dev = Math.abs(m - 1);
    if (dev <= o.stillBandG) {
      if (!this.stillSince) this.stillSince = tMs;
      if (tMs - this.stillSince >= o.stillNeededMs) {
        const c = { peakG: Number(this.peak.toFixed(2)), stillS: Math.round((tMs - this.stillSince) / 1000), freefall: this.sawFreefall, at: tMs };
        this.cooldownUntil = tMs + o.cooldownMs;
        this.reset();
        return c;
      }
    } else if (dev >= o.moveBandG) {
      this.stillSince = 0;
      this.moveMs += dt;
      if (this.moveMs >= o.moveCancelMs) this.reset();      // they got up / the phone was picked up
    } else {
      this.stillSince = 0;                                  // small wobble: not still yet, not clearly moving either
    }
    return null;
  }
}
