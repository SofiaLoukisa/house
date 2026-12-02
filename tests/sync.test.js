// Ελέγχει ότι ο ΚΟΙΝΟΣ ΚΩΔΙΚΑΣ του js/booking-logic.js και του apps-script/Code.gs είναι ίδιος,
// και ότι οι δύο εκδοχές δίνουν τα ίδια αποτελέσματα.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../js/booking-logic.js');
const { loadCodeGs } = require('./helpers/gas-mock.js');

function shared(file) {
  const src = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const m = /\/\/ ===== ΚΟΙΝΟΣ ΚΩΔΙΚΑΣ \(αρχή\) =====([\s\S]*?)\/\/ ===== ΚΟΙΝΟΣ ΚΩΔΙΚΑΣ \(τέλος\) =====/.exec(src);
  assert.ok(m, 'λείπουν τα σημάδια ΚΟΙΝΟΣ ΚΩΔΙΚΑΣ στο ' + file);
  return m[1].split('\n').map(l => l.trim()).filter(Boolean).join('\n');
}

test('ο κοινός κώδικας είναι αυτούσιος και στα δύο αρχεία', () => {
  assert.equal(shared('apps-script/Code.gs'), shared('js/booking-logic.js'));
});

test('ίδια αποτελέσματα στο Code.gs και στο booking-logic.js', () => {
  const g = loadCodeGs().ctx;
  const dates = ['2026-12-05', '2027-01-31', '2028-01-31', '2028-02-29', '2026-11-30', '2027-03-31', '2026-12-15', '2027-12-31'];
  for (const d of dates) for (const n of [0, 1, 2, 3, 6, 12]) assert.equal(g.addMonths(d, n), L.addMonths(d, n), `${d}+${n}`);
  const B = [{ apartmentId: 'a', start: '2027-02-10', end: '2027-04-10' }, { apartmentId: 'a', start: '2027-06-01', end: '2027-07-01' }];
  for (const d of ['2027-01-10', '2027-04-10', '2027-04-01', '2027-07-01']) {
    assert.equal(g.maxEndDate(B, 'a', d, 365), L.maxEndDate(B, 'a', d, 365), d);
    assert.equal(g.nextBookingStart(B, 'a', d), L.nextBookingStart(B, 'a', d), d);
    assert.equal(g.isDayBooked(B, 'a', d), L.isDayBooked(B, 'a', d));
  }
  assert.equal(g.overlaps('2027-01-01', '2027-02-01', '2027-02-01', '2027-03-01'), false);
  assert.equal(g.diffDays('2027-01-01', '2027-02-01'), 31);
  assert.equal(g.parseISO('2027-02-29'), null);
});
