// ID-document check: name, mobile number and government-ID number, WITHOUT an AI call per edit.
//
// The server returns the document's TEXT once (PDF text layer, OCR, or as a last resort one AI transcription).
// Everything here is plain code that runs on the phone, so changing the typed name / number / mobile re-checks
// instantly and for free. (The old flow re-ran a metered vision-model request every time the ID field changed, which
// is what used up the token budget so the next upload could not be verified.)
//
// Honest scope: this proves "the text on the uploaded file agrees with what was typed, and the number is
// structurally valid for that kind of ID". It does NOT prove the document is genuine or that it belongs to the
// person holding the phone: that needs UIDAI / DigiLocker / NSDL APIs, which require formal registration.
import { verhoeffIsValid } from '../utils/idValidation.js';

const TITLES = new Set(['MR', 'MRS', 'MS', 'MISS', 'SHRI', 'SMT', 'SRI', 'DR', 'KUMAR', 'KUMARI', 'SHREE']);

const letters = (s) => String(s || '').toUpperCase().replace(/[^A-Z]/g, '');
const digits = (s) => String(s || '').replace(/\D/g, '');

// OCR often drops the spaces between words, so name matching also searches the text with every non-letter removed.
function nameTokens(fullName) {
  return String(fullName || '').toUpperCase().replace(/[^A-Z\s]/g, ' ').split(/\s+/)
    .filter((t) => t && !TITLES.has(t));
}

