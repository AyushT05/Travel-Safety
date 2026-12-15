// Voice SOS: matching a secret phrase in speech-recognition output, and the "say it twice" rule.
// Pure logic (no React Native imports) so it is unit-tested in Node.
//
// Speech recognisers are imperfect: they split or merge words, change spelling and add filler. So matching is fuzzy
// per word, also tried on the text with spaces removed, and the phrase has to be heard TWICE within a short window.
// That combination is what keeps an accidental trigger (a TV, a conversation) rare; the 10-second cancel countdown in
// the UI is the final guard.

const COMMON_SINGLE_WORDS = new Set(['help', 'sos', 'emergency', 'police', 'save', 'me', 'hello', 'stop', 'yes', 'no', 'ok', 'okay', 'please', 'danger', 'fire']);

export function normalizePhrase(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function validateKeyword(raw) {
  const k = normalizePhrase(raw);
  const words = k.split(' ').filter(Boolean);
  if (!k) return { ok: false, reason: 'Enter a phrase.' };
  if (words.length === 1 && COMMON_SINGLE_WORDS.has(words[0])) return { ok: false, reason: 'That word is too common: it would trigger by accident. Use an unusual word or two or three words.' };
  if (k.replace(/\s/g, '').length < 6) return { ok: false, reason: 'Use at least 6 letters (an unusual word, or two or three words).' };
  if (words.length > 5) return { ok: false, reason: 'Keep it to 5 words or fewer, so it is easy to say twice.' };
  return { ok: true, normalized: k };
}

function lev(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
const sim = (a, b) => 1 - lev(a, b) / Math.max(a.length, b.length, 1);

// Number of (non-overlapping) times the keyword is heard in one recognised utterance.
export function countOccurrences(transcript, keyword, minSimilarity = 0.8) {
  const K = normalizePhrase(keyword).split(' ').filter(Boolean);
  const T = normalizePhrase(transcript).split(' ').filter(Boolean);
  if (!K.length || !T.length) return 0;
  let count = 0;
  for (let i = 0; i + K.length <= T.length; ) {
    let ok = true;
    for (let j = 0; j < K.length; j++) {
      const a = T[i + j], b = K[j];
      // long words may differ by up to two letters ("elefant" for "elephant"); short ones must be near-exact
      const close = sim(a, b) >= minSimilarity || (Math.max(a.length, b.length) >= 7 && lev(a, b) <= 2);
      if (!close) { ok = false; break; }
    }
    if (ok) { count++; i += K.length; } else i++;
  }
  if (count) return count;
  // the recogniser may have glued or split words: compare with spaces removed
  const k = K.join(''), t = T.join('');
  if (k.length >= 6) {
    let n = 0, from = 0;
    for (;;) { const at = t.indexOf(k, from); if (at < 0) break; n++; from = at + k.length; }
    return n;
  }
  return 0;
}

// Feeds interim/final recognition results and says when the phrase was heard `required` times within `windowMs`.
export class RecitationDetector {
  constructor({ keyword, required = 2, windowMs = 15000, minSimilarity = 0.8 }) {
    this.keyword = keyword;
    this.required = required;
    this.windowMs = windowMs;
    this.minSimilarity = minSimilarity;
    this.hits = [];            // timestamps of confirmed hearings
    this.utteranceMax = 0;     // hearings already counted in the CURRENT utterance (interim results repeat the text)
  }

  // alternatives: array of transcripts for the same utterance (best first). Returns true when the rule is met.
  feed(alternatives, { isFinal = false, now = Date.now() } = {}) {
    const alts = Array.isArray(alternatives) ? alternatives : [alternatives];
    const occ = Math.max(0, ...alts.map((t) => countOccurrences(t, this.keyword, this.minSimilarity)));
    for (let i = this.utteranceMax; i < occ; i++) this.hits.push(now);
    this.utteranceMax = Math.max(this.utteranceMax, occ);
    if (isFinal) this.utteranceMax = 0;
    this.hits = this.hits.filter((t) => now - t <= this.windowMs);
    return this.hits.length >= this.required;
  }

  endUtterance() { this.utteranceMax = 0; }
  reset() { this.hits = []; this.utteranceMax = 0; }
}
