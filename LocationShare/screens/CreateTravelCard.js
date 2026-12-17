import React, { useState, useEffect } from 'react';
import PlaceField from '../components/PlaceField';
import { summarizeRisk, worstSeverity, SEVERITY_ORDER } from '../lib/placeRisk';
import { View, TouchableOpacity, ScrollView, StyleSheet, ActivityIndicator, Platform, Alert, Modal, Switch, KeyboardAvoidingView } from 'react-native';
import { Text, TextInput } from '../components/Text';
import { StatusBar } from 'expo-status-bar';
import * as DocumentPicker from 'expo-document-picker';
import { Ionicons, Feather } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import * as ImageManipulator from 'expo-image-manipulator';
import { supabase } from '../lib/supabase';
import { checkIdNumberFormat } from '../utils/idValidation';
import { compareDocument } from '../lib/docVerify';
import * as Crypto from 'expo-crypto';
import { validateKeyword } from '../lib/voiceKeyword';
import { saveVoiceKeyword } from '../lib/voiceSecret';
import { estimateTrip, estimateMultiModeTrip, MODES, MODE_KEYS, formatDuration, haversineKm, parseHHMM } from '../lib/tripEstimate';
import { validateReturnDate } from '../lib/returnTrip';
import { TOP_INSET } from '../lib/ui';

const STEPS = ['Notice', 'Details', 'Trip', 'Contacts'];

// One leg per consecutive pair of located places. `routed` = [{km, min}] from OSRM, same order.
function buildLegs(points, routed) {
  const out = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i], b = points[i + 1];
    const straightKm = haversineKm({ lat: a.lat, lon: a.lon }, { lat: b.lat, lon: b.lon });
    const r = routed?.length === points.length - 1 ? routed[i] : null;
    out.push({ from: a.name, to: b.name, straightKm, roadKm: r?.km, roadMin: r?.min });
  }
  return out;
}

function toDbDate(d) {
  if (!d) return '';
  return d.toISOString().split('T')[0];
}

