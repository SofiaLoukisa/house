// Λογική ειδοποιήσεων: ποια κατάσταση στέλνει ποιο email και πότε ΔΕΝ στέλνει. Καμία κλήση MailApp.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadCodeGs } = require('./helpers/gas-mock.js');
const g = loadCodeGs().ctx;
const d = (status, last, hasEmail = true, expiry = true) => g.decideNotification(status, last, hasEmail, expiry);

test('κάθε κατάσταση στέλνει το σωστό email', () => {
  assert.deepEqual(plain(d('Επιβεβαιωμένο', '')), { send: true, type: 'confirmed', reason: 'confirmed' });
  assert.equal(d('Απορρίφθηκε', 'Σε αναμονή · 02/12/2026 10:00').type, 'rejected');
  assert.equal(d('Ακυρώθηκε', 'Επιβεβαιωμένο · 02/12/2026 10:00').type, 'cancelled');
  assert.equal(d('Έληξε', 'Σε αναμονή · 02/12/2026 10:00').type, 'expired');
});

test('«Σε αναμονή» δεν στέλνει νέο email', () => {
  assert.equal(d('Σε αναμονή', '').send, false);
  assert.equal(d('Σε αναμονή', 'Επιβεβαιωμένο · x').send, false);
});

test('idempotency: ίδια κατάσταση με την τελευταία ειδοποίηση δεν ξαναστέλνει', () => {
  assert.equal(d('Επιβεβαιωμένο', 'Επιβεβαιωμένο · 02/12/2026 10:00').send, false);
  assert.equal(d('Απορρίφθηκε', 'Απορρίφθηκε · 02/12/2026 10:00').send, false);
  assert.equal(d('Έληξε', 'Έληξε · 02/12/2026 10:00').reason, 'already-notified');
});

test('γραμμές χωρίς email (χειροκίνητες) δεν στέλνουν ποτέ τίποτα', () => {
  for (const st of ['Επιβεβαιωμένο', 'Απορρίφθηκε', 'Ακυρώθηκε', 'Έληξε', 'Σε αναμονή']) assert.equal(d(st, '', false).send, false, st);
});

test('μετάβαση Σε αναμονή → Επιβεβαιωμένο → Ακυρώθηκε', () => {
  let last = 'Σε αναμονή · 02/12/2026 10:00';
  let r = d('Επιβεβαιωμένο', last); assert.equal(r.type, 'confirmed'); last = 'Επιβεβαιωμένο · 03/12/2026 09:00';
  r = d('Επιβεβαιωμένο', last); assert.equal(r.send, false);               // διπλό πάτημα
  r = d('Ακυρώθηκε', last); assert.equal(r.type, 'cancelled');
});

test('επιβεβαιωμένο που απορρίπτεται/λήγει ονομάζεται ακύρωση (ουδέτερη διατύπωση)', () => {
  assert.equal(d('Απορρίφθηκε', 'Επιβεβαιωμένο · x').type, 'cancelled');
  assert.equal(d('Έληξε', 'Επιβεβαιωμένο · x').type, 'cancelled');
});

test('δεν στέλνεται δεύτερο αρνητικό email', () => {
  assert.equal(d('Ακυρώθηκε', 'Απορρίφθηκε · x').send, false);
  assert.equal(d('Απορρίφθηκε', 'Έληξε · x').send, false);
});

test('επανεπιβεβαίωση μετά από απόρριψη στέλνει email επιβεβαίωσης', () => {
  assert.equal(d('Επιβεβαιωμένο', 'Απορρίφθηκε · x').type, 'confirmed');
});

test('NOTIFY_ON_EXPIRY = false: η λήξη δεν στέλνει email', () => {
  assert.equal(d('Έληξε', 'Σε αναμονή · x', true, false).send, false);
  assert.equal(d('Έληξε', 'Σε αναμονή · x', true, false).reason, 'expiry-notice-off');
});

function plain(o) { return JSON.parse(JSON.stringify(o)); }
