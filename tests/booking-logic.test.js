// Τρέξιμο: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/booking-logic.js');

const RULES = { minDays: 1, maxDays: 365, earliestStartDaysFromToday: 1, latestStartMonthsAhead: 12 };
const RULES30 = Object.assign({}, RULES, { minDays: 30 });   // παράδειγμα με ελάχιστη διάρκεια 30 ημερών

test('addMonths: ίδια ημέρα του μήνα', () => {
  assert.equal(L.addMonths('2026-12-05', 1), '2027-01-05');   // αλλαγή έτους
  assert.equal(L.addMonths('2026-12-05', 3), '2027-03-05');
  assert.equal(L.addMonths('2026-12-15', 2), '2027-02-15');
  assert.equal(L.addMonths('2026-12-05', 12), '2027-12-05');
});

test('addMonths: clamp στο τέλος του μήνα', () => {
  assert.equal(L.addMonths('2027-01-31', 1), '2027-02-28');
  assert.equal(L.addMonths('2028-01-31', 1), '2028-02-29');   // δίσεκτο
  assert.equal(L.addMonths('2026-11-30', 3), '2027-02-28');
  assert.equal(L.addMonths('2027-11-30', 3), '2028-02-29');
  assert.equal(L.addMonths('2027-03-31', 1), '2027-04-30');
  assert.equal(L.addMonths('2028-02-29', 12), '2029-02-28');
});

test('parseISO: απορρίπτει άκυρες ημερομηνίες', () => {
  assert.equal(L.parseISO('2027-02-29'), null);
  assert.equal(L.parseISO('2028-02-29').d, 29);
  assert.equal(L.parseISO('2026-13-01'), null);
  assert.equal(L.parseISO('5/12/2026'), null);
  assert.equal(L.parseISO(null), null);
});

test('overlaps: ημιανοιχτά διαστήματα', () => {
  assert.equal(L.overlaps('2027-01-01', '2027-02-01', '2027-02-01', '2027-03-01'), false); // διαδοχικά
  assert.equal(L.overlaps('2027-02-01', '2027-03-01', '2027-01-01', '2027-02-01'), false);
  assert.equal(L.overlaps('2027-01-01', '2027-02-02', '2027-02-01', '2027-03-01'), true);  // 1 μέρα επικάλυψη
  assert.equal(L.overlaps('2027-01-10', '2027-01-20', '2027-01-01', '2027-02-01'), true);  // εντός άλλου
  assert.equal(L.overlaps('2027-01-01', '2027-03-01', '2027-01-10', '2027-01-20'), true);  // περιέχει άλλο
});

const B = [
  { apartmentId: 'a', start: '2027-02-10', end: '2027-04-10' },
  { apartmentId: 'a', start: '2027-06-01', end: '2027-07-01' },
  { apartmentId: 'b', start: '2027-01-01', end: '2027-12-31' }
];

test('isRangeFree / isDayBooked', () => {
  assert.equal(L.isRangeFree(B, 'a', '2027-01-10', '2027-02-10'), true);   // λήξη = έναρξη κράτησης
  assert.equal(L.isRangeFree(B, 'a', '2027-01-10', '2027-02-11'), false);
  assert.equal(L.isRangeFree(B, 'a', '2027-04-10', '2027-05-10'), true);   // έναρξη = λήξη κράτησης
  assert.equal(L.isRangeFree(B, 'c', '2027-02-10', '2027-04-10'), true);   // άλλο διαμέρισμα
  assert.equal(L.isDayBooked(B, 'a', '2027-02-10'), true);
  assert.equal(L.isDayBooked(B, 'a', '2027-04-10'), false);                // ημέρα παράδοσης
});

test('nextBookingStart / maxEndDate: μέγιστη λήξη από μια έναρξη', () => {
  assert.equal(L.nextBookingStart(B, 'a', '2027-01-10'), '2027-02-10');
  assert.equal(L.nextBookingStart(B, 'a', '2027-04-10'), '2027-06-01');
  assert.equal(L.nextBookingStart(B, 'a', '2027-07-01'), null);
  assert.equal(L.nextBookingStart(B, 'c', '2027-01-10'), null);
  assert.equal(L.maxEndDate(B, 'a', '2027-01-10', 365), '2027-02-10');   // η λήξη μπορεί να είναι η ημέρα που ξεκινά η επόμενη κράτηση
  assert.equal(L.maxEndDate(B, 'a', '2027-04-10', 365), '2027-06-01');
  assert.equal(L.maxEndDate(B, 'a', '2027-07-01', 365), '2028-06-30');   // όριο maxDays: 365 ημέρες (το 2028 είναι δίσεκτο)
  assert.equal(L.maxEndDate(B, 'a', '2027-07-01', 10), '2027-07-11');
  assert.equal(L.isRangeFree(B, 'a', '2027-01-10', L.maxEndDate(B, 'a', '2027-01-10', 365)), true);
  assert.equal(L.isRangeFree(B, 'a', '2027-01-10', L.addDays(L.maxEndDate(B, 'a', '2027-01-10', 365), 1)), false);
});