function toDisplayDate(d) {
  if (!d) return 'Select date';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

// Departure time is stored as a 'HH:MM' string (what the ETA engine and the database expect), but is
// now picked from a clock. These convert between the string and the Date the picker works with.
function hhmmToDate(hhmm) {
  const d = new Date();
  const m = parseHHMM(hhmm);
  d.setHours(m == null ? 7 : Math.floor(m / 60), m == null ? 0 : m % 60, 0, 0);
  return d;
}
function dateToHHMM(d) {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function toDisplayTime(hhmm) {
  const m = parseHHMM(hhmm);
  if (m == null) return 'Select time';
  return hhmmToDate(hhmm).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}

export default function CreateTravelCard({ user, onDone, onBack }) {
  const [step, setStep]     = useState(0);
  const [saving, setSaving] = useState(false);

  const [fullName, setFullName]     = useState(user.user_metadata?.full_name || '');
  const [mobile, setMobile]         = useState('');
  const [docType, setDocType]       = useState('');
  const [docFile, setDocFile]       = useState(null);
  const [idNumber, setIdNumber]     = useState('');

  // { status: 'idle' | 'checking' | 'done' | 'error', verdict?, confidence?,
  //   reasoning?, nameMatch?, message? }
  const [verification, setVerification]     = useState({ status: 'idle' });
  const [verifyOverride, setVerifyOverride] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(false);   // voice-keyword SOS (the phrase never leaves this phone)
  const [voicePhrase, setVoicePhrase]   = useState('');
  const [docText, setDocText] = useState({ status: 'idle' });   // { status, text, source } from the server, read once per file

  const [startDate, setStartDate]         = useState(null);
  const [endDate, setEndDate]             = useState(null);
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [showEndPicker, setShowEndPicker]     = useState(false);
  // Transport + optional return trip
  const [transportMode, setTransportMode]   = useState('car');
  // Same transport the whole way (default), or a different mode per leg + for the return.
  const [sameTransport, setSameTransport]   = useState(true);
  const [legModes, setLegModes]             = useState({});       // { leg0: 'train', leg1: 'car', return: 'flight' }
  const setLegMode = (key, mode) => setLegModes(prev => ({ ...prev, [key]: mode }));
  const [departureTime, setDepartureTime]   = useState('');      // 'HH:MM', optional
  const [showDeparturePicker, setShowDeparturePicker] = useState(false);
  const [returnDate, setReturnDate]         = useState(null);    // optional
  const [showReturnPicker, setShowReturnPicker] = useState(false);

  // Trip structure: start point and final destination are required and
  // always occupy the first/last position; intermediate stops are optional.
  // On submit these get flattened into one ordered `places` array —
  // [start, ...waypoints, destination] — which is exactly the shape every
  // other screen (Sidebar, MapView, DevicePanel) already expects and
  // displays as "A -> B -> C", so nothing downstream needs to change. It's
  // also exactly the expected-route data the anomaly-detection pipeline
  // needs to know a stop at one of these places is planned, not a
  // deviation.
  const [startPoint, setStartPoint]             = useState('');
  const [finalDestination, setFinalDestination] = useState('');
  const [waypoints, setWaypoints]               = useState([]);
  // Place chosen from the search box + its safety check: { place, risk, loading, error } | null.
  // `stops` runs parallel to `waypoints`.
  const [placeInfo, setPlaceInfo] = useState({ start: null, dest: null, stops: [] });
  const setStopInfo = (i, v) => setPlaceInfo(p => { const stops = [...p.stops]; stops[i] = v; return { ...p, stops }; });

  // You are always travelling (added automatically as Person 1 on submit). This list is the OTHERS
  // coming with you.
  const [companions, setCompanions] = useState([]);
  const [emergency, setEmergency]   = useState([
    { name: '', phone: '' },
    { name: '', phone: '' },
    { name: '', phone: '' },
  ]);

  async function pickDocument() {
    // copyToCacheDirectory must be explicit, not left to the default —
    // Expo's own docs warn that without it, expo-file-system can fail to
    // read the picked file immediately afterward (exactly the "isn't
    // readable" IOException this was hitting), because the copy into the
    // app's cache isn't guaranteed to have finished by the time
    // getDocumentAsync's promise resolves otherwise.
    const result = await DocumentPicker.getDocumentAsync({
      type: ['image/*', 'application/pdf'],
      copyToCacheDirectory: true,
    });
    if (!result.canceled && result.assets?.[0]) {
      setDocFile(result.assets[0]);
      setVerification({ status: 'idle' });
      setVerifyOverride(false);
      readDocument(result.assets[0]);
    }
  }

  // The document is READ once, when it is picked (server: PDF text / OCR, AI only as a last resort). Name, mobile and ID
  // number are then compared LOCALLY and instantly (lib/docVerify.js), so editing a field or switching the ID type
  // never sends another request. (Previously every change re-ran a metered vision-model call, which exhausted the token
  // budget so the next upload could not be verified.)
  async function readDocument(file) {
    setDocText({ status: 'reading' });
    try {
      let sourceUri = file.uri;
      let sourceMimeType = file.mimeType;
      // Photos are shrunk (OCR does not need more than ~1600 px). PDFs go as they are: their text layer is free.
      if (sourceMimeType !== 'application/pdf') {
        const manipulated = await ImageManipulator.manipulateAsync(
          file.uri, [{ resize: { width: 1600 } }], { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG }
        );
        sourceUri = manipulated.uri;
        sourceMimeType = 'image/jpeg';
      }
      const blob = await (await fetch(sourceUri)).blob();
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = reject;
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.readAsDataURL(blob);
      });
      const { data, error } = await supabase.functions.invoke('verify-document', {
        body: { fileBase64: base64, mimeType: sourceMimeType },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setDocText({ status: 'done', text: data?.text || '', source: data?.source || 'none', reason: data?.reason });
    } catch (e) {
      console.error('readDocument failed:', e?.message ?? e);
      // Fail open: a hiccup in the automatic check is not evidence the document is invalid.
      setDocText({ status: 'error' });
    }
  }

  // Cheap, local, runs on every edit.
  useEffect(() => {
    if (!docFile || !docType) { setVerification({ status: 'idle' }); return; }
    if (docText.status === 'reading') { setVerification({ status: 'checking' }); return; }
    if (docText.status === 'error') {
      setVerification({ status: 'error', message: 'Automatic check unavailable right now -- continuing without it.' });
      return;
    }
    if (docText.status !== 'done') return;
    const r = compareDocument({ text: docText.text }, { docType, fullName, mobile, idNumber });
    setVerification({ status: 'done', ...r });
  }, [docText, docFile, docType, fullName, mobile, idNumber]);

  const verificationBlocksContinue =
    verification.status === 'done' &&
    (verification.verdict === 'likely_invalid' || verification.idNumberMatch === false || verification.mobileMatch === false) &&
    !verifyOverride;

  async function handleSubmit() {
    const validEmergency = emergency.filter(c => c.name.trim() && c.phone.trim());
    if (validEmergency.length < 3) {
      Alert.alert('Required', 'Please add at least 3 emergency contacts.'); return;
    }
    let voiceCheck = null;
    if (voiceEnabled) {
      voiceCheck = validateKeyword(voicePhrase);
      if (!voiceCheck.ok) { Alert.alert('Voice SOS phrase', voiceCheck.reason); return; }
    }
    setSaving(true);
    try {
      const cardId = Crypto.randomUUID();
      let documentUrl = null;
      if (docFile) {
        const ext  = docFile.name.split('.').pop();
        const path = `${user.id}/${Date.now()}.${ext}`;
        const response = await fetch(docFile.uri);
        const blob = await response.blob();
        const { error: uploadError } = await supabase.storage
          .from('travel-documents').upload(path, blob, { contentType: docFile.mimeType });
        if (!uploadError) documentUrl = path;
      }

      const places = [startPoint.trim(), ...waypoints.map(w => w.trim()).filter(Boolean), finalDestination.trim()]
        .filter(Boolean);

      // Structured copy of each place (coordinates + a short risk summary). `places` below is
      // unchanged, so the dashboard and scoring service keep working exactly as before.
      const placeDetails = [
        { text: startPoint, info: placeInfo.start },
        ...waypoints.map((w, i) => ({ text: w, info: placeInfo.stops[i] })),
        { text: finalDestination, info: placeInfo.dest },
      ].filter(x => x.text.trim()).map(x => x.info?.place
        ? { name: x.text.trim(), place_id: x.info.place.id, lat: x.info.place.lat, lon: x.info.place.lon,
            state: x.info.place.state, district: x.info.place.district, risk: summarizeRisk(x.info.risk),
            ...(x.info.place.current ? { current: true, accuracy_m: x.info.place.accuracy_m } : {}) }
        : { name: x.text.trim(), verified: false });

      // Compute planned driving route polyline from waypoints
      let plannedRoute = null;
      const validWaypoints = placeDetails.filter(p => p.lat != null && p.lon != null);
      if (validWaypoints.length >= 2) {
        try {
          const coords = validWaypoints.map(p => `${p.lon.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
          const osrmRes = await fetch(`https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson`);
          if (osrmRes.ok) {
            const osrmData = await osrmRes.json();
            if (osrmData.code === 'Ok' && osrmData.routes?.length) {
              const r0 = osrmData.routes[0];
              const coordsList = r0.geometry?.coordinates || [];
              plannedRoute = {
                polyline: coordsList.map(c => [c[1], c[0]]), // [lat, lon]
                legs: (r0.legs || []).map(l => ({ km: l.distance / 1000, min: l.duration / 60 })),
                distance_km: Math.round(r0.distance / 100) / 10,
                duration_hours: Math.round((r0.duration / 3600) * 10) / 10,
                source: 'osrm',
              };
            }
          }
        } catch {
          plannedRoute = {
            polyline: validWaypoints.map(p => [p.lat, p.lon]),
            source: 'fallback_direct',
          };
        }
      }

      if (plannedRoute) {
        placeDetails.push({ _type: 'planned_route', ...plannedRoute });
      }

      // Time estimate. Road legs come from the routing result when we have it (OSRM returns one leg
      // per consecutive pair); otherwise straight-line distance is used. With per-leg transport the
      // estimate sums each leg under its own mode.
      const modeFor = (key) => legModes[key] || transportMode;
      const outboundLegs = buildLegs(validWaypoints, plannedRoute?.legs);
      // transport_legs: one entry per outbound leg, plus the return leg (destination -> start) when a
      // return trip is planned. Only stored when transport actually varies.
      const transportLegs = [
        ...outboundLegs.map((leg, i) => ({ from: leg.from, to: leg.to, mode: modeFor(`leg${i}`) })),
        ...(returnDate && validWaypoints.length >= 2
          ? [{ from: validWaypoints[validWaypoints.length - 1].name, to: validWaypoints[0].name, mode: modeFor('return'), leg: 'return' }]
          : []),
      ];
      const etaPlan = sameTransport
        ? estimateTrip({ mode: transportMode, departureTime: departureTime.trim() || null, legs: outboundLegs })
        : estimateMultiModeTrip({
            departureTime: departureTime.trim() || null,
            legs: outboundLegs.map((leg, i) => ({ ...leg, mode: modeFor(`leg${i}`) })),
          });

      const cardPayload = {
        user_id: user.id, full_name: fullName, mobile,
        document_type: docType, document_url: documentUrl,
        id_number: idNumber.trim() || null,
        document_id_number_match: verification.status === 'done' ? (verification.idNumberMatch ?? null) : null,
        document_verdict: verification.status === 'done' ? verification.verdict : null,
        document_confidence: verification.status === 'done' ? verification.confidence : null,
        document_reasoning: verification.status === 'done' ? verification.reasoning : null,
        start_date: toDbDate(startDate), end_date: toDbDate(endDate),
        places,
        place_details: placeDetails,
        planned_route: plannedRoute,
        transport_mode: sameTransport ? transportMode : (transportLegs[0]?.mode || transportMode),
        same_transport: sameTransport,
        transport_legs: sameTransport ? null : transportLegs,
        departure_time: parseHHMM(departureTime) != null ? departureTime.trim() : null,
        eta_plan: etaPlan,
        return_date: returnDate ? toDbDate(returnDate) : null,
        // You are Person 1; the rest of the list are the others travelling with you.
        companions: [{ name: fullName.trim(), phone: mobile.trim(), self: true }, ...companions.filter(c => c.name.trim())],
        emergency_contacts: validEmergency,
        disclaimer_accepted: true, status: 'upcoming',
        // the id is chosen here so the voice phrase can be saved on this phone under it
        id: cardId,
        ...(voiceEnabled ? { voice_sos_enabled: true } : {}),
      };

      let { error } = await supabase.from('travel_cards').insert(cardPayload);
      // Older database (migration not applied yet): drop whichever optional column it does not know.
      for (let i = 0; error?.message && i < 8; i++) {
        const col = ['planned_route', 'transport_mode', 'same_transport', 'transport_legs', 'departure_time', 'eta_plan', 'return_date', 'voice_sos_enabled']
          .find(c => error.message.includes(c) && c in cardPayload);
        if (!col) break;
        delete cardPayload[col];
        ({ error } = await supabase.from('travel_cards').insert(cardPayload));
      }
      if (!error && voiceEnabled && voiceCheck?.ok) await saveVoiceKeyword(cardId, voicePhrase).catch(() => {});
      if (error) Alert.alert('Error', error.message);
      else Alert.alert(
        'Travel card created',
        'Your journey is registered. Stay safe.',
        [{ text: 'Done', onPress: onDone }]
      );
    } catch {
      Alert.alert('Error', 'Something went wrong. Please try again.');
    }
    setSaving(false);
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#F2F7F3' }}>
      <StatusBar style="dark" />

      {/* Top bar */}
      <View style={s.topBar}>
        <TouchableOpacity
          style={s.backBtn}
          onPress={step === 0 ? onBack : () => setStep(v => v - 1)}
        >
          <Feather name="arrow-left" size={18} color="#1B4332" />
        </TouchableOpacity>
        <Text style={s.topTitle}>{STEPS[step]}</Text>
        {step > 0
          ? <Text style={s.stepCount}>{step} / {STEPS.length - 1}</Text>
          : <View style={{ width: 40 }} />
        }
      </View>

      {/* Progress bar */}
      {step > 0 && (
        <View style={s.progressTrack}>
          <View style={[s.progressFill, { width: `${(step / (STEPS.length - 1)) * 100}%` }]} />
        </View>
      )}

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 0}
      >
      <ScrollView
        contentContainerStyle={{ padding: 24, paddingBottom: 140 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        showsVerticalScrollIndicator={false}
      >
        {/* STEP 0 -- Disclaimer */}
        {step === 0 && (
          <View>
            <View style={s.disclaimerIconWrap}>
              <Ionicons name="shield-checkmark" size={36} color="#1B4332" />
            </View>
            <Text style={s.pageTitle}>Safety Notice</Text>
            <Text style={s.pageDesc}>Please read before proceeding</Text>

            {[
              { icon: 'navigation',  title: 'Location Access',    desc: 'Your real-time GPS location will be tracked throughout your journey to ensure your safety.' },
              { icon: 'alert-triangle', title: 'Anomaly Detection', desc: 'Our system monitors for route deviations and will alert your emergency contacts.' },
              { icon: 'phone-call',  title: 'Emergency Actions',  desc: 'In detected emergencies, your registered contacts will be notified immediately.' },
              { icon: 'lock',        title: 'Data Privacy',       desc: 'Your location data is encrypted and only shared with your designated contacts.' },
            ].map((item, i) => (
              <View key={i} style={s.disclaimerCard}>
                <View style={s.disclaimerCardIcon}>
                  <Feather name={item.icon} size={18} color="#1B4332" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.disclaimerCardTitle}>{item.title}</Text>
                  <Text style={s.disclaimerCardDesc}>{item.desc}</Text>
                </View>
              </View>
            ))}

            <TouchableOpacity style={s.agreeBtn} onPress={() => setStep(1)} activeOpacity={0.9}>
              <Text style={s.agreeBtnText}>I understand and agree</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.declineBtn} onPress={onBack}>
              <Text style={s.declineBtnText}>Go back</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* STEP 1 -- Personal details */}
        {step === 1 && (
          <View>
            <Text style={s.pageTitle}>Personal Details</Text>
            <Text style={s.pageDesc}>We need to verify your identity for safety purposes</Text>

            <FLabel text="Full Name" />
            <FInput value={fullName} onChange={setFullName} placeholder="As per your ID" />

            <FLabel text="Mobile Number" />
            <FInput value={mobile} onChange={setMobile} placeholder="+91 9876543210" keyboard="phone-pad" />

            <FLabel text="Government ID Type" />
            <View style={s.chipRow}>
              {['Aadhaar', 'PAN Card', 'Passport', 'Voter ID'].map(type => (
                <TouchableOpacity
                  key={type}
                  style={[s.chip, docType === type && s.chipActive]}
                  onPress={() => setDocType(type)}
                >
                  {docType === type && <Feather name="check" size={14} color="#067F38" />}
                  <Text style={[s.chipText, docType === type && s.chipTextActive]}>{type}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {docType ? (
              <>
                <FLabel text={`${docType} Number`} />
                <TextInput
                  style={[
                    s.input,
                    idNumber.trim() && !checkIdNumberFormat(docType, idNumber).valid && s.inputInvalid,
                  ]}
                  value={idNumber}
                  onChangeText={setIdNumber}
                  placeholder={docType === 'Aadhaar' ? 'XXXX XXXX XXXX' : docType === 'PAN Card' ? 'ABCDE1234F' : 'ID number'}
                  placeholderTextColor="#A7B8AD"
                  autoCapitalize="characters"
                  keyboardType={docType === 'Aadhaar' ? 'number-pad' : 'default'}
                />
                {idNumber.trim() && !checkIdNumberFormat(docType, idNumber).valid ? (
                  <Text style={s.idFormatError}>{checkIdNumberFormat(docType, idNumber).message}</Text>
                ) : null}
              </>
            ) : null}

            <FLabel text="Upload Document" />
            <TouchableOpacity style={s.uploadBtn} onPress={pickDocument} activeOpacity={0.8}>
              <Feather name={docFile ? 'file' : 'upload'} size={18} color={docFile ? '#1B4332' : '#6F8378'} />
              <Text style={[s.uploadText, docFile && { color: '#1B4332' }]}>
                {docFile ? docFile.name : 'Tap to upload (Image or PDF)'}
              </Text>
            </TouchableOpacity>

            {!docType && docFile && (
              <Text style={s.verifyHint}>Select a document type above to check this upload.</Text>
            )}

            {verification.status === 'checking' && (
              <View style={s.verifyCard}>
                <ActivityIndicator size="small" color="#1B4332" />
                <Text style={s.verifyCheckingText}>Checking document…</Text>
              </View>
            )}

            {verification.status === 'error' && (
              <View style={[s.verifyCard, s.verifyCardMuted]}>
                <Feather name="info" size={15} color="#6F8378" />
                <Text style={s.verifyMutedText}>{verification.message}</Text>
              </View>
            )}

            {verification.status === 'done' && (
              <View style={[
                s.verifyCard,
                verification.verdict === 'likely_genuine' && s.verifyCardGood,
                verification.verdict === 'uncertain' && s.verifyCardWarn,
                verification.verdict === 'likely_invalid' && s.verifyCardBad,
              ]}>
                <Feather
                  name={verification.verdict === 'likely_genuine' ? 'check-circle'
                    : verification.verdict === 'uncertain' ? 'help-circle' : 'alert-circle'}
                  size={16}
                  color={verification.verdict === 'likely_genuine' ? '#059669'
                    : verification.verdict === 'uncertain' ? '#CA8A04' : '#DC2626'}
                />
                <View style={{ flex: 1 }}>
                  <Text style={[
                    s.verifyTitle,
                    verification.verdict === 'likely_genuine' && { color: '#059669' },
                    verification.verdict === 'uncertain' && { color: '#CA8A04' },
                    verification.verdict === 'likely_invalid' && { color: '#DC2626' },
                  ]}>
                    {verification.verdict === 'likely_genuine' ? `Looks like a valid ${docType}`
                      : verification.verdict === 'uncertain' ? 'Could not confirm automatically'
                      : `Doesn't look like a valid ${docType}`}
                  </Text>
                  <Text style={s.verifyReasoning}>{verification.reasoning}</Text>
                  {verification.nameMatch === false && (
                    <Text style={s.verifyNameWarning}>
                      The name on the document doesn't appear to match "{fullName}".
                    </Text>
                  )}

                  {verification.idNumberMatch === false && (
                    <Text style={s.verifyNameWarning}>
                      The number on the document ({verification.extractedIdNumber || 'unclear'}) doesn't match what you entered.
                    </Text>
                  )}
                  {verification.mobileMatch === false && (
                    <Text style={s.verifyNameWarning}>The mobile number on the document doesn't match the one you entered.</Text>
                  )}
                  {verification.mobileMatch === true && (
                    <Text style={s.verifyIdMatchGood}>Mobile number matches the document.</Text>
                  )}
                  {verification.nameMatch === true && (
                    <Text style={s.verifyIdMatchGood}>Name matches the document.</Text>
                  )}
                  {verification.idNumberMatch === true && (
                    <Text style={s.verifyIdMatchGood}>Document number matches what you entered.</Text>
                  )}

                  {(verification.verdict === 'likely_invalid' || verification.idNumberMatch === false || verification.mobileMatch === false) && (
                    <TouchableOpacity
                      style={s.overrideRow}
                      onPress={() => setVerifyOverride(v => !v)}
                    >
                      <View style={[s.checkbox, verifyOverride && s.checkboxChecked]}>
                        {verifyOverride && <Feather name="check" size={11} color="#fff" />}
                      </View>
                      <Text style={s.overrideText}>
                        I confirm this is correct -- upload anyway
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            )}

            <Text style={s.verifyDisclaimer}>
              This is an automatic first-pass check, not official identity verification --
              it can miss things and occasionally flag genuine documents by mistake.
            </Text>

            <NextBtn
              disabled={verification.status === 'checking' || verificationBlocksContinue}
              onPress={() => {
                if (!fullName.trim() || !mobile.trim() || !docType) {
                  Alert.alert('Required', 'Please fill all fields and select an ID type.'); return;
                }
                if (idNumber.trim() && !checkIdNumberFormat(docType, idNumber).valid) {
                  Alert.alert('Check ID number', checkIdNumberFormat(docType, idNumber).message); return;
                }
                if (verificationBlocksContinue) {
                  const reason = verification.idNumberMatch === false
                    ? "The ID number on the document doesn't match what you entered."
                    : verification.mobileMatch === false
                    ? "The mobile number on the document doesn't match what you entered."
                    : "This doesn't look like a valid document of the selected type.";
                  Alert.alert(
                    'Document check failed',
                    `${reason} Please double check and re-upload if needed, or confirm the checkbox above to continue anyway.`
                  );
                  return;
                }
                setStep(2);
              }}
            />
          </View>
        )}

        {/* STEP 2 -- Trip details */}
        {step === 2 && (
          <View>
            <Text style={s.pageTitle}>Trip Details</Text>
            <Text style={s.pageDesc}>Help us monitor your journey for anomalies</Text>

            <View style={{ flexDirection: 'row', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <FLabel text="Start Date" />
                <DateField
                  value={startDate}
                  onPress={() => setShowStartPicker(true)}
                />
              </View>
              <View style={{ flex: 1 }}>
                <FLabel text="End Date" />
                <DateField
                  value={endDate}
                  onPress={() => {
                    if (!startDate) {
                      Alert.alert('Pick a start date first', 'Choose your start date before the end date.');
                      return;
                    }
                    setShowEndPicker(true);
                  }}
                />
              </View>
            </View>
            <Text style={s.hintText}>
              End date is the last day of your trip — the day you expect to be back home.
            </Text>

            <DatePickerSheet
              visible={showStartPicker}
              value={startDate || new Date()}
              minimumDate={new Date()}
              onClose={() => setShowStartPicker(false)}
              onChange={(d) => {
                setStartDate(d);
                if (endDate && endDate < d) setEndDate(null);
              }}
            />
            <DatePickerSheet
              visible={showEndPicker}
              value={endDate || startDate || new Date()}
              minimumDate={startDate || new Date()}
              onClose={() => setShowEndPicker(false)}
              onChange={setEndDate}
            />

            {/* Same mode the whole way (default), or a different mode per leg + for the return. */}
            <View style={s.sameRow}>
              <View style={{ flex: 1 }}>
                <Text style={s.sameLabel}>Same transport the whole way</Text>
                <Text style={s.sameHint}>Turn off if the mode changes on the way or coming back.</Text>
              </View>
              <Switch value={sameTransport} onValueChange={setSameTransport} trackColor={{ true: '#1B4332' }} />
            </View>

            {sameTransport ? (
              <>
                <FLabel text="How are you travelling?" />
                <View style={s.chipRow}>
                  {MODE_KEYS.map(k => (
                    <TouchableOpacity key={k} style={[s.chip, transportMode === k && s.chipActive]}
                      onPress={() => setTransportMode(k)} activeOpacity={0.8}>
                      <Text style={[s.chipText, transportMode === k && s.chipTextActive]}>{MODES[k].label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            ) : (
              <View style={s.legHintBox}>
                <Feather name="git-branch" size={14} color="#52796F" />
                <Text style={s.legHintText}>
                  You'll pick the transport for each leg under “Transport for each leg”, below your route.
                </Text>
              </View>
            )}

            <FLabel text="Departure time (optional)" />
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
              <View style={{ flex: 1 }}>
                <TimeField value={departureTime} onPress={() => setShowDeparturePicker(true)} />
              </View>
              {!!departureTime && (
                <TouchableOpacity onPress={() => setDepartureTime('')} hitSlop={10}>
                  <Text style={s.chipText}>Clear</Text>
                </TouchableOpacity>
              )}
            </View>
            <DatePickerSheet
              visible={showDeparturePicker}
              mode="time"
              value={hhmmToDate(departureTime)}
              onClose={() => setShowDeparturePicker(false)}
              onChange={(d) => setDepartureTime(dateToHHMM(d))}
            />

            {(() => {
              const pts = [placeInfo.start, ...placeInfo.stops, placeInfo.dest]
                .map(i => i?.place).filter(p => p && p.lat != null && p.lon != null)
                .map(p => ({ name: p.name, lat: p.lat, lon: p.lon }));
              if (pts.length < 2) return null;
              const legs = buildLegs(pts);
              const est = sameTransport
                ? estimateTrip({ mode: transportMode, departureTime: departureTime.trim() || null, legs })
                : estimateMultiModeTrip({
                    departureTime: departureTime.trim() || null,
                    legs: legs.map((leg, i) => ({ ...leg, mode: legModes[`leg${i}`] || transportMode })),
                  });
              if (!est) return null;
              return (
                <View style={s.etaBox}>
                  <Text style={s.etaTitle}>About {formatDuration(est.total_min)} door to door</Text>
                  <Text style={s.etaText}>
                    {formatDuration(est.moving_min)} travelling
                    {est.break_min ? ` + ${formatDuration(est.break_min)} for ${est.breaks.length} planned stops (meals, rest)` : ''}
                    {est.buffer_min ? ` + ${est.buffer_min} min boarding buffer` : ''}.
                    {est.overnight_halts ? ` Includes ${est.overnight_halts} overnight halt(s).` : ''}
                    {' '}Rough straight-line estimate; road routing refines it when you submit.
                    Normal stops like these will not be flagged as unusual.
                  </Text>
                </View>
              );
            })()}

            <FLabel text="Return date (optional)" />
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
              <View style={{ flex: 1 }}>
                <DateField value={returnDate} onPress={() => {
                  if (!startDate || !endDate) { Alert.alert('Pick your travel dates first', 'The return date must fall inside them.'); return; }
                  setShowReturnPicker(true);
                }} />
              </View>
              {returnDate && (
                <TouchableOpacity onPress={() => setReturnDate(null)} hitSlop={10}>
                  <Text style={s.chipText}>Clear</Text>
                </TouchableOpacity>
              )}
            </View>
            <Text style={s.hintText}>
              The day you start heading back — it must fall within your start and end dates. Tracking pauses
              when you reach your destination and resumes on this date for the way home. Leave empty to be
              tracked continuously until your end date.
            </Text>
            <DatePickerSheet
              visible={showReturnPicker}
              value={returnDate || startDate || new Date()}
              minimumDate={startDate || new Date()}
              onClose={() => setShowReturnPicker(false)}
              onChange={setReturnDate}
            />

            <FLabel text="Start Point" />
            <PlaceField
              value={startPoint} onChangeText={setStartPoint}
              info={placeInfo.start} onInfoChange={v => setPlaceInfo(p => ({ ...p, start: v }))}
              allowCurrentLocation skipRiskCheck
              startDate={startDate} endDate={endDate}
              placeholder="Where does your trip begin? (search a city or place)"
            />

            <FLabel text="Intermediate Stops" />
            <Text style={s.subDesc}>
              Places you'll pass through before your final destination -- stopping here won't
              be flagged as unusual
            </Text>
            {waypoints.map((stop, i) => (
              <View key={i} style={[s.listRow, { alignItems: 'flex-start' }]}>
                <View style={[s.listNum, { marginTop: 14 }]}><Text style={s.listNumText}>{i + 1}</Text></View>
                <PlaceField
                  style={{ flex: 1 }}
                  value={stop}
                  onChangeText={tx => { const n = [...waypoints]; n[i] = tx; setWaypoints(n); }}
                  info={placeInfo.stops[i] ?? null} onInfoChange={v => setStopInfo(i, v)}
                  startDate={startDate} endDate={endDate}
                  placeholder={`Stop ${i + 1} (search a place)`}
                />
                <TouchableOpacity style={[s.removeCircle, { marginTop: 14 }]}
                  onPress={() => {
                    setWaypoints(waypoints.filter((_, j) => j !== i));
                    setPlaceInfo(p => ({ ...p, stops: p.stops.filter((_, j) => j !== i) }));
                  }}>
                  <Feather name="x" size={12} color="#DC2626" />
                </TouchableOpacity>
              </View>
            ))}
            <AddRowBtn label="Add intermediate stop" onPress={() => setWaypoints([...waypoints, ''])} />

            <FLabel text="Final Destination" />
            <PlaceField
              value={finalDestination} onChangeText={setFinalDestination}
              info={placeInfo.dest} onInfoChange={v => setPlaceInfo(p => ({ ...p, dest: v }))}
              startDate={startDate} endDate={endDate}
              placeholder="Where does your trip end? (search a city or place)"
            />

            {/* Per-leg transport — only when "same transport the whole way" is off. Legs are built
                from the places picked from search, plus a return leg when a return date is set. */}
            {!sameTransport && (() => {
              const pts = [placeInfo.start, ...placeInfo.stops, placeInfo.dest]
                .map(i => i?.place).filter(p => p && p.lat != null && p.lon != null)
                .map(p => ({ name: p.name }));
              if (pts.length < 2) {
                return (
                  <View style={s.legHintBox}>
                    <Feather name="info" size={14} color="#52796F" />
                    <Text style={s.legHintText}>
                      Pick at least two places from the search suggestions above to choose transport per leg.
                    </Text>
                  </View>
                );
              }
              const segs = [];
              for (let i = 0; i + 1 < pts.length; i++) segs.push({ key: `leg${i}`, from: pts[i].name, to: pts[i + 1].name });
              if (returnDate) segs.push({ key: 'return', from: pts[pts.length - 1].name, to: pts[0].name, isReturn: true });
              return (
                <>
                  <FLabel text="Transport for each leg" />
                  {segs.map(seg => (
                    <View key={seg.key} style={s.legCard}>
                      <Text style={s.legTitle} numberOfLines={2}>
                        {seg.isReturn ? 'Return · ' : ''}{seg.from} → {seg.to}
                      </Text>
                      <ModePicker value={legModes[seg.key] || transportMode} onChange={(m) => setLegMode(seg.key, m)} />
                    </View>
                  ))}
                </>
              );
            })()}

            <FLabel text="Travel Companions" />
            <Text style={s.subDesc}>You're added automatically as Person 1. Add anyone else coming with you.</Text>
            {/* Person 1 is always you (from your details above). */}
            <View style={s.groupCard}>
              <View style={s.groupCardHeader}>
                <View style={s.groupCardTitleRow}>
                  <Feather name="user" size={14} color="#1B4332" />
                  <Text style={s.groupCardTitle}>Person 1 · You</Text>
                </View>
              </View>
              <Text style={s.selfName}>{fullName.trim() || 'Your name (from your details)'}</Text>
              <Text style={s.selfPhone}>{mobile.trim() || 'Your mobile (from your details)'}</Text>
            </View>
            {companions.map((c, i) => (
              <View key={i} style={s.groupCard}>
                <View style={s.groupCardHeader}>
                  <Text style={s.groupCardTitle}>Person {i + 2}</Text>
                  <TouchableOpacity style={s.removeInlineBtn}
                    onPress={() => setCompanions(companions.filter((_, j) => j !== i))}>
                    <Feather name="trash-2" size={13} color="#DC2626" />
                    <Text style={s.removeInlineBtnText}>Remove</Text>
                  </TouchableOpacity>
                </View>
                <FInput value={c.name} onChange={t => { const n = [...companions]; n[i].name = t; setCompanions(n); }} placeholder="Full name" />
                <FInput value={c.phone} onChange={t => { const n = [...companions]; n[i].phone = t; setCompanions(n); }} placeholder="Phone number" keyboard="phone-pad" />
              </View>
            ))}
            <AddRowBtn label="Add companion" onPress={() => setCompanions([...companions, { name: '', phone: '' }])} />

            <NextBtn onPress={() => {
              if (!startDate || !endDate) { Alert.alert('Required', 'Please select travel dates.'); return; }
              if (!startPoint.trim() || !finalDestination.trim()) {
                Alert.alert('Required', 'Please enter a start point and final destination.'); return;
              }
              if (departureTime.trim() && parseHHMM(departureTime) == null) {
                Alert.alert('Departure time', 'Use 24-hour HH:MM, for example 06:30, or leave it empty.'); return;
              }
              const retErr = validateReturnDate({
                startYmd: toDbDate(startDate), endYmd: toDbDate(endDate),
                returnYmd: returnDate ? toDbDate(returnDate) : null,
                destinationHasCoords: placeInfo.dest?.place?.lat != null && placeInfo.dest?.place?.lon != null,
              });
              if (retErr) { Alert.alert('Return trip', retErr); return; }
              // Serious warnings do not block the trip, but the traveller must see them first.
              const checks = [placeInfo.start, ...placeInfo.stops, placeInfo.dest].filter(i => i?.risk);
              const serious = checks.filter(i => ['warning', 'danger'].includes(worstSeverity(i.risk)));
              if (serious.length) {
                const lines = serious.map(i => {
                  const top = i.risk.warnings.find(w => SEVERITY_ORDER[w.severity] >= 2);
                  return `• ${i.place.name}: ${top?.title ?? 'serious warning'}`;
                }).join('\n');
                Alert.alert(
                  'Safety warnings for your trip',
                  `${lines}\n\nPlease read them on this page. You can continue, but consider changing your dates or plans.`,
                  [
                    { text: 'Review', style: 'cancel' },
                    { text: 'Continue anyway', onPress: () => setStep(3) },
                  ]
                );
                return;
              }
              setStep(3);
            }} />
          </View>
        )}

        {/* STEP 3 -- Emergency contacts */}
        {step === 3 && (
          <View>
            <Text style={s.pageTitle}>Emergency Contacts</Text>
            <Text style={s.pageDesc}>Minimum 3 contacts who will be notified in emergencies</Text>

            {emergency.map((c, i) => (
              <View key={i} style={[s.groupCard, s.groupCardEmergency]}>
                <View style={s.groupCardHeader}>
                  <View style={s.groupCardTitleRow}>
                    <View style={s.ecNum}><Text style={s.ecNumText}>{i + 1}</Text></View>
                    <Text style={s.groupCardTitle}>Contact {i + 1}{i < 3 ? ' · Required' : ''}</Text>
                  </View>
                  {i >= 3 && (
                    <TouchableOpacity style={s.removeInlineBtn}
                      onPress={() => setEmergency(emergency.filter((_, j) => j !== i))}>
                      <Feather name="trash-2" size={13} color="#DC2626" />
                      <Text style={s.removeInlineBtnText}>Remove</Text>
                    </TouchableOpacity>
                  )}
                </View>
                <FInput value={c.name} onChange={t => { const n = [...emergency]; n[i].name = t; setEmergency(n); }} placeholder="Contact name" />
                <FInput value={c.phone} onChange={t => { const n = [...emergency]; n[i].phone = t; setEmergency(n); }} placeholder="Phone number" keyboard="phone-pad" />
              </View>
            ))}
            <AddRowBtn label="Add more contacts" onPress={() => setEmergency([...emergency, { name: '', phone: '' }])} />

            {/* Voice SOS */}
            <View style={s.groupCard}>
              <View style={s.groupCardHeader}>
                <View style={s.groupCardTitleRow}>
                  <Feather name="mic" size={16} color="#1B4332" />
                  <Text style={s.groupCardTitle}>Voice SOS (optional)</Text>
                </View>
                <Switch value={voiceEnabled} onValueChange={setVoiceEnabled} trackColor={{ true: '#1B4332' }} />
              </View>
              <Text style={s.pageDesc}>
                Start an SOS hands-free by saying a secret phrase twice. You arm it for 15, 30 or 60 minutes from the journey
                screen, so the microphone is never on all the time. You get 10 seconds to cancel.
              </Text>
              {voiceEnabled && (
                <>
                  <FInput value={voicePhrase} onChange={setVoicePhrase} placeholder="Secret phrase, e.g. purple elephant" />
                  <Text style={s.pageDesc}>
                    Choose an unusual word or 2 to 3 words (not "help"). The phrase is stored only on this phone: it is never
                    uploaded and nobody else, including the safety team, can see it.
                  </Text>
                </>
              )}
            </View>

            {/* Summary */}
            <View style={s.summaryCard}>
              <View style={s.summaryHeader}>
                <Feather name="clipboard" size={16} color="#52796F" />
                <Text style={s.summaryTitle}>Summary</Text>
              </View>
              {[
                { label: 'Name',               value: fullName },
                { label: 'Mobile',             value: mobile },
                { label: 'Document',           value: idNumber.trim() ? `${docType} (${idNumber.trim()})` : docType },
                { label: 'Dates',              value: `${toDisplayDate(startDate)} -> ${toDisplayDate(endDate)}` },
                { label: 'Travelling by',      value: MODES[transportMode].label },
                ...(returnDate ? [{ label: 'Heading back', value: toDisplayDate(returnDate) }] : []),
                { label: 'Route',               value: [startPoint, ...waypoints.filter(Boolean), finalDestination].filter(Boolean).join(' -> ') || '--' },
                { label: 'Emergency contacts', value: `${emergency.filter(c => c.name && c.phone).length} added` },
              ].map((row, i) => (
                <View key={i} style={s.summaryRow}>
                  <Text style={s.summaryLabel}>{row.label}</Text>
                  <Text style={s.summaryValue}>{row.value}</Text>
                </View>
              ))}
            </View>

            <TouchableOpacity style={s.submitBtn} onPress={handleSubmit} disabled={saving} activeOpacity={0.9}>
              {saving
                ? <ActivityIndicator color="#fff" size="small" />
                : (
                  <View style={s.submitBtnInner}>
                    <Ionicons name="shield-checkmark" size={18} color="#fff" />
                    <Text style={s.submitBtnText}>Create Travel Card</Text>
                  </View>
                )
              }
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

function FLabel({ text }) { return <Text style={s.label}>{text}</Text>; }
function FInput({ value, onChange, placeholder, keyboard }) {
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      style={[s.input, focused && s.inputFocused]}
      value={value} onChangeText={onChange}
      placeholder={placeholder} placeholderTextColor="#A7B8AD"
      keyboardType={keyboard || 'default'}
      autoCapitalize="none" autoCorrect={false}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
    />
  );
}
function DateField({ value, onPress }) {
  return (
    <TouchableOpacity style={s.dateBtn} onPress={onPress} activeOpacity={0.8}>
      <Feather name="calendar" size={15} color={value ? '#1B4332' : '#6F8378'} />
      <Text style={[s.dateBtnText, value && { color: '#0F2118', fontWeight: '600' }]}>
        {toDisplayDate(value)}
      </Text>
    </TouchableOpacity>
  );
}
// Android's native date/time dialog dismisses itself on selection; iOS's inline/spinner
// picker doesn't, so it needs an explicit sheet with a Done button -- this wraps both behind
// one consistent onChange(date) callback either way. `mode` is 'date' (default) or 'time'.
function DatePickerSheet({ visible, value, minimumDate, onChange, onClose, mode = 'date' }) {
  if (!visible) return null;

  if (Platform.OS === 'android') {
    return (
      <DateTimePicker
        value={value}
        mode={mode}
        display="default"
        is24Hour={false}
        minimumDate={mode === 'date' ? minimumDate : undefined}
        onChange={(event, selected) => {
          onClose();
          if (event.type === 'set' && selected) onChange(selected);
        }}
      />
    );
  }

  return (
    <Modal transparent animationType="slide" visible={visible} onRequestClose={onClose}>
      <View style={s.pickerOverlay}>
        <View style={s.pickerSheet}>
          <DateTimePicker
            value={value}
            mode={mode}
            display={mode === 'time' ? 'spinner' : 'inline'}
            minimumDate={mode === 'date' ? minimumDate : undefined}
            onChange={(event, selected) => { if (selected) onChange(selected); }}
          />
          <TouchableOpacity style={s.pickerDoneBtn} onPress={onClose} activeOpacity={0.9}>
            <Text style={s.pickerDoneBtnText}>Done</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}
// Clock-style field for the optional departure time (#1 -- no more free-text HH:MM).
function TimeField({ value, onPress }) {
  return (
    <TouchableOpacity style={s.dateBtn} onPress={onPress} activeOpacity={0.8}>
      <Feather name="clock" size={15} color={value ? '#1B4332' : '#6F8378'} />
      <Text style={[s.dateBtnText, value && { color: '#0F2118', fontWeight: '600' }]}>
        {toDisplayTime(value)}
      </Text>
    </TouchableOpacity>
  );
}
// Compact transport picker used per leg when transport is not the same the whole way.
function ModePicker({ value, onChange }) {
  return (
    <View style={s.legChipRow}>
      {MODE_KEYS.map(k => (
        <TouchableOpacity key={k} style={[s.legChip, value === k && s.chipActive]} onPress={() => onChange(k)} activeOpacity={0.8}>
          <Text style={[s.legChipText, value === k && s.chipTextActive]}>{MODES[k].label}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}
function NextBtn({ onPress, disabled }) {
  return (
    <TouchableOpacity
      style={[s.nextBtn, disabled && s.nextBtnDisabled]}
      onPress={onPress}
      activeOpacity={0.9}
      disabled={disabled}
    >
      <Text style={s.nextBtnText}>Continue</Text>
      <Feather name="arrow-right" size={16} color="#fff" />
    </TouchableOpacity>
  );
}
function AddRowBtn({ label, onPress }) {
  return (
    <TouchableOpacity style={s.addBtn} onPress={onPress} activeOpacity={0.8}>
      <Feather name="plus" size={14} color="#1B4332" />
      <Text style={s.addBtnText}>{label}</Text>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingTop: TOP_INSET, paddingBottom: 14,
  },
  backBtn: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: '#fff',
    alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: '#DAE6DD',
  },
  topTitle: { fontSize: 17, fontWeight: '700', color: '#0F2118' },
  stepCount: { fontSize: 13, fontWeight: '600', color: '#6F8378' },
  progressTrack: { height: 3, backgroundColor: '#DAE6DD', marginHorizontal: 20, borderRadius: 2, marginBottom: 6 },
  progressFill: { height: 3, backgroundColor: '#1B4332', borderRadius: 2 },

  disclaimerIconWrap: {
    width: 72, height: 72, borderRadius: 22, backgroundColor: '#E8F5EB',
    alignItems: 'center', justifyContent: 'center', marginBottom: 20,
    borderWidth: 1.5, borderColor: '#CBE7D2',
  },
  pageTitle: { fontSize: 26, fontWeight: '800', color: '#0F2118', letterSpacing: -0.5, marginBottom: 6 },
  pageDesc:  { fontSize: 14, color: '#6F8378', marginBottom: 24, lineHeight: 20 },

  disclaimerCard: {
    flexDirection: 'row', gap: 14, backgroundColor: '#fff',
    borderRadius: 14, padding: 16, marginBottom: 10, borderWidth: 1, borderColor: '#DAE6DD',
  },
  disclaimerCardIcon: {
    width: 40, height: 40, borderRadius: 12, backgroundColor: '#E8F5EB',
    alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  disclaimerCardTitle: { fontSize: 14, fontWeight: '700', color: '#0F2118', marginBottom: 4 },
  disclaimerCardDesc:  { fontSize: 13, color: '#6F8378', lineHeight: 19 },

  agreeBtn: {
    backgroundColor: '#1B4332', borderRadius: 16, paddingVertical: 16,
    alignItems: 'center', marginTop: 16,
    shadowColor: '#1B4332', shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25, shadowRadius: 10, elevation: 5,
  },
  agreeBtnText:  { color: '#fff', fontSize: 16, fontWeight: '700' },
  declineBtn:    { alignItems: 'center', paddingVertical: 14 },
  declineBtnText:{ fontSize: 14, color: '#6F8378', fontWeight: '500' },

  label:   { fontSize: 12, fontWeight: '600', color: '#7A8C84', marginBottom: 8, marginTop: 4 },
  subDesc: { fontSize: 12, color: '#A7B8AD', marginTop: -4, marginBottom: 12 },
  input: {
    paddingVertical: 13, paddingHorizontal: 16,
    borderWidth: 1.5, borderColor: '#DAE6DD', borderRadius: 12,
    fontSize: 15, color: '#0F2118', backgroundColor: '#fff', marginBottom: 12,
  },
  inputFocused: { borderColor: '#1B4332' },
  inputInvalid: { borderColor: '#DC2626' },
  idFormatError: { fontSize: 12, color: '#DC2626', marginTop: -8, marginBottom: 12 },

  // Chips sit in an even two-column grid; every chip is the same height with icon + label on one line.
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 18 },
  chip: {
    flexGrow: 1, flexBasis: '45%', height: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7,
    paddingHorizontal: 14, borderRadius: 14, borderWidth: 1.5, borderColor: '#DAE6DD', backgroundColor: '#fff',
  },
  chipActive:     { borderColor: '#067F38', backgroundColor: '#E8F5EB' },
  chipText:       { fontSize: 14, fontWeight: '600', color: '#5B7266' },
  chipTextActive: { color: '#0E3B24', fontWeight: '700' },

  uploadBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    padding: 16, borderWidth: 1.5, borderColor: '#DAE6DD',
    borderRadius: 12, borderStyle: 'dashed', backgroundColor: '#F8FBF8', marginBottom: 12,
  },
  uploadText: { fontSize: 14, color: '#6F8378', flex: 1 },

  verifyHint: { fontSize: 12, color: '#CA8A04', marginBottom: 12 },
  verifyCard: {
    flexDirection: 'row', gap: 10, alignItems: 'flex-start',
    padding: 14, borderRadius: 12, borderWidth: 1, marginBottom: 12,
    backgroundColor: '#fff', borderColor: '#DAE6DD',
  },
  verifyCardMuted: { backgroundColor: '#F8FBF8', borderColor: '#DAE6DD' },
  verifyCardGood:  { backgroundColor: '#E8F5EB', borderColor: '#A7F3D0' },
  verifyCardWarn:  { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' },
  verifyCardBad:   { backgroundColor: '#FFF5F5', borderColor: '#FFC9C9' },
  verifyCheckingText: { fontSize: 13, color: '#1B4332', fontWeight: '600' },
  verifyMutedText:    { fontSize: 12, color: '#6F8378', flex: 1 },
  verifyTitle:        { fontSize: 13, fontWeight: '700', marginBottom: 3 },
  verifyReasoning:    { fontSize: 12, color: '#6b7280', lineHeight: 17 },
  verifyNameWarning:  { fontSize: 12, color: '#DC2626', marginTop: 6, fontWeight: '600' },
  verifyIdMatchGood:  { fontSize: 12, color: '#059669', marginTop: 6, fontWeight: '600' },
  verifyDisclaimer:   { fontSize: 11, color: '#A7B8AD', marginBottom: 18, lineHeight: 15 },

  overrideRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  checkbox: {
    width: 18, height: 18, borderRadius: 5, borderWidth: 1.5, borderColor: '#DC2626',
    alignItems: 'center', justifyContent: 'center',
  },
  checkboxChecked: { backgroundColor: '#DC2626' },
  overrideText: { fontSize: 12, color: '#DC2626', fontWeight: '600', flex: 1 },

  sameRow: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#F8FBF8', borderWidth: 1, borderColor: '#DAE6DD', borderRadius: 12, padding: 14, marginBottom: 14, marginTop: 4 },
  sameLabel: { fontSize: 14, fontWeight: '700', color: '#0F2118' },
  sameHint: { fontSize: 12, color: '#6F8378', marginTop: 2 },
  legHintBox: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, backgroundColor: '#F2F8F4', borderWidth: 1, borderColor: '#CFE3D6', borderRadius: 12, padding: 12, marginBottom: 14 },
  legHintText: { flex: 1, fontSize: 12.5, color: '#3D5446', lineHeight: 18 },
  legCard: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#DAE6DD', borderRadius: 12, padding: 12, marginBottom: 10 },
  legTitle: { fontSize: 13, fontWeight: '700', color: '#0F2118', marginBottom: 10 },
  legChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  legChip: { paddingVertical: 7, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1.5, borderColor: '#DAE6DD', backgroundColor: '#F8FBF8' },
  legChipText: { fontSize: 12.5, fontWeight: '600', color: '#5B7266' },
  selfName: { fontSize: 15, fontWeight: '700', color: '#0F2118' },
  selfPhone: { fontSize: 13, color: '#52796F', marginTop: 3 },

  etaBox: { backgroundColor: '#F2F8F4', borderWidth: 1, borderColor: '#CFE3D6', borderRadius: 12, padding: 12, marginTop: 10 },
  etaTitle: { fontSize: 14, color: '#0F3D2A', fontWeight: '700', marginBottom: 2 },
  etaText: { fontSize: 12.5, color: '#3D5446', lineHeight: 18 },
  hintText: { fontSize: 12, color: '#6F8378', marginTop: 6, lineHeight: 17 },
  dateBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingVertical: 13, paddingHorizontal: 16,
    borderWidth: 1.5, borderColor: '#DAE6DD', borderRadius: 12,
    backgroundColor: '#fff', marginBottom: 12,
  },
  dateBtnText: { fontSize: 14, color: '#6F8378' },

  pickerOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.3)' },
  pickerSheet: {
    backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20,
    padding: 16, paddingBottom: Platform.OS === 'ios' ? 32 : 16,
  },
  pickerDoneBtn: {
    backgroundColor: '#1B4332', borderRadius: 12, paddingVertical: 13,
    alignItems: 'center', marginTop: 8,
  },
  pickerDoneBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },

  listRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  listNum: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#1B4332', alignItems: 'center', justifyContent: 'center' },
  listNumText: { fontSize: 12, fontWeight: '700', color: '#fff' },
  removeCircle: {
    width: 28, height: 28, borderRadius: 14, backgroundColor: '#FFF5F5',
    alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#FFC9C9',
  },

  addBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 13, borderRadius: 12,
    borderWidth: 1.5, borderColor: '#1B4332', borderStyle: 'dashed', marginBottom: 20,
  },
  addBtnText: { fontSize: 14, fontWeight: '600', color: '#1B4332' },

  groupCard:          { backgroundColor: '#F8FBF8', borderRadius: 14, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: '#DAE6DD' },
  groupCardEmergency: { borderColor: '#FFC9C9', backgroundColor: '#FFF8F8' },
  groupCardHeader:    { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  groupCardTitleRow:  { flexDirection: 'row', alignItems: 'center', gap: 8 },
  groupCardTitle:     { fontSize: 12, fontWeight: '700', color: '#6F8378', },
  ecNum:     { width: 22, height: 22, borderRadius: 11, backgroundColor: '#FFE4E4', alignItems: 'center', justifyContent: 'center' },
  ecNumText: { fontSize: 11, fontWeight: '700', color: '#DC2626' },
  removeInlineBtn:     { flexDirection: 'row', alignItems: 'center', gap: 4 },
  removeInlineBtnText: { fontSize: 12, color: '#DC2626', fontWeight: '600' },

  summaryCard: {
    backgroundColor: '#fff', borderRadius: 16, padding: 18,
    marginTop: 8, marginBottom: 20, borderWidth: 1, borderColor: '#DAE6DD',
  },
  summaryHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 16 },
  summaryTitle:  { fontSize: 15, fontWeight: '700', color: '#0F2118' },
  summaryRow: {
    flexDirection: 'row', justifyContent: 'space-between',
    paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: '#F2F7F3',
  },
  summaryLabel: { fontSize: 13, color: '#6F8378', fontWeight: '500' },
  summaryValue: { fontSize: 13, color: '#0F2118', fontWeight: '600', flex: 1, textAlign: 'right' },

  nextBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    backgroundColor: '#1B4332', borderRadius: 14, paddingVertical: 15, marginTop: 8,
    shadowColor: '#1B4332', shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22, shadowRadius: 8, elevation: 4,
  },
  nextBtnDisabled: { opacity: 0.5 },
  nextBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },

  submitBtn: {
    backgroundColor: '#1B4332', borderRadius: 16, paddingVertical: 18, alignItems: 'center',
    shadowColor: '#1B4332', shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25, shadowRadius: 10, elevation: 5,
  },
  submitBtnInner: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  submitBtnText:  { color: '#fff', fontSize: 16, fontWeight: '700' },
});
