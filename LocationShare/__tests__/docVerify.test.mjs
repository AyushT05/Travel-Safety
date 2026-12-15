import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeText, compareDocument, idFormatValid, mobileFormatValid } from '../lib/docVerify.js';

// 999941057058 passes the Verhoeff check (a published UIDAI test number); 123456789012 does not.
const AADHAAR_OK = '999941057058';
const doc = `Government of India\nUnique Identification Authority of India\nAYUSH THANTHRI\nDOB: 01/01/2004\n9999 4105 7058\nMobile: 7259362574`;
const typed = { docType: 'Aadhaar', fullName: 'Ayush Thanthri', mobile: '+91 72593 62574', idNumber: AADHAAR_OK };

test('everything matches -> likely_genuine', () => {
  const r = compareDocument({ text: doc }, typed);
  assert.equal(r.verdict, 'likely_genuine');
  assert.equal(r.idNumberMatch, true); assert.equal(r.nameMatch, true); assert.equal(r.mobileMatch, true);
});
test('editing the typed number needs no new extraction and flags a mismatch', () => {
  const r = compareDocument({ text: doc }, { ...typed, idNumber: '999941057059' });
  assert.equal(r.idNumberMatch, false); assert.equal(r.verdict, 'likely_invalid');
});
test('different name is flagged, initials and a junk suffix are tolerated', () => {
  assert.equal(compareDocument({ text: doc }, { ...typed, fullName: 'Rahul Sharma' }).nameMatch, false);
  assert.equal(compareDocument({ text: doc }, { ...typed, fullName: 'N S Ayush Thanthri' }).nameMatch, true);
});
test('OCR that drops spaces and has one wrong letter still matches', () => {
  const ocr = 'GOVERNMENTOFINDIA\nAYUSHTHANTHRl\n999941057058';
  assert.equal(compareDocument({ text: ocr }, typed).nameMatch, true);
});
test('masked Aadhaar matches on the last four digits', () => {
  const t = 'Government of India\nAYUSH THANTHRI\nXXXX XXXX 7058';
  assert.equal(compareDocument({ text: t }, typed).idNumberMatch, true);
});
test('a different mobile on the document is a mismatch, a missing one is neutral', () => {
  assert.equal(compareDocument({ text: doc }, { ...typed, mobile: '9876543210' }).mobileMatch, false);
  const noMobile = doc.replace(/Mobile.*/, '');
  assert.equal(compareDocument({ text: noMobile }, typed).checks.mobile, 'not_on_document');
});
test('PAN: found, validated, and flagged when it is really another document type', () => {
  const pan = 'INCOME TAX DEPARTMENT\nAYUSH THANTHRI\nABCDE1234F';
  assert.equal(compareDocument({ text: pan }, { docType: 'PAN Card', fullName: 'Ayush Thanthri', mobile: '7259362574', idNumber: 'abcde1234f' }).verdict, 'likely_genuine');
  assert.equal(compareDocument({ text: pan }, typed).checks.docType !== 'match', true);
});
test('unreadable text is uncertain, never a failure', () => {
  assert.equal(compareDocument({ text: '  ' }, typed).verdict, 'uncertain');
});
test('format helpers', () => {
  assert.equal(idFormatValid('Aadhaar', '1234 5678 9012'), false);
  assert.equal(idFormatValid('Aadhaar', AADHAAR_OK), true);
  assert.equal(idFormatValid('Voter ID', 'ABC1234567'), true);
  assert.equal(mobileFormatValid('+91 7259362574'), true);
  assert.equal(mobileFormatValid('12345'), false);
  assert.ok(analyzeText(doc).aadhaar.includes(AADHAAR_OK));
});
