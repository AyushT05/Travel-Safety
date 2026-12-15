import test from 'node:test';
import assert from 'node:assert/strict';
import { validateKeyword, countOccurrences, RecitationDetector, normalizePhrase } from '../lib/voiceKeyword.js';

test('keyword validation rejects common or short phrases', () => {
  assert.equal(validateKeyword('help').ok, false);
  assert.equal(validateKeyword('abc').ok, false);
  assert.equal(validateKeyword('one two three four five six').ok, false);
  assert.equal(validateKeyword('purple elephant').ok, true);
  assert.equal(validateKeyword('Marigold').ok, true);
});

test('matching is tolerant to case, punctuation, one slip, and glued/split words', () => {
  assert.equal(countOccurrences('Purple, Elephant!', 'purple elephant'), 1);
  assert.equal(countOccurrences('purple elefant', 'purple elephant'), 1);
  assert.equal(countOccurrences('purpleelephant', 'purple elephant'), 1);
  assert.equal(countOccurrences('purple', 'purple elephant'), 0);
  assert.equal(countOccurrences('what a lovely day', 'purple elephant'), 0);
  assert.equal(countOccurrences('purple elephant purple elephant', 'purple elephant'), 2);
  assert.equal(countOccurrences('mari gold', 'marigold'), 1);
});

test('two recitations within the window trigger; one does not', () => {
  const d = new RecitationDetector({ keyword: 'purple elephant', windowMs: 15000 });
  assert.equal(d.feed('purple elephant', { isFinal: true, now: 1000 }), false);
  assert.equal(d.feed('purple elephant', { isFinal: true, now: 6000 }), true);
});

test('interim results that repeat the same words are not double counted', () => {
  const d = new RecitationDetector({ keyword: 'purple elephant' });
  assert.equal(d.feed('purple elephant', { now: 1000 }), false);
  assert.equal(d.feed('purple elephant', { now: 1200 }), false);
  assert.equal(d.feed('purple elephant purple', { now: 1500 }), false);
  assert.equal(d.feed('purple elephant purple elephant', { now: 2500 }), true);   // said twice in one breath
});

test('a second recitation after the window does not count', () => {
  const d = new RecitationDetector({ keyword: 'purple elephant', windowMs: 15000 });
  d.feed('purple elephant', { isFinal: true, now: 0 });
  assert.equal(d.feed('purple elephant', { isFinal: true, now: 20000 }), false);
});

test('ordinary speech never triggers', () => {
  const d = new RecitationDetector({ keyword: 'purple elephant' });
  for (const t of ['let us go to the market', 'the purple shirt is nice', 'an elephant at the zoo', 'purple', 'elephant']) {
    assert.equal(d.feed(t, { isFinal: true, now: 1000 }), false, t);
  }
  assert.equal(normalizePhrase('  Héllo,  World!! '), 'hello world');
});
