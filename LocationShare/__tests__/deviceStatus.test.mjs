import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveSignalBars, buildDeviceStatus, stripDeviceColumns } from '../lib/deviceStatusLogic.js';

test('bars follow network type; no internet caps at one bar; none is zero', () => {
  assert.equal(deriveSignalBars({ type: 'cellular', generation: '5g', connected: true, reachable: true }), 4);
  assert.equal(deriveSignalBars({ type: 'cellular', generation: '4g', connected: true }), 3);
  assert.equal(deriveSignalBars({ type: 'cellular', generation: '2g', connected: true }), 1);
  assert.equal(deriveSignalBars({ type: 'wifi', strength: 80, connected: true }), 4);
  assert.equal(deriveSignalBars({ type: 'wifi', strength: 10, connected: true }), 1);
  assert.equal(deriveSignalBars({ type: 'cellular', generation: '4g', connected: true, reachable: false }), 1);
  assert.equal(deriveSignalBars({ type: 'none', connected: false }), 0);
});

test('buildDeviceStatus produces the upload fields', () => {
  const s = buildDeviceStatus({ batteryLevel: 0.456, batteryState: 1, lowPower: true,
    net: { type: 'cellular', isConnected: true, isInternetReachable: true, details: { cellularGeneration: '4g' } } });
  assert.deepEqual(s, { battery_level: 46, battery_charging: false, battery_saver: true, network_type: 'cellular', cellular_generation: '4g', signal_bars: 3 });
});

test('missing battery module (level -1) leaves battery out; charging is detected; offline maps to none', () => {
  const s = buildDeviceStatus({ batteryLevel: -1, batteryState: 0, net: { type: 'unknown', isConnected: false } });
  assert.equal('battery_level' in s, false);
  assert.equal(s.network_type, 'none'); assert.equal(s.signal_bars, 0);
  assert.equal(buildDeviceStatus({ batteryLevel: 0.2, batteryState: 2 }).battery_charging, true);
});

test('stripDeviceColumns removes only the new fields', () => {
  assert.deepEqual(stripDeviceColumns({ lat: 1, lon: 2, battery_level: 50, signal_bars: 3 }), { lat: 1, lon: 2 });
});
