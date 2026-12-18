import React, { useEffect, useRef, useState, useCallback } from 'react';
import { View, TouchableOpacity, StyleSheet, Modal, Vibration, Alert, Switch } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Text } from './Text';
import { Feather } from '@expo/vector-icons';
import { startFallMonitor, isFallSensorAvailable } from '../lib/fallMonitor';
import { triggerSos } from '../lib/sosService';
import { logDeviceEvent } from '../lib/deviceEvents';

const COUNTDOWN_S = 20;
const KEY = 'fall_detection_enabled';

// Automatic SOS after a fall that leaves the traveller motionless. Everything runs on the phone: raw sensor data never
// leaves it. A loud, vibrating 20-second countdown lets the traveller cancel; if nobody cancels, the normal SOS pipeline
// runs (internet, then silent SMS when offline).
export default function FallDetectionControl({ user, card, isSharing, speedMps, speedAt }) {
  const [available, setAvailable] = useState(null);
  const [enabled, setEnabled] = useState(true);
  const [countdown, setCountdown] = useState(null);
  const tick = useRef(null);
  const sent = useRef(false);
  const testMode = useRef(false);
  const speedRef = useRef({ v: null, at: 0 });
  speedRef.current = { v: speedMps ?? null, at: speedAt ?? 0 };

  useEffect(() => {
    isFallSensorAvailable().then(setAvailable);
    AsyncStorage.getItem(KEY).then((v) => { if (v === '0') setEnabled(false); }).catch(() => {});
  }, []);

  const sendNow = useCallback(async () => {
    if (sent.current) return;
    sent.current = true;
    clearInterval(tick.current);
    setCountdown(null);
    if (testMode.current) { Alert.alert('Test finished', 'In a real fall, the SOS would have been sent now.'); return; }
    logDeviceEvent('fall_detected', { userId: user.id, travelCardId: card.id, data: { sos: true } });
    try {
      await triggerSos({ user, travelCardId: card.id, trigger: 'fall', contacts: card.emergency_contacts || [], travellerName: card.full_name || null });
      Alert.alert('SOS started', 'A fall was detected and nobody cancelled. Saved on this phone and being sent by internet and SMS. Watch the status under the red SOS button.');
    } catch (e) {
      Alert.alert('SOS could not be saved', `${e?.message ?? e}. Call 112 now.`);
    }
  }, [user, card]);

  const startCountdown = useCallback((candidate, test = false) => {
    testMode.current = test;
    sent.current = false;
    if (!test) logDeviceEvent('fall_detected', { userId: user.id, travelCardId: card.id, data: { sos: false, ...candidate } });
    setCountdown(COUNTDOWN_S);
    let left = COUNTDOWN_S;
    Vibration.vibrate([0, 500, 200, 500]);
    clearInterval(tick.current);
    tick.current = setInterval(() => {
      left -= 1;
      Vibration.vibrate(250);
      if (left <= 0) { clearInterval(tick.current); sendNow(); } else setCountdown(left);
    }, 1000);
  }, [sendNow, user.id, card.id]);

  function cancel() {
    clearInterval(tick.current);
    setCountdown(null);
    if (!testMode.current) logDeviceEvent('fall_cancelled', { userId: user.id, travelCardId: card.id });
  }

  // Listen only while a trip is being tracked and the traveller has it switched on.
  useEffect(() => {
    if (!available || !enabled || !isSharing) return undefined;
    const stop = startFallMonitor({
      onCandidate: (c) => startCountdown(c, false),
      getSpeed: () => (Date.now() - speedRef.current.at < 30000 ? speedRef.current.v : null),
    });
    return stop;
  }, [available, enabled, isSharing, startCountdown]);

  useEffect(() => () => clearInterval(tick.current), []);

  async function toggle(v) {
    setEnabled(v);
    AsyncStorage.setItem(KEY, v ? '1' : '0').catch(() => {});
  }

  if (available === null) return null;

  return (
    <View style={s.card}>
      <View style={s.row}>
        <View style={s.icon}><Feather name="activity" size={16} color="#1B4332" /></View>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>Fall detection</Text>
          <Text style={s.sub}>
            {available
              ? 'If the phone senses a hard fall and then you stay still, it counts down 20 seconds and then sends an SOS. Works with no internet.'
              : 'This build has no motion-sensor support yet (run: npx expo install expo-sensors, then rebuild).'}
          </Text>
        </View>
        {available && <Switch value={enabled} onValueChange={toggle} trackColor={{ true: '#1B4332' }} />}
      </View>
      {available && enabled && (
        <Text style={s.fine}>
          {isSharing ? 'Active while this trip is being tracked. Keep the app open for best results.' : 'Starts when you start tracking this trip.'}
        </Text>
      )}
      {available && enabled && (
        <TouchableOpacity onPress={() => startCountdown({ test: true }, true)}>
          <Text style={s.test}>Test the alert (sends nothing)</Text>
        </TouchableOpacity>
      )}

      <Modal visible={countdown != null} transparent animationType="fade" onRequestClose={cancel}>
        <View style={s.overlay}>
          <View style={s.modal}>
            <Text style={s.mTitle}>Fall detected</Text>
            <Text style={s.mNum}>{countdown}</Text>
            <Text style={s.mText}>Are you OK? An SOS with your location is sent when this reaches zero.</Text>
            <TouchableOpacity style={s.mCancel} onPress={cancel}><Text style={s.mCancelText}>I'm OK - cancel</Text></TouchableOpacity>
            <TouchableOpacity style={s.mNow} onPress={sendNow}><Text style={s.mNowText}>Send SOS now</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#DAE6DD', padding: 14, marginTop: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 34, height: 34, borderRadius: 10, backgroundColor: '#E9F4EC', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 15, fontWeight: '700', color: '#0F2118' },
  sub: { fontSize: 12, color: '#52796F', marginTop: 1 },
  fine: { marginTop: 8, fontSize: 11, color: '#6F8378', lineHeight: 15 },
  test: { marginTop: 8, fontSize: 12, color: '#1D4ED8', fontWeight: '700' },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  modal: { backgroundColor: '#fff', borderRadius: 22, padding: 24, width: '100%', alignItems: 'center' },
  mTitle: { fontSize: 20, fontWeight: '800', color: '#991B1B' },
  mNum: { fontSize: 76, fontWeight: '800', color: '#991B1B', marginVertical: 6 },
  mText: { fontSize: 14, color: '#374151', textAlign: 'center', marginBottom: 16 },
  mCancel: { backgroundColor: '#1B4332', borderRadius: 14, paddingVertical: 18, alignSelf: 'stretch', alignItems: 'center' },
  mCancelText: { color: '#fff', fontSize: 18, fontWeight: '800' },
  mNow: { marginTop: 10, paddingVertical: 10 },
  mNowText: { color: '#991B1B', fontWeight: '700', fontSize: 14 },
});
