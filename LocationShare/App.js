import React, { useState, useEffect } from 'react';
import { View, Animated, StyleSheet, Linking } from 'react-native';
import { useFonts, Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold, Manrope_800ExtraBold } from '@expo-google-fonts/manrope';
import { supabase } from './lib/supabase';
import AuthScreen from './screens/AuthScreen';
import HomeScreen from './screens/HomeScreen';
import CreateTravelCard from './screens/CreateTravelCard';
import ActiveTracking from './screens/ActiveTracking';
import { stopAllTracking } from './lib/trackingControl';
import { startSync, onTrackingRejected } from './lib/sync';
import { logDeviceEvent } from './lib/deviceEvents';
import { ensureSmsPermission } from './lib/smsFallback';
import { completeOAuthFromUrl, isAuthCallbackUrl } from './lib/oauth';
import { subscribeSession, getSession, resetSession } from './lib/trackingSession';
import GeofenceBanner from './components/GeofenceBanner';
import AiNotice from './components/AiNotice';
import './lib/backgroundTracking'; // registers the background location task at load time

function Splash() {
  const fade = React.useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 700, useNativeDriver: true }).start();
  }, [fade]);
  return (
    <View style={s.splash}>
      <Animated.Image
        source={require('./assets/logo-full.png')}
        resizeMode="contain"
        style={{ width: 240, height: 68, opacity: fade, transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }}
      />
    </View>
  );
}

export default function App() {
  const [fontsLoaded] = useFonts({
    Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold, Manrope_800ExtraBold,
  });
  const [user, setUser]           = useState(null);
  const [loading, setLoading]     = useState(true);
  const [screen, setScreen]       = useState('home'); // home | create | tracking
  const [activeCard, setActiveCard] = useState(null);
  const [session, setSession] = useState(getSession());   // app-level tracking session (survives screen changes)

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
      setLoading(false);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) => {
      setUser(session?.user ?? null);
    });
    return () => subscription.unsubscribe();
  }, []);

  // Google sign-in: Android can deliver the auth-callback deep link here instead of to the browser promise.
  useEffect(() => {
    const handle = (url) => { if (isAuthCallbackUrl(url)) completeOAuthFromUrl(url); };
    Linking.getInitialURL().then(handle).catch(() => {});
    const sub = Linking.addEventListener('url', ({ url }) => handle(url));
    return () => sub.remove();
  }, []);

  useEffect(() => subscribeSession(setSession), []);
  // Signing out ends the sharing session in memory too (the stop of the GPS watchers happens on the Stop button).
  useEffect(() => { if (!user && getSession().isSharing) resetSession(); }, [user]);

  // Start the outbox sync (SOS + location uploads) for as long as someone is signed in.
  useEffect(() => {
    if (!user) return;
    let stop;
    let cancelled = false;
    startSync().then((fn) => { if (cancelled) fn(); else stop = fn; }).catch((e) => console.warn('sync start failed', e));
    // breadcrumb for Silence Forensics: a process start inside a silent gap means the OS or the user killed the app
    let make = {};
    try { const D = require('expo-device'); make = { manufacturer: D.manufacturer ?? null, model: D.modelName ?? null }; } catch { /* optional: npx expo install expo-device */ }
    logDeviceEvent('app_started', { userId: user.id, data: make });
    // ask for SMS permission now (calmly), never in the middle of an emergency
    ensureSmsPermission().catch(() => {});
    return () => { cancelled = true; if (stop) stop(); };
  }, [user?.id]);

  // The server refuses fixes after a trip was stopped / paused / completed: shut everything down.
  useEffect(() => onTrackingRejected(() => { stopAllTracking().catch(() => {}); }), []);

  if (loading || !fontsLoaded) return <Splash />;

  if (!user) return <AuthScreen />;

  if (screen === 'create') return (
    <CreateTravelCard
      user={user}
      onDone={() => setScreen('home')}
      onBack={() => setScreen('home')}
    />
  );

  if (screen === 'tracking' && activeCard) return (
    <ActiveTracking
      user={user}
      card={activeCard}
      onStop={() => {
        setActiveCard(null);
        setScreen('home');
      }}
    />
  );

  // While a trip is being shared, the safety analyst's questions and route/geofence alerts must keep arriving on Home
  // too, not only on the Active Journey screen.
  const sessionBanner = session.isSharing && session.userId === user.id ? (
    <View>
      <GeofenceBanner userId={user.id} isSharing />
      <AiNotice user={user} travelCardId={session.cardId} isSharing />
    </View>
  ) : null;

  return (
    <HomeScreen
      sessionBanner={sessionBanner}
      user={user}
      onCreateCard={() => setScreen('create')}
      onStartTracking={(card) => { setActiveCard(card); setScreen('tracking'); }}
    />
  );
}

const s = StyleSheet.create({
  splash: { flex: 1, backgroundColor: '#F2F7F3', alignItems: 'center', justifyContent: 'center' },
});
