import React, { useEffect, useRef, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { Text } from './Text';
import { Feather } from '@expo/vector-icons';
import { loadCachedOutlook, refreshOutlook } from '../lib/coverageAhead';
import { aheadOf, describeAhead } from '../lib/coverageAheadLogic';
import { showLocalNotification } from '../lib/notifications';
import { refreshPackIfNeeded } from '../lib/offlinePack';

const REFRESH_MS = 10 * 60 * 1000;

// "No signal ahead in 12 km, expect to be back online between 15:45 and 16:40."
// Computed on the phone from a cached outlook, so it keeps working after the signal has gone.
export default function CoverageAheadBanner({ card, locationData, isSharing }) {
  const [outlook, setOutlook] = useState(null);
  const [ahead, setAhead] = useState(null);
  const warned = useRef(new Set());
  const polyline = card?.planned_route?.polyline;

  useEffect(() => {
    if (!card?.id || !polyline) return undefined;
    let alive = true;
    loadCachedOutlook(card.id).then((o) => alive && o && setOutlook(o));
    const go = () => refreshOutlook(card.id).then((o) => alive && o && setOutlook(o));
    go();
    const t = setInterval(go, REFRESH_MS);
    return () => { alive = false; clearInterval(t); };
  }, [card?.id, !!polyline]); // eslint-disable-line react-hooks/exhaustive-deps

  const lat = locationData?.lat, lon = locationData?.lon;
  useEffect(() => {
    if (!outlook || !polyline || lat == null || lon == null || !isSharing) { setAhead(null); return; }
    const a = aheadOf({ outlook, polyline, lat, lon, mode: card.transport_mode, nowMs: Date.now(), vRecent: locationData?.speed > 1 ? locationData.speed : null });
    setAhead(a);
    if (a && !a.inside && !warned.current.has(a.key)) {
      warned.current.add(a.key);
      const d = describeAhead(a);
      showLocalNotification({ id: `cov-${a.key}`, title: d.title, body: d.body });
      refreshPackIfNeeded(lat, lon, true).catch(() => {});      // top up nearby hospitals/police while there is still data
    }
  }, [outlook, lat, lon, isSharing]); // eslint-disable-line react-hooks/exhaustive-deps

  const d = describeAhead(ahead);
  if (!d) return null;
  return (
    <View style={[s.card, ahead.state === 'dead' ? s.dead : s.gray]}>
      <Feather name="wifi-off" size={18} color="#78350F" />
      <View style={{ flex: 1 }}>
        <Text style={s.title}>{d.title}</Text>
        <Text style={s.body}>{d.body}</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', borderRadius: 14, padding: 12, marginTop: 12, borderWidth: 1 },
  dead: { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' },
  gray: { backgroundColor: '#FEFCE8', borderColor: '#FEF08A' },
  title: { fontSize: 14, fontWeight: '800', color: '#78350F' },
  body: { fontSize: 12, color: '#92400E', marginTop: 2, lineHeight: 17 },
});
