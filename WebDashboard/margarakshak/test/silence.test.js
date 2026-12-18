import { describe, expect, test } from 'vitest';
import { areaBounds, pickActiveOutages, pickActiveSilence, rankCauses, regionSummary } from '../src/utils/silence';

const NOW = Date.parse('2026-12-18T10:00:00Z');
const iso = (minAgo) => new Date(NOW - minAgo * 60000).toISOString();

describe('areaBounds', () => {
  test('a coarse cell id maps back to a 0.02 degree box', () => {
    const [[s, w], [n, e]] = areaBounds('1365:4432');
    expect(s).toBeCloseTo(27.3, 5); expect(w).toBeCloseTo(88.64, 5);
    expect(n - s).toBeCloseTo(0.02, 5); expect(e - w).toBeCloseTo(0.02, 5);
  });
});

describe('pickActiveSilence', () => {
  test('keeps the newest OPEN silence per traveller; ignores ended, labelled and day-old ones', () => {
    const rows = [
      { id: 1, travel_card_id: 'a', started_at: iso(60) },
      { id: 2, travel_card_id: 'a', started_at: iso(10) },
      { id: 3, travel_card_id: 'b', started_at: iso(30), ended_at: iso(5) },
      { id: 4, travel_card_id: 'c', started_at: iso(30), label: 'coverage_hole' },
      { id: 5, travel_card_id: 'd', started_at: iso(60 * 30) },
    ];
    const out = pickActiveSilence(rows, NOW);
    expect(Object.keys(out)).toEqual(['a']);
    expect(out.a.id).toBe(2);
  });
});

describe('pickActiveOutages', () => {
  test('one advisory per area, newest, unrecovered and recent', () => {
    const rows = [
      { id: 1, area: 'x', last_dark: iso(100), card_ids: ['1', '2', '3'] },
      { id: 2, area: 'x', last_dark: iso(20), card_ids: ['1', '2', '3'] },
      { id: 3, area: 'y', last_dark: iso(10), recovered_at: iso(1), card_ids: [] },
      { id: 4, area: 'z', last_dark: iso(60 * 5), card_ids: [] },
    ];
    const out = pickActiveOutages(rows, NOW);
    expect(out.map((o) => o.id)).toEqual([2]);
  });
});

describe('rankCauses / regionSummary', () => {
  test('causes sorted by probability, zero dropped', () => {
    const r = rankCauses({ battery: 0.1, abrupt_cut: 0.6, app_killed: 0.3, deliberate: 0 });
    expect(r.map((c) => c.mode)).toEqual(['abrupt_cut', 'app_killed', 'battery']);
  });
  test('region summary reads the agent properties and tolerates a missing region', () => {
    expect(regionSummary(null)).toBeNull();
    const s = regionSummary({ properties: { area_km2_50: 1.2, area_km2_90: 4.4, elapsed_s: 1800, label: 'L' }, look_first: [{ lat: 1, lon: 2 }] });
    expect(s.km50).toBe(1.2); expect(s.elapsedMin).toBe(30); expect(s.points).toHaveLength(1);
  });
});
