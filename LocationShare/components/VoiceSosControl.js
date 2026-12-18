import React, { useEffect, useRef, useState, useCallback } from 'react';
import { View, TouchableOpacity, StyleSheet, Modal, Vibration, Alert } from 'react-native';
import { Text } from './Text';
import { Feather } from '@expo/vector-icons';
import { createVoiceSos, isVoiceSosSupported, voiceSosPreflight, downloadOfflineSpeechPack } from '../lib/voiceSos';
import { getVoiceKeyword } from '../lib/voiceSecret';
import { triggerSos } from '../lib/sosService';
import { logDeviceEvent } from '../lib/deviceEvents';

const COUNTDOWN_S = 10;
const DURATIONS = [15, 30, 60];

// Arm / disarm card for the voice SOS plus the 10-second cancel countdown. Shown on the Active Journey screen.
export default function VoiceSosControl({ user, card }) {
  const [keyword, setKeyword] = useState(undefined);       // undefined = loading, null = none on this phone
  const [duration, setDuration] = useState(30);
  const [info, setInfo] = useState({ state: 'idle', remainingMs: 0 });
  const [countdown, setCountdown] = useState(null);
  const ctl = useRef(null);
  const tick = useRef(null);
  const sent = useRef(false);

  useEffect(() => { getVoiceKeyword(card.id).then((k) => setKeyword(k || null)).catch(() => setKeyword(null)); }, [card.id]);

  // The microphone must never keep listening after you leave this screen.
  useEffect(() => () => { clearInterval(tick.current); ctl.current?.stop('left_screen'); }, []);

  // refresh the "minutes left" label
  useEffect(() => {
    if (info.state !== 'listening' && info.state !== 'paused_background') return undefined;
    const t = setInterval(() => setInfo((i) => ({ ...i })), 15000);
    return () => clearInterval(t);
  }, [info.state]);

  const sendNow = useCallback(async () => {
    if (sent.current) return;
    sent.current = true;
    clearInterval(tick.current);
    setCountdown(null);
    ctl.current?.stop('triggered');
    logDeviceEvent('voice_sos_triggered', { userId: user.id, travelCardId: card.id });
    try {
      await triggerSos({
        user, travelCardId: card.id, trigger: 'voice',
        contacts: card.emergency_contacts || [], travellerName: card.full_name || null,
      });
      // Honest wording: at this point the SOS is saved on the phone and being delivered. The status card under the red
      // SOS button shows when the server (or an SMS) really has it.
      Alert.alert('SOS started', 'Saved on this phone and being sent now by internet and SMS. Watch the status under the red SOS button. If it says NOT delivered, call 112.');
    } catch (e) {
      Alert.alert('SOS could not be saved', `${e?.message ?? e}. Call 112 now.`);
    }
  }, [user, card.id]);

  const startCountdown = useCallback(() => {
    sent.current = false;
    setCountdown(COUNTDOWN_S);
    let left = COUNTDOWN_S;
    clearInterval(tick.current);
    tick.current = setInterval(() => {
      left -= 1;
      Vibration.vibrate(200);
      if (left <= 0) { clearInterval(tick.current); sendNow(); } else setCountdown(left);
    }, 1000);
  }, [sendNow]);

  function cancelCountdown() {
    clearInterval(tick.current);
    setCountdown(null);
    ctl.current?.resume();
  }

  async function arm() {
    if (!keyword) return;
    ctl.current = createVoiceSos({ keyword, durationMin: duration, onTrigger: startCountdown, onStatus: setInfo });
    const ok = await ctl.current.start();
    if (ok) logDeviceEvent('voice_sos_armed', { userId: user.id, travelCardId: card.id, data: { minutes: duration } });
  }
  function disarm() {
    ctl.current?.stop('user');
    logDeviceEvent('voice_sos_disarmed', { userId: user.id, travelCardId: card.id });
  }

  if (keyword === undefined) return null;
  const enabledOnCard = card.voice_sos_enabled === true || !!keyword;
  if (!enabledOnCard) return null;

  const active = info.state === 'listening' || info.state === 'paused_background' || info.state === 'triggered';
  const minsLeft = Math.ceil(info.remainingMs / 60000);
  const msg = {
    listening: `Listening on this phone · ${minsLeft} min left`,
    paused_background: 'Paused while the app is in the background. It resumes when you come back.',
    triggered: 'Phrase heard',
    unsupported: 'This build does not include speech recognition yet (needs the updated app build).',
    denied: 'Microphone / speech permission was denied.',
    'ended:timeout': 'Voice SOS switched off after its time ran out.',
    'ended:battery': 'Voice SOS switched off to save battery (10% or less).',
    'ended:error': 'Voice SOS stopped because speech recognition kept failing.',
    needs_pack: 'No internet and no offline speech pack on this phone, so it cannot listen. Tap "Get offline speech pack" below, then arm it again.',
    'ended:needs_pack': 'Voice SOS stopped: it needs internet or the offline speech pack. Tap "Get offline speech pack" below.',
    no_service: 'This phone has no speech-recognition service (install or enable the Google app / Speech Services).',
  }[info.state];

  return (
    <View style={s.card}>
      <View style={s.row}>
        <View style={s.icon}><Feather name="mic" size={16} color="#1B4332" /></View>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>Voice SOS</Text>
          <Text style={s.sub}>
            {keyword ? 'Say your secret phrase twice to start an SOS. You get 10 seconds to cancel.' : 'No phrase is saved on this phone for this trip.'}
          </Text>
        </View>
      </View>
      {!isVoiceSosSupported() && <Text style={s.warn}>Speech recognition is not in this app build yet. Update the app to use voice SOS.</Text>}
      {keyword && isVoiceSosSupported() && (
        <>
          {!active && (
            <View style={s.chips}>
              {DURATIONS.map((d) => (
                <TouchableOpacity key={d} style={[s.chip, duration === d && s.chipOn]} onPress={() => setDuration(d)}>
                  <Text style={[s.chipText, duration === d && s.chipTextOn]}>{d} min</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
          <TouchableOpacity style={[s.btn, active && s.btnStop]} onPress={active ? disarm : arm} activeOpacity={0.85}>
            <Text style={s.btnText}>{active ? 'Turn off voice SOS' : `Arm voice SOS for ${duration} min`}</Text>
          </TouchableOpacity>
          {!!msg && <Text style={s.status}>{msg}</Text>}
          {(info.state === 'needs_pack' || info.state === 'ended:needs_pack') && (
            <TouchableOpacity style={[s.btn, { backgroundColor: '#1D4ED8' }]} onPress={async () => {
              const st = await downloadOfflineSpeechPack('en-IN');
              Alert.alert('Offline speech pack', st === 'download_success' ? 'Downloaded. You can arm voice SOS now.' : 'Follow the system prompt to download the English offline pack (Settings > Google > Speech if no prompt appeared), then arm voice SOS again.');
            }} activeOpacity={0.85}>
              <Text style={s.btnText}>Get offline speech pack</Text>
            </TouchableOpacity>
          )}
          <Text style={s.fine}>Works while this app is open and the screen is on. For use with no signal, install the offline speech pack once while you have internet. It listens only for the time you choose, to save battery.</Text>
        </>
      )}

      <Modal visible={countdown != null} transparent animationType="fade" onRequestClose={cancelCountdown}>
        <View style={s.overlay}>
          <View style={s.modal}>
            <Text style={s.mTitle}>Voice SOS</Text>
            <Text style={s.mNum}>{countdown}</Text>
            <Text style={s.mText}>Sending SOS with your location. Tap cancel if this was a mistake.</Text>
            <TouchableOpacity style={s.mCancel} onPress={cancelCountdown}><Text style={s.mCancelText}>Cancel</Text></TouchableOpacity>
            <TouchableOpacity style={s.mNow} onPress={sendNow}><Text style={s.mNowText}>Send now</Text></TouchableOpacity>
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
  warn: { fontSize: 12, color: '#92400E', backgroundColor: '#FFFBEB', borderRadius: 8, padding: 8, marginTop: 10 },
  chips: { flexDirection: 'row', gap: 8, marginTop: 12 },
  chip: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: '#DAE6DD', backgroundColor: '#F8FBF8' },
  chipOn: { backgroundColor: '#1B4332', borderColor: '#1B4332' },
  chipText: { fontSize: 12, fontWeight: '600', color: '#2D4A3E' },
  chipTextOn: { color: '#fff' },
  btn: { marginTop: 12, backgroundColor: '#1B4332', borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  btnStop: { backgroundColor: '#7F1D1D' },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  status: { marginTop: 10, fontSize: 12.5, color: '#1B4332', fontWeight: '600' },
  fine: { marginTop: 6, fontSize: 11, color: '#6F8378', lineHeight: 15 },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  modal: { backgroundColor: '#fff', borderRadius: 22, padding: 24, width: '100%', alignItems: 'center' },
  mTitle: { fontSize: 18, fontWeight: '800', color: '#991B1B' },
  mNum: { fontSize: 72, fontWeight: '800', color: '#991B1B', marginVertical: 6 },
  mText: { fontSize: 14, color: '#374151', textAlign: 'center', marginBottom: 16 },
  mCancel: { backgroundColor: '#1B4332', borderRadius: 14, paddingVertical: 16, alignSelf: 'stretch', alignItems: 'center' },
  mCancelText: { color: '#fff', fontSize: 17, fontWeight: '800' },
  mNow: { marginTop: 10, paddingVertical: 10 },
  mNowText: { color: '#991B1B', fontWeight: '700', fontSize: 14 },
});
