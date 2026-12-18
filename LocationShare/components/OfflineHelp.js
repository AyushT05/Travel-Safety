import React, { useEffect, useState, useCallback } from 'react';
import { View, TouchableOpacity, StyleSheet, Linking, Alert, Platform } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { Text } from './Text';
import { Feather } from '@expo/vector-icons';
import { getLastFix } from '../lib/localDb';
import { sendCheckInSms, ensureSmsPermission } from '../lib/smsFallback';
import { EMERGENCY_NUMBERS, loadPack, refreshPackIfNeeded, nearestFromPack } from '../lib/offlinePack';

const dial = (n) => Linking.openURL(`tel:${n}`).catch(() => Alert.alert('Cannot place the call', `Dial ${n} manually.`));

// "Offline help": everything useful when there is no internet. Works from data saved on the phone.
export default function OfflineHelp({ user, card, locationData }) {
  const [online, setOnline] = useState(true);
  const [pack, setPack] = useState(null);
  const [last, setLast] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => NetInfo.addEventListener((s) => setOnline(s.isConnected !== false && s.isInternetReachable !== false)), []);
  useEffect(() => { loadPack().then(setPack); getLastFix().then(setLast).catch(() => {}); }, []);

  const lat = locationData?.lat ?? last?.lat ?? null;
  const lon = locationData?.lon ?? last?.lon ?? null;
  const acc = locationData?.accuracy ?? last?.accuracy ?? null;
  const at = locationData?.observedAt ?? last?.observedAt ?? last?.observed_at ?? null;

  // keep the pack fresh while online (cheap: only refetches if older than 12 h or moved 5+ km)
  useEffect(() => { if (lat != null) refreshPackIfNeeded(lat, lon).then((p) => p && setPack(p)); }, [Math.round((lat ?? 0) * 50), Math.round((lon ?? 0) * 50)]); // eslint-disable-line

  const nearest = nearestFromPack(pack, lat, lon);

  const checkIn = useCallback(async () => {
    setBusy(true);
    try {
      await ensureSmsPermission();
      const r = await sendCheckInSms(card.emergency_contacts || [], {
        name: card.full_name, lat, lon, accuracy: acc, observedAt: typeof at === 'number' ? at : Date.parse(at || '') || null,
      });
      const msg = {
        sent: 'Your contacts were texted your position.',
        partial: 'Some contacts were texted. Others could not be reached.',
        composer_sent: 'Message opened. Make sure you pressed Send.',
        cancelled: 'Not sent.',
        unavailable: 'No contact numbers (or this phone cannot send SMS).',
      }[r.status] || `Could not send: ${r.status.replace('failed_', '').replace('_', ' ')}. Try again where there is signal.`;
      Alert.alert('Check-in', msg);
    } finally { setBusy(false); }
  }, [card, lat, lon, acc, at]);

  return (
    <View style={s.card}>
      <View style={s.head}>
        <Feather name={online ? 'wifi' : 'wifi-off'} size={16} color={online ? '#1B4332' : '#B45309'} />
        <Text style={s.title}>Offline help</Text>
        <Text style={[s.pill, { color: online ? '#1B4332' : '#B45309' }]}>{online ? 'online' : 'NO INTERNET'}</Text>
      </View>
      <Text style={s.sub}>Works with no internet. Calls and texts need only cell signal.</Text>

      <View style={s.numRow}>
        {EMERGENCY_NUMBERS.map((e) => (
          <TouchableOpacity key={e.number} style={s.num} onPress={() => dial(e.number)} activeOpacity={0.8}>
            <Text style={s.numBig}>{e.number}</Text>
            <Text style={s.numLbl}>{e.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <TouchableOpacity style={s.btn} onPress={checkIn} disabled={busy} activeOpacity={0.85}>
        <Feather name="message-circle" size={16} color="#fff" />
        <Text style={s.btnText}>{busy ? 'Sending...' : 'Text my contacts: I am OK + my position'}</Text>
      </TouchableOpacity>

      {lat != null && (
        <View style={s.box}>
          <Text style={s.boxHead}>Your position (read this out to rescuers)</Text>
          <Text style={s.mono}>{lat.toFixed(5)}, {lon.toFixed(5)}</Text>
          <Text style={s.fine}>
            {acc != null ? `Accuracy about ${Math.round(acc)} m. ` : ''}
            {at ? `Fix ${Math.max(0, Math.round((Date.now() - (typeof at === 'number' ? at : Date.parse(at))) / 60000))} min ago.` : ''}
          </Text>
        </View>
      )}

      {nearest.length > 0 && (
        <View style={s.box}>
          <Text style={s.boxHead}>Nearest help (saved on this phone)</Text>
          {nearest.map((n) => (
            <TouchableOpacity key={n.category} style={s.place}
              onPress={() => Linking.openURL(Platform.OS === 'ios' ? `maps:?q=${n.place.lat},${n.place.lon}` : `geo:${n.place.lat},${n.place.lon}?q=${n.place.lat},${n.place.lon}`).catch(() => {})}>
              <Text style={s.placeName} numberOfLines={1}>{n.label.replace(/s$/, '')}: {n.place.name || 'unnamed'}</Text>
              <Text style={s.placeDist}>{n.place.km < 1 ? `${Math.round(n.place.km * 1000)} m` : `${n.place.km.toFixed(1)} km`} {n.place.dir}</Text>
            </TouchableOpacity>
          ))}
          <Text style={s.fine}>Straight-line distance and direction, from data saved {pack?.savedAt ? new Date(pack.savedAt).toLocaleDateString() : ''}. Roads may be longer.</Text>
        </View>
      )}
      {nearest.length === 0 && (
        <Text style={s.fine}>Nearest hospitals and police will be saved here automatically the next time you have internet.</Text>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#DAE6DD', padding: 14, marginTop: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontSize: 15, fontWeight: '700', color: '#0F2118' },
  pill: { fontSize: 11, fontWeight: '800' },
  sub: { fontSize: 12, color: '#52796F', marginTop: 2, marginBottom: 10 },
  numRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  num: { width: '31%', backgroundColor: '#FEF2F2', borderRadius: 12, paddingVertical: 8, alignItems: 'center', borderWidth: 1, borderColor: '#FECACA' },
  numBig: { fontSize: 18, fontWeight: '800', color: '#991B1B' },
  numLbl: { fontSize: 10, color: '#7F1D1D', textAlign: 'center' },
  btn: { marginTop: 12, backgroundColor: '#1B4332', borderRadius: 12, paddingVertical: 13, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  box: { marginTop: 12, backgroundColor: '#F2F7F3', borderRadius: 12, padding: 10 },
  boxHead: { fontSize: 12, fontWeight: '700', color: '#1B4332', marginBottom: 4 },
  mono: { fontSize: 16, fontWeight: '700', color: '#0F2118' },
  fine: { fontSize: 11, color: '#6F8378', marginTop: 4, lineHeight: 15 },
  place: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, gap: 8 },
  placeName: { flex: 1, fontSize: 13, color: '#0F2118' },
  placeDist: { fontSize: 13, fontWeight: '700', color: '#1B4332' },
});
