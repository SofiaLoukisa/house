// Τρέξιμο: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/booking-logic.js');

const RULES = { minMonths: 1, maxMonths: 12, earliestStartDaysFromToday: 1, latestStartMonthsAhead: 12 };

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

test('maxFreeMonths: μέγιστος διαθέσιμος αριθμός μηνών', () => {
  assert.equal(L.maxFreeMonths(B, 'a', '2027-01-10', 12), 1);   // 10/1 → 10/2 ελεύθερο, 10/3 όχι
  assert.equal(L.maxFreeMonths(B, 'a', '2027-01-09', 12), 1);
  assert.equal(L.maxFreeMonths(B, 'a', '2027-04-10', 12), 1);   // μέχρι 10/5 ok, 10/6 → 1/6 κράτηση
  assert.equal(L.maxFreeMonths(B, 'a', '2027-04-01', 12), 0);   // μέσα σε κράτηση
  assert.equal(L.maxFreeMonths(B, 'a', '2027-07-01', 12), 12);
  assert.equal(L.maxFreeMonths(B, 'a', '2027-07-01', 5), 5);    // όριο maxMonths
  assert.equal(L.maxFreeMonths(B, 'a', '2027-01-31', 12), 0);   // 31/1→28/2 πέφτει στην κράτηση της 10/2
});

test('isValidStart: ελεύθερη μέρα που δεν χωράει μήνα δεν είναι έγκυρη έναρξη', () => {
  const today = '2027-01-01';
  assert.equal(L.isValidStart(B, 'a', '2027-01-05', today, RULES), true);   // 5/1→5/2 ελεύθερο
  assert.equal(L.isValidStart(B, 'a', '2027-01-20', today, RULES), false);  // 20/1→20/2 πέφτει στην κράτηση 10/2
  assert.equal(L.isValidStart(B, 'a', '2027-01-01', today, RULES), false);  // σήμερα: πριν το earliest (+1)
  assert.equal(L.isValidStart(B, 'a', '2027-01-02', today, RULES), true);
  assert.equal(L.isValidStart(B, 'a', '2028-01-01', today, RULES), true);   // όριο latestStart (12 μήνες)
  assert.equal(L.isValidStart(B, 'a', '2028-01-02', today, RULES), false);
});

test('dayStatus', () => {
  const today = '2027-01-01';
  assert.equal(L.dayStatus(B, 'a', '2026-12-31', today, RULES), 'past');
  assert.equal(L.dayStatus(B, 'a', '2027-01-01', today, RULES), 'past');
  assert.equal(L.dayStatus(B, 'a', '2027-01-05', today, RULES), 'free');
  assert.equal(L.dayStatus(B, 'a', '2027-01-20', today, RULES), 'short');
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
  // κενό 20 ημερών ανάμεσα σε κρατήσεις δεν αρκεί για πλήρη μήνα
  const gap = [{ apartmentId: 'a', start: '2027-01-01', end: '2027-02-01' },
               { apartmentId: 'a', start: '2027-02-21', end: '2027-06-01' }];
  assert.equal(L.firstAvailableStart(gap, 'a', today, RULES), '2027-06-01');
});

test('οριακές ημερομηνίες: 31 Ιανουαρίου και 29 Φεβρουαρίου 2028', () => {
  assert.equal(L.addMonths('2028-01-31', 1), '2028-02-29');
  assert.equal(L.addMonths('2028-02-29', 1), '2028-03-29');
  assert.equal(L.addMonths('2028-02-29', 3), '2028-05-29');
  const none = [];
  assert.equal(L.maxFreeMonths(none, 'a', '2028-02-29', 12), 12);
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