test('isValidStart: οποιαδήποτε ελεύθερη ημέρα, ή με ελάχιστη διάρκεια', () => {
  const today = '2027-01-01';
  assert.equal(L.isValidStart(B, 'a', '2027-01-05', today, RULES), true);
  assert.equal(L.isValidStart(B, 'a', '2027-01-20', today, RULES), true);    // 1 ημέρα αρκεί
  assert.equal(L.isValidStart(B, 'a', '2027-02-09', today, RULES), true);    // μία μέρα πριν την κράτηση
  assert.equal(L.isValidStart(B, 'a', '2027-02-10', today, RULES), false);   // κατειλημμένη
  assert.equal(L.isValidStart(B, 'a', '2027-04-10', today, RULES), true);    // ημέρα παράδοσης προηγούμενης
  assert.equal(L.isValidStart(B, 'a', '2027-01-20', today, RULES30), false); // 20/1 + 30 ημέρες πέφτει στην κράτηση
  assert.equal(L.isValidStart(B, 'a', '2027-01-05', today, RULES30), true);
  assert.equal(L.isValidStart(B, 'a', '2027-01-01', today, RULES), false);   // σήμερα: πριν το earliest (+1)
  assert.equal(L.isValidStart(B, 'a', '2027-01-02', today, RULES), true);
  assert.equal(L.isValidStart(B, 'a', '2028-01-01', today, RULES), true);    // όριο latestStart (12 μήνες)
  assert.equal(L.isValidStart(B, 'a', '2028-01-02', today, RULES), false);
});

test('dayStatus', () => {
  const today = '2027-01-01';
  assert.equal(L.dayStatus(B, 'a', '2026-12-31', today, RULES), 'past');
  assert.equal(L.dayStatus(B, 'a', '2027-01-01', today, RULES), 'past');
  assert.equal(L.dayStatus(B, 'a', '2027-01-05', today, RULES), 'free');
  assert.equal(L.dayStatus(B, 'a', '2027-01-20', today, RULES), 'free');
  assert.equal(L.dayStatus(B, 'a', '2027-01-20', today, RULES30), 'short');
  assert.equal(L.dayStatus(B, 'a', '2027-03-01', today, RULES), 'booked');
  assert.equal(L.dayStatus(B, 'a', '2028-03-01', today, RULES), 'closed');
});

test('firstAvailableStart: «διαθέσιμο από»', () => {
  const today = '2027-01-01';
  assert.equal(L.firstAvailableStart(B, 'a', today, RULES), '2027-01-02');             // διαθέσιμο τώρα
  assert.equal(L.firstAvailableStart(B, 'c', today, RULES), '2027-01-02');
  const busy = [{ apartmentId: 'a', start: '2027-01-01', end: '2027-03-15' }];
  assert.equal(L.firstAvailableStart(busy, 'a', today, RULES), '2027-03-15');          // η ημέρα παράδοσης
  const full = [{ apartmentId: 'a', start: '2026-01-01', end: '2030-01-01' }];
  assert.equal(L.firstAvailableStart(full, 'a', today, RULES), null);
  // κενό 20 ημερών ανάμεσα σε κρατήσεις: αρκεί για οποιαδήποτε διάρκεια, όχι όμως για ελάχιστο 30 ημερών
  const gap = [{ apartmentId: 'a', start: '2027-01-01', end: '2027-02-01' },
               { apartmentId: 'a', start: '2027-02-21', end: '2027-06-01' }];
  assert.equal(L.firstAvailableStart(gap, 'a', today, RULES), '2027-02-01');
  assert.equal(L.firstAvailableStart(gap, 'a', today, RULES30), '2027-06-01');
});

test('οριακές ημερομηνίες: 31 Ιανουαρίου και 29 Φεβρουαρίου 2028', () => {
  assert.equal(L.addMonths('2028-01-31', 1), '2028-02-29');
  assert.equal(L.addMonths('2028-02-29', 1), '2028-03-29');
  assert.equal(L.addMonths('2028-02-29', 3), '2028-05-29');
  assert.equal(L.maxEndDate([], 'a', '2028-02-29', 366), '2029-03-01');   // 366 ημέρες από 29/2/2028
  assert.equal(L.weekdayMonFirst('2028-02-29'), 1); // Τρίτη
});

test('todayAthens: ζώνη Europe/Athens, όχι UTC', () => {
  // 22:30 UTC του 31/12 = 00:30 της 1/1 στην Αθήνα (UTC+2)
  assert.equal(L.todayAthens(new Date('2026-12-31T22:30:00Z')), '2027-01-01');
  assert.equal(L.todayAthens(new Date('2026-12-31T21:30:00Z')), '2026-12-31');
  // καλοκαίρι UTC+3
  assert.equal(L.todayAthens(new Date('2027-06-30T21:30:00Z')), '2027-07-01');
});

test('μορφοποίηση', () => {
  assert.equal(L.formatDMY('2026-12-05'), '05/12/2026');
  assert.equal(L.formatLong('2026-12-05'), '5 Δεκεμβρίου 2026');
});
