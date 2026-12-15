// The voice-SOS phrase lives ONLY on this phone (per travel card). It is never uploaded: not to the database, not to the
// dashboard, not to the safety agent. The server only learns that voice SOS is switched on (travel_cards.voice_sos_enabled).
import AsyncStorage from '@react-native-async-storage/async-storage';

const key = (cardId) => `voice_sos_keyword:${cardId}`;
export const saveVoiceKeyword = (cardId, phrase) => AsyncStorage.setItem(key(cardId), String(phrase).trim());
export const getVoiceKeyword = (cardId) => AsyncStorage.getItem(key(cardId));
export const clearVoiceKeyword = (cardId) => AsyncStorage.removeItem(key(cardId));