function editDistanceAtMost1(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

function tokenInText(token, squashed, wordSet) {
  if (token.length === 1) return null;                         // an initial: not evidence either way
  if (wordSet.has(token) || squashed.includes(token)) return true;
  if (token.length >= 5) {                                     // one OCR slip allowed in a longer name part
    for (let i = 0; i + token.length - 1 <= squashed.length; i++) {
      for (const len of [token.length - 1, token.length, token.length + 1]) {
        if (i + len <= squashed.length && editDistanceAtMost1(token, squashed.slice(i, i + len))) return true;
      }
    }
  }
  return false;
}

// ---------------------------------------------------------------------------------------------- analysis
const PATTERNS = {
  PAN: /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g,
  VOTER: /\b[A-Z]{3}[0-9]{7}\b/g,
  PASSPORT: /\b[A-PR-WY][1-9][0-9]{6}[1-9]\b|\b[A-PR-WY][1-9][0-9]\s?[0-9]{4}[1-9]\b/g,
};

export function analyzeText(text) {
  const t = String(text || '');
  const upper = t.toUpperCase();
  const out = { aadhaar: [], aadhaarLast4: [], pan: [], voter: [], passport: [], mobiles: [], issuer: {} };

  // Aadhaar: 12 digits (often printed as 4-4-4), or masked "XXXX XXXX 1234". Search per line first, then the whole
  // text with separators removed (OCR splits digit groups across lines).
  const aad = new Set();
  for (const m of t.matchAll(/(?<!\d)(\d{4})[\s-]?(\d{4})[\s-]?(\d{4})(?!\d)/g)) aad.add(m[1] + m[2] + m[3]);
  for (const m of digits(t).matchAll(/(?=(\d{12}))/g)) if (verhoeffIsValid(m[1]) && /^[2-9]/.test(m[1])) aad.add(m[1]);
  out.aadhaar = [...aad];
  out.aadhaarLast4 = [...new Set([...t.matchAll(/[X*●•]{4}[\s-]*[X*●•]{4}[\s-]*(\d{4})/gi)].map((m) => m[1]))];

  // Letter-based ids are searched on the text with spaces removed, because OCR spacing is unreliable.
  const compact = upper.replace(/[^A-Z0-9]/g, ' ');
  const squashAlnum = upper.replace(/[^A-Z0-9]/g, '');
  out.pan = [...new Set(compact.match(PATTERNS.PAN) || [])];
  out.voter = [...new Set(compact.match(PATTERNS.VOTER) || [])];
  out.passport = [...new Set((compact.match(PATTERNS.PASSPORT) || []).map((x) => x.replace(/\s/g, '')))];
  // a PAN/voter/passport hiding inside run-together OCR text
  for (const m of squashAlnum.matchAll(/(?=([A-Z]{5}[0-9]{4}[A-Z]))/g)) if (!out.pan.includes(m[1])) out.pan.push(m[1]);

  // Indian mobile numbers: 10 digits starting 6-9, optional +91 / 0.
  const mob = new Set();
  for (const m of t.matchAll(/(?:\+?91[\s-]?|0)?([6-9]\d{4}[\s-]?\d{5})(?!\d)/g)) mob.add(digits(m[1]));
  out.mobiles = [...mob];

  const sq = letters(t);
  out.issuer = {
    uidai: /UNIQUEIDENTIFICATION|UIDAI|AADHAAR|AADHAR/.test(sq),
    incomeTax: /INCOMETAXDEPARTMENT|PERMANENTACCOUNTNUMBER/.test(sq),
    eci: /ELECTIONCOMMISSION|ELECTORPHOTOIDENTITY|EPIC/.test(sq),
    passport: /REPUBLICOFINDIA/.test(sq) && /PASSPORT/.test(sq),
    govIndia: /GOVERNMENTOFINDIA|GOVTOFINDIA|भारतसरकार/.test(sq),
  };
  return out;
}

const DOC = {
  'Aadhaar':   { issuer: 'uidai',     label: 'Aadhaar' },
  'PAN Card':  { issuer: 'incomeTax', label: 'PAN' },
  'Passport':  { issuer: 'passport',  label: 'passport' },
  'Voter ID':  { issuer: 'eci',       label: 'Voter ID' },
};

export function normalizeId(docType, value) {
  const v = String(value || '').toUpperCase().replace(/[\s-]/g, '');
  return docType === 'Aadhaar' ? digits(v) : v;
}

// Structural validity of the typed number (Aadhaar checksum, PAN / passport / EPIC formats).
export function idFormatValid(docType, value) {
  const v = normalizeId(docType, value);
  if (!v) return null;
  switch (docType) {
    case 'Aadhaar':  return /^[2-9]\d{11}$/.test(v) && verhoeffIsValid(v);
    case 'PAN Card': return /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(v);
    case 'Passport': return /^[A-PR-WY][1-9][0-9]{6}[1-9]$/.test(v);
    case 'Voter ID': return /^[A-Z]{3}[0-9]{7}$/.test(v);
    default: return null;
  }
}

export function mobileFormatValid(value) {
  const d = digits(value);
  const ten = d.length >= 10 ? d.slice(-10) : d;
  return /^[6-9]\d{9}$/.test(ten) && (d.length === 10 || d.length === 11 || d.length === 12 || d.length === 13);
}

// ---------------------------------------------------------------------------------------------- comparison
// extracted: { text, analysis? } from the server tier. Returns the shape CreateTravelCard already renders.
export function compareDocument(extracted, { docType, fullName, mobile, idNumber }) {
  const text = extracted?.text || '';
  if (text.replace(/\s/g, '').length < 20) {
    return { verdict: 'uncertain', confidence: 0, reasoning: 'The document text could not be read automatically, so it needs a manual review.',
      nameMatch: null, mobileMatch: null, idNumberMatch: null, extractedIdNumber: null, checks: {}, readable: false };
  }
  const a = extracted.analysis || analyzeText(text);
  const reasons = [];
  const checks = {};
  const spec = DOC[docType];

  // 1. Is this the kind of document the traveller says it is?
  const idList = { 'Aadhaar': a.aadhaar, 'PAN Card': a.pan, 'Passport': a.passport, 'Voter ID': a.voter }[docType] || [];
  const issuerOk = spec ? a.issuer[spec.issuer] || (docType === 'Aadhaar' && a.aadhaar.length > 0) : null;
  const foundOther = Object.entries({ 'Aadhaar': a.aadhaar, 'PAN Card': a.pan, 'Passport': a.passport, 'Voter ID': a.voter })
    .filter(([k, v]) => k !== docType && v.length && !(a.aadhaarLast4 || []).length).map(([k]) => k);
  if (idList.length || a.aadhaarLast4.length && docType === 'Aadhaar' || issuerOk) checks.docType = 'match';
  else if (foundOther.length) { checks.docType = 'mismatch'; reasons.push(`This looks like a ${foundOther[0]}, not a ${docType}.`); }
  else checks.docType = 'not_found';

  // 2. Government ID number
  let extractedIdNumber = null;
  const typed = normalizeId(docType, idNumber);
  if (typed) {
    if (idList.includes(typed)) { checks.id = 'match'; extractedIdNumber = typed; }
    else if (docType === 'Aadhaar' && a.aadhaarLast4.includes(typed.slice(-4)) && typed.length === 12) { checks.id = 'match'; extractedIdNumber = `XXXX XXXX ${typed.slice(-4)}`; }
    else if (idList.length) { checks.id = 'mismatch'; extractedIdNumber = idList[0]; reasons.push('The number on the document is different from the one you entered.'); }
    else checks.id = 'not_found';
    if (idFormatValid(docType, typed) === false) { checks.idFormat = 'invalid'; reasons.push(`The ${spec?.label || 'ID'} number you entered is not in a valid format.`); }
    else if (idFormatValid(docType, typed)) checks.idFormat = 'valid';
  } else {
    extractedIdNumber = idList[0] || null;
    checks.id = 'not_entered';
  }

  // 3. Name
  const tokens = nameTokens(fullName);
  const upper = text.toUpperCase();
  const words = new Set(upper.replace(/[^A-Z\s]/g, ' ').split(/\s+/).filter(Boolean));
  const squashed = letters(text);
  const verdicts = tokens.map((tk) => tokenInText(tk, squashed, words)).filter((v) => v !== null);
  if (!verdicts.length) checks.name = 'not_entered';
  else {
    const score = verdicts.filter(Boolean).length / verdicts.length;
    checks.nameScore = Math.round(score * 100) / 100;
    checks.name = score >= 0.8 ? 'match' : score >= 0.5 ? 'partial' : 'mismatch';
    if (checks.name === 'mismatch') reasons.push(`The name on the document does not appear to match "${fullName}".`);
    if (checks.name === 'partial') reasons.push('Only part of your name was found on the document.');
  }

  // 4. Mobile number: most Indian IDs do not print one, so "not on the document" is neutral; a DIFFERENT number is not.
  const typedMobile = digits(mobile).slice(-10);
  if (!mobileFormatValid(mobile)) { checks.mobile = 'invalid_format'; reasons.push('The mobile number is not a valid Indian mobile number.'); }
  else if (a.mobiles.length) {
    checks.mobile = a.mobiles.includes(typedMobile) ? 'match' : 'mismatch';
    if (checks.mobile === 'mismatch') reasons.push('The mobile number on the document is different from the one you entered.');
  } else checks.mobile = 'not_on_document';

  // Verdict
  const hard = checks.id === 'mismatch' || checks.docType === 'mismatch' || checks.name === 'mismatch' || checks.mobile === 'mismatch';
  const soft = checks.name === 'partial' || checks.docType === 'not_found' || checks.id === 'not_found' || checks.idFormat === 'invalid' || checks.mobile === 'invalid_format';
  const strong = checks.docType === 'match' && (checks.name === 'match') && (checks.id === 'match' || checks.id === 'not_entered');
  const verdict = hard ? 'likely_invalid' : strong && !soft ? 'likely_genuine' : 'uncertain';
  const confidence = hard ? 0.85 : strong && !soft ? 0.8 : 0.5;
  if (!reasons.length) reasons.push(verdict === 'likely_genuine'
    ? 'The name' + (checks.id === 'match' ? ' and ID number match' : ' matches') + ' the document.'
    : 'Some details could not be confirmed from the document.');

  return {
    verdict, confidence, reasoning: reasons.join(' '), checks, readable: true,
    nameMatch: checks.name === 'match' ? true : checks.name === 'mismatch' ? false : null,
    mobileMatch: checks.mobile === 'match' ? true : checks.mobile === 'mismatch' ? false : null,
    idNumberMatch: checks.id === 'match' ? true : checks.id === 'mismatch' ? false : null,
    extractedIdNumber,
  };
}
