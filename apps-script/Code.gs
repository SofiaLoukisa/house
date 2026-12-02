/**
 * ════════════════════════════════════════════════════════════════
 *  Solution Apartments – Backend (Google Apps Script)
 * ════════════════════════════════════════════════════════════════
 *  Δουλεύει μέσα στο Google Sheet σου (container-bound) και κάνει:
 *   • δέχεται τα αιτήματα από το site και τα γράφει στο tab «Κρατήσεις»
 *   • μπλοκάρει αυτόματα τις ημερομηνίες (δεν υπάρχει διπλοκράτηση)
 *   • στέλνει email σε σένα (νέο αίτημα, με κουμπιά Επιβεβαίωση/Απόρριψη)
 *   • στέλνει email στον επισκέπτη όταν αποφασίζεις (επιβεβαίωση, απόρριψη, ακύρωση, λήξη)
 *   • λήγει αυτόματα τα αιτήματα «Σε αναμονή» που δεν απαντήθηκαν
 *
 *  Οδηγίες εγκατάστασης: βλ. ΟΔΗΓΙΕΣ.md στο repo.
 *  ΠΡΟΣΟΧΗ: μετά από ΚΑΘΕ αλλαγή του κώδικα πρέπει να κάνεις νέο version του deployment
 *  (Deploy → Manage deployments → Edit → New version), αλλιώς τρέχει ο παλιός κώδικας.
 */

// ──────────────── ΡΥΘΜΙΣΕΙΣ (αλλάζεις μόνο αυτά) ────────────────

/** Εδώ φτάνουν τα αιτήματα και από εδώ φεύγουν τα emails. */
var OWNER_EMAIL = 'motosolutionsbusiness@gmail.com';
/** Τηλέφωνο που εμφανίζεται στα emails προς τον επισκέπτη (κενό = δεν εμφανίζεται). */
var OWNER_PHONE = '+30 693 181 7597';
/** Η διεύθυνση του site. TODO: όταν αποκτήσεις domain, άλλαξέ τη (π.χ. 'https://www.solutionapartments.gr/'). */
var SITE_URL = 'https://sofialoukisa.github.io/house/';
/** Το όνομα που βλέπει ο επισκέπτης ως αποστολέα. */
var SENDER_NAME = 'Solution Apartments';

/** Πόσες ημέρες μένει ένα αίτημα «Σε αναμονή» πριν λήξει αυτόματα. */
var PENDING_EXPIRY_DAYS = 3;
/** Μέγιστος αριθμός αιτημάτων «Σε αναμονή» ανά email ή ανά τηλέφωνο (αντι-κατάχρηση). */
var MAX_PENDING_PER_CONTACT = 2;
/** Στέλνεται email στον επισκέπτη όταν λήγει το αίτημά του; */
var NOTIFY_ON_EXPIRY = true;
/** Στέλνεται email «Λάβαμε το αίτημά σου» στον επισκέπτη; */
var SEND_CONFIRMATION_TO_VISITOR = true;

/** Κανόνες κράτησης: ΙΔΙΟΙ με το js/config.js του site. */
var MIN_DAYS = 1;
var MAX_DAYS = 365;
var EARLIEST_START_DAYS_FROM_TODAY = 1;
var LATEST_START_MONTHS_AHEAD = 12;
/** Ελάχιστος χρόνος συμπλήρωσης φόρμας (ms) – αντι-spam. */
var MIN_FORM_TIME_MS = 3000;

// ──────────────── ΣΤΑΘΕΡΕΣ (μην τις αλλάξεις) ────────────────

var TIMEZONE = 'Europe/Athens';
var SHEET_BOOKINGS = 'Κρατήσεις';
var SHEET_APTS = 'Διαμερίσματα';

var ST_PENDING = 'Σε αναμονή';
var ST_CONFIRMED = 'Επιβεβαιωμένο';
var ST_REJECTED = 'Απορρίφθηκε';
var ST_CANCELLED = 'Ακυρώθηκε';
var ST_EXPIRED = 'Έληξε';
var STATUSES = [ST_PENDING, ST_CONFIRMED, ST_REJECTED, ST_CANCELLED, ST_EXPIRED];
/** Μόνο αυτές οι καταστάσεις μπλοκάρουν ημερομηνίες. */
var BLOCKING_STATUSES = [ST_PENDING, ST_CONFIRMED];

/** Στήλες του tab «Κρατήσεις» (αρίθμηση από το 1). */
var COL = {
  id: 1, requested: 2, aptId: 3, aptName: 4, first: 5, last: 6, email: 7, phone: 8, guests: 9,
  start: 10, end: 11, days: 12, price: 13, message: 14, status: 15, note: 16, notified: 17
};
var NUM_COLS = 17;
var BOOKING_HEADERS = ['ID', 'Ημ/νία αιτήματος', 'Διαμέρισμα (id)', 'Διαμέρισμα (όνομα)', 'Όνομα', 'Επώνυμο', 'Email',
  'Τηλέφωνο', 'Άτομα', 'Έναρξη', 'Λήξη', 'Ημέρες', 'Τιμή ανά μήνα', 'Μήνυμα', 'Κατάσταση',
  'Σημείωση προς επισκέπτη', 'Τελευταία ειδοποίηση'];

/** Τα διαμερίσματα που δημιουργεί η setup() στο tab «Διαμερίσματα» (η τιμή μένει κενή). */
var DEFAULT_APARTMENTS = [
  { id: 'rentis', name: 'Ισόγειο διαμέρισμα 2 υπνοδωματίων – Άγιος Ιωάννης Ρέντης', area: 'Άγιος Ιωάννης Ρέντης' },
  { id: 'karea', name: 'Γκαρσονιέρα στον Καρέα', area: 'Καρέας' },
  { id: 'acharnon', name: 'Διαμέρισμα 1ου ορόφου – Αχαρνών (Μεγάλου Βασιλείου)', area: 'Αχαρνών' }
];

// ════════════════════════════════════════════════════════════════
//  ΚΑΘΑΡΗ ΛΟΓΙΚΗ ΗΜΕΡΟΜΗΝΙΩΝ
//  Οι συναρτήσεις ανάμεσα στα δύο σημάδια είναι ΑΥΤΟΥΣΙΕΣ ίδιες με του js/booking-logic.js.
//  Αν αλλάξεις κάτι εδώ, άλλαξέ το και εκεί (το tests/sync.test.js ελέγχει ότι μένουν ίδιες).
// ════════════════════════════════════════════════════════════════

// ===== ΚΟΙΝΟΣ ΚΩΔΙΚΑΣ (αρχή) =====

var MS_DAY = 86400000;

function pad2(n) { return (n < 10 ? '0' : '') + n; }

/** "2026-12-05" -> {y:2026, m:12, d:5} ή null αν δεν είναι έγκυρη ημερομηνία. */
function parseISO(s) {
  if (typeof s !== 'string') return null;
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  var y = +m[1], mo = +m[2], d = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return null;
  return { y: y, m: mo, d: d };
}

function toISO(y, m, d) { return y + '-' + pad2(m) + '-' + pad2(d); }

function daysInMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }

function isoToUTC(iso) {
  var p = parseISO(iso);
  return Date.UTC(p.y, p.m - 1, p.d);
}

function utcToISO(ms) {
  var dt = new Date(ms);
  return toISO(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

function addDays(iso, n) { return utcToISO(isoToUTC(iso) + n * MS_DAY); }

/** Διαφορά σε ημέρες: b - a. */
function diffDays(a, b) { return Math.round((isoToUTC(b) - isoToUTC(a)) / MS_DAY); }

/**
 * Προσθέτει n μήνες διατηρώντας την ίδια ημέρα του μήνα. Αν ο μήνας-στόχος
 * είναι μικρότερος, η ημέρα κόβεται στο τέλος του μήνα (31 Ιαν + 1 = 28/29 Φεβ).
 */
function addMonths(iso, n) {
  var p = parseISO(iso);
  var total = p.y * 12 + (p.m - 1) + n;
  var y = Math.floor(total / 12);
  var m = total - y * 12 + 1;
  return toISO(y, m, Math.min(p.d, daysInMonth(y, m)));
}

/**
 * Επικάλυψη ημιανοιχτών διαστημάτων [start, end). Η ημέρα λήξης είναι ημέρα
 * παράδοσης: ο επόμενος ενοικιαστής μπορεί να ξεκινήσει ακριβώς τότε.
 */
function overlaps(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

/** Είναι το [start, end) ελεύθερο για το διαμέρισμα; (bookings: [{apartmentId,start,end}]) */
function isRangeFree(bookings, apartmentId, start, end) {
  for (var i = 0; i < bookings.length; i++) {
    var b = bookings[i];
    if (b.apartmentId === apartmentId && overlaps(start, end, b.start, b.end)) return false;
  }
  return true;
}

/** Είναι η ημέρα κατειλημμένη; (start <= day < end για κάποια κράτηση) */
function isDayBooked(bookings, apartmentId, day) {
  for (var i = 0; i < bookings.length; i++) {
    var b = bookings[i];
    if (b.apartmentId === apartmentId && b.start <= day && day < b.end) return true;
  }
  return false;
}

/** Η πρώτη ημερομηνία >= day στην οποία ξεκινά κράτηση του διαμερίσματος, ή null αν δεν υπάρχει. */
function nextBookingStart(bookings, apartmentId, day) {
  var best = null;
  for (var i = 0; i < bookings.length; i++) {
    var b = bookings[i];
    if (b.apartmentId === apartmentId && b.start >= day && (best === null || b.start < best)) best = b.start;
  }
  return best;
}

/**
 * Η πιο μακρινή έγκυρη ημερομηνία λήξης (ημέρα παράδοσης) για έναρξη στο start:
 * μέχρι την επόμενη κράτηση ή μέχρι maxDays ημέρες, ό,τι έρχεται πρώτο.
 * Να καλείται μόνο όταν η ημέρα start είναι ελεύθερη.
 */
function maxEndDate(bookings, apartmentId, start, maxDays) {
  var cap = addDays(start, maxDays);
  var next = nextBookingStart(bookings, apartmentId, start);
  return (next !== null && next < cap) ? next : cap;
}

// ===== ΚΟΙΝΟΣ ΚΩΔΙΚΑΣ (τέλος) =====

/** Η σημερινή ημερομηνία στην Αθήνα, ως "YYYY-MM-DD". (Εδώ χρησιμοποιεί το Utilities του Apps Script.) */
function todayAthens() {
  return Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd');
}

/** "2026-12-05" -> "05/12/2026" */
function formatDMY(iso) {
  var p = parseISO(iso);
  return p ? pad2(p.d) + '/' + pad2(p.m) + '/' + p.y : '';
}

/** Κελί ημερομηνίας -> ISO "YYYY-MM-DD". Δέχεται Date, "YYYY-MM-DD" και "dd/mm/yyyy". Αλλιώς null. */
function normalizeDateCell(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') {
    if (isNaN(v.getTime())) return null;
    return Utilities.formatDate(v, TIMEZONE, 'yyyy-MM-dd');
  }
  if (typeof v === 'string') {
    var s = v.trim();
    if (parseISO(s)) return s;
    var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
    if (m) {
      var iso = toISO(+m[3], +m[2], +m[1]);
      if (parseISO(iso)) return iso;
    }
  }
  return null;
}

// ════════════════════════════════════════════════════════════════
//  ΚΑΘΑΡΗ ΛΟΓΙΚΗ ΕΙΔΟΠΟΙΗΣΕΩΝ (δεν στέλνει email – ώστε να τεστάρεται)
// ════════════════════════════════════════════════════════════════

/** Από το κελί «Τελευταία ειδοποίηση» ("Επιβεβαιωμένο · 02/12/2026 14:35") κρατά μόνο την κατάσταση. */
function lastNotifiedStatus(cell) {
  return String(cell == null ? '' : cell).split(' · ')[0].trim();
}

/**
 * Αποφασίζει ΑΝ και ΠΟΙΟ email πρέπει να σταλεί στον επισκέπτη.
 *  status        τρέχουσα κατάσταση της γραμμής
 *  lastNotified  κατάσταση για την οποία στάλθηκε ήδη email ('' αν δεν στάλθηκε ποτέ)
 *  hasEmail      υπάρχει email επισκέπτη (οι χειροκίνητες γραμμές συνήθως δεν έχουν)
 *  notifyOnExpiry ρύθμιση NOTIFY_ON_EXPIRY
 * Επιστρέφει {send: boolean, type: 'confirmed'|'rejected'|'cancelled'|'expired'|null, reason: string}
 */
function decideNotification(status, lastNotified, hasEmail, notifyOnExpiry) {
  status = String(status || '').trim();
  lastNotified = lastNotifiedStatus(lastNotified);
  if (!hasEmail) return { send: false, type: null, reason: 'no-email' };
  if (status === lastNotified) return { send: false, type: null, reason: 'already-notified' };
  var wasConfirmed = lastNotified === ST_CONFIRMED;
  var negative = [ST_REJECTED, ST_CANCELLED, ST_EXPIRED];
  // Αν ο επισκέπτης έχει ήδη ενημερωθεί για αρνητική έκβαση, δεν του στέλνουμε δεύτερο αρνητικό email.
  if (negative.indexOf(status) >= 0 && negative.indexOf(lastNotified) >= 0) return { send: false, type: null, reason: 'already-negative' };
  if (status === ST_CONFIRMED) return { send: true, type: 'confirmed', reason: 'confirmed' };
  // Αν ήταν ήδη επιβεβαιωμένο, κάθε αρνητική μετάβαση εκφράζεται ως ακύρωση (πιο ουδέτερη διατύπωση).
  if (status === ST_CANCELLED) return { send: true, type: 'cancelled', reason: 'cancelled' };
  if (status === ST_REJECTED) return { send: true, type: wasConfirmed ? 'cancelled' : 'rejected', reason: 'rejected' };
  if (status === ST_EXPIRED) {
    if (wasConfirmed) return { send: true, type: 'cancelled', reason: 'expired-after-confirm' };
    if (!notifyOnExpiry) return { send: false, type: null, reason: 'expiry-notice-off' };
    return { send: true, type: 'expired', reason: 'expired' };
  }
  return { send: false, type: null, reason: 'no-notice-for-status' };   // «Σε αναμονή» ή άγνωστη
}

// ════════════════════════════════════════════════════════════════
//  ΕΛΕΓΧΟΣ ΑΙΤΗΜΑΤΟΣ (καθαρή συνάρτηση)
// ════════════════════════════════════════════════════════════════

/** Καθαρίζει κείμενο: αφαιρεί χαρακτήρες ελέγχου, κόβει σε maxLen. Στη μονόγραμμη μορφή αφαιρεί και αλλαγές γραμμής. */
function cleanText(s, maxLen, multiline) {
  s = String(s == null ? '' : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  if (!multiline) s = s.replace(/[\r\n\t]+/g, ' ');
  else s = s.replace(/\r\n?/g, '\n');
  return s.trim().slice(0, maxLen);
}

/** Αποτρέπει formula injection στο Sheet: αν το κείμενο ξεκινά με = + - @ προστίθεται ' μπροστά. */
function sheetSafe(s) {
  s = String(s == null ? '' : s);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}
/** Αντίστροφο του sheetSafe, για όταν διαβάζουμε πίσω από το Sheet. */
function unSheetSafe(s) {
  s = String(s == null ? '' : s);
  return /^'[=+\-@]/.test(s) ? s.slice(1) : s;
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Ελέγχει ΟΛΑ τα πεδία του αιτήματος (ο server δεν εμπιστεύεται τον client).
 * Επιστρέφει {ok:true, value:{...}} ή {ok:false, code, message}.
 * Η διάρκεια (end - start) πρέπει να είναι από MIN_DAYS έως MAX_DAYS ημέρες.
 */
function validateRequest(raw, todayISO) {
  function bad(code, message) { return { ok: false, code: code, message: message }; }
  if (!raw || typeof raw !== 'object') return bad('INVALID', 'Μη έγκυρο αίτημα.');
  if (raw.website) return bad('SPAM', 'Το αίτημα δεν έγινε δεκτό.');
  var elapsed = Number(raw.elapsedMs);
  if (!(elapsed >= MIN_FORM_TIME_MS)) return bad('SPAM', 'Η φόρμα στάλθηκε πολύ γρήγορα. Δοκίμασε ξανά.');
  if (raw.consent !== true) return bad('INVALID', 'Χρειάζεται η συναίνεσή σου για την επεξεργασία των στοιχείων.');

  var v = {};
  v.apartmentId = String(raw.apartmentId == null ? '' : raw.apartmentId);
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(v.apartmentId)) return bad('INVALID', 'Μη έγκυρο διαμέρισμα.');

  v.start = raw.start;
  if (!parseISO(v.start)) return bad('INVALID', 'Μη έγκυρη ημερομηνία έναρξης.');
  v.end = raw.end;
  if (!parseISO(v.end)) return bad('INVALID', 'Μη έγκυρη ημερομηνία λήξης.');
  if (v.end <= v.start) return bad('INVALID', 'Η ημερομηνία λήξης πρέπει να είναι μετά την έναρξη.');
  v.days = diffDays(v.start, v.end);
  if (v.days < MIN_DAYS || v.days > MAX_DAYS) {
    return bad('INVALID', 'Η διάρκεια πρέπει να είναι από ' + MIN_DAYS + ' έως ' + MAX_DAYS + ' ημέρες.');
  }
  if (v.start < addDays(todayISO, EARLIEST_START_DAYS_FROM_TODAY)) return bad('INVALID', 'Η ημερομηνία έναρξης έχει περάσει ή είναι πολύ κοντινή.');
  if (v.start > addMonths(todayISO, LATEST_START_MONTHS_AHEAD)) return bad('INVALID', 'Η ημερομηνία έναρξης είναι πολύ μακρινή.');

  v.firstName = cleanText(raw.firstName, 60, false);
  v.lastName = cleanText(raw.lastName, 60, false);
  if (!v.firstName) return bad('INVALID', 'Συμπλήρωσε το όνομά σου.');
  if (!v.lastName) return bad('INVALID', 'Συμπλήρωσε το επώνυμό σου.');
  v.email = cleanText(raw.email, 120, false);
  if (!EMAIL_RE.test(v.email)) return bad('INVALID', 'Το email δεν φαίνεται σωστό.');
  v.phone = cleanText(raw.phone, 25, false);
  var digits = v.phone.replace(/[\s\-().]/g, '');
  if (!/^\+?\d{7,15}$/.test(digits)) return bad('INVALID', 'Το τηλέφωνο δεν φαίνεται σωστό.');
  v.phoneDigits = digits.replace(/^\+/, '');

  if (raw.guests === null || raw.guests === undefined || raw.guests === '') v.guests = '';
  else {
    var g = Number(raw.guests);
    if (!(Math.floor(g) === g && g >= 1 && g <= 20)) return bad('INVALID', 'Ο αριθμός ατόμων πρέπει να είναι από 1 έως 20.');
    v.guests = g;
  }
  if (raw.message != null && String(raw.message).length > 1000) return bad('INVALID', 'Το μήνυμα είναι πολύ μεγάλο (μέγιστο 1000 χαρακτήρες).');
  v.message = cleanText(raw.message, 1000, true);
  return { ok: true, value: v };
}

// ════════════════════════════════════════════════════════════════
//  ΠΡΟΣΒΑΣΗ ΣΤΟ SHEET
// ════════════════════════════════════════════════════════════════

function ss_() { return SpreadsheetApp.getActive(); }

function bookingsSheet_() {
  var sh = ss_().getSheetByName(SHEET_BOOKINGS);
  if (!sh) throw new Error('Λείπει το tab «' + SHEET_BOOKINGS + '». Τρέξε πρώτα τη συνάρτηση setup().');
  return sh;
}
function apartmentsSheet_() {
  var sh = ss_().getSheetByName(SHEET_APTS);
  if (!sh) throw new Error('Λείπει το tab «' + SHEET_APTS + '». Τρέξε πρώτα τη συνάρτηση setup().');
  return sh;
}

function parsePrice_(v) {
  if (typeof v === 'string') v = parseFloat(v.replace(/\s/g, '').replace('€', '').replace(',', '.'));
  return (typeof v === 'number' && isFinite(v) && v > 0) ? v : null;
}

/** Διαβάζει το tab «Διαμερίσματα»: [{id, name, area, price|null, active}] */
function readApartments() {
  var sh = apartmentsSheet_();
  var last = sh.getLastRow();
  if (last < 2) return [];
  var rows = sh.getRange(2, 1, last - 1, 4).getValues();
  var out = [];
  rows.forEach(function (r) {
    var id = String(r[0] || '').trim();
    if (!id) return;
    var def = null;
    DEFAULT_APARTMENTS.forEach(function (d) { if (d.id === id) def = d; });
    out.push({
      id: id, name: String(r[1] || (def ? def.name : id)), area: def ? def.area : '',
      price: parsePrice_(r[2]),
      active: String(r[3] == null ? '' : r[3]).trim().toUpperCase() !== 'ΟΧΙ'   // μόνο το «ΟΧΙ» απενεργοποιεί
    });
  });
  return out;
}

function findApartment(id) {
  var list = readApartments();
  for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
  return null;
}

/** Διαβάζει όλες τις γραμμές του tab «Κρατήσεις» ως αντικείμενα (με rowNum). */
function readAllBookings() {
  var sh = bookingsSheet_();
  var last = sh.getLastRow();
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, NUM_COLS).getValues();
  var out = [];
  vals.forEach(function (r, i) { out.push(rowToObject_(r, i + 2)); });
  return out;
}

function rowToObject_(r, rowNum) {
  var start = normalizeDateCell(r[COL.start - 1]);
  var end = normalizeDateCell(r[COL.end - 1]);
  var apt = null;
  var aptId = String(r[COL.aptId - 1] || '').trim();
  DEFAULT_APARTMENTS.forEach(function (d) { if (d.id === aptId) apt = d; });
  return {
    rowNum: rowNum,
    id: String(r[COL.id - 1] || ''),
    requested: r[COL.requested - 1],
    apartmentId: aptId,
    aptName: unSheetSafe(r[COL.aptName - 1]),
    area: apt ? apt.area : '',
    firstName: unSheetSafe(r[COL.first - 1]), lastName: unSheetSafe(r[COL.last - 1]),
    email: String(r[COL.email - 1] || '').trim(), phone: unSheetSafe(r[COL.phone - 1]),
    guests: r[COL.guests - 1], start: start, end: end, days: (start && end) ? diffDays(start, end) : '',
    price: parsePrice_(r[COL.price - 1]),
    message: unSheetSafe(r[COL.message - 1]),
    status: String(r[COL.status - 1] || '').trim(),
    note: unSheetSafe(r[COL.note - 1]),
    notified: String(r[COL.notified - 1] || '')
  };
}

/** Μόνο οι μπλοκαρισμένες κρατήσεις, σε ελάχιστη μορφή [{apartmentId,start,end}]. */
function blockingBookings_(all) {
  var out = [];
  all.forEach(function (b) {
    if (BLOCKING_STATUSES.indexOf(b.status) < 0) return;
    if (!b.apartmentId || !b.start || !b.end || b.start >= b.end) return;
    out.push({ apartmentId: b.apartmentId, start: b.start, end: b.end });
  });
  return out;
}

function newRequestId_(existing) {
  var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var day = todayAthens().replace(/-/g, '');
  for (var tries = 0; tries < 50; tries++) {
    var s = '';
    for (var i = 0; i < 4; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
    var id = 'PA-' + day + '-' + s;
    if (existing.indexOf(id) < 0) return id;
  }
  throw new Error('Δεν δημιουργήθηκε μοναδικό ID.');
}

// ════════════════════════════════════════════════════════════════
//  WEB APP: doGet / doPost
// ════════════════════════════════════════════════════════════════

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  try {
    if (p.action === 'availability') return json_(availability_());
    if (p.action === 'confirm' || p.action === 'reject') return decisionPage_(p.action, String(p.id || ''), String(p.token || ''));
    return json_({ ok: true, service: 'Solution Apartments' });
  } catch (err) {
    Logger.log('doGet σφάλμα: ' + err + (err && err.stack ? '\n' + err.stack : ''));
    return json_({ ok: false, code: 'ERROR', message: 'Παρουσιάστηκε σφάλμα. Δοκίμασε ξανά σε λίγο.' });
  }
}

function doPost(e) {
  try {
    if (e && e.parameter && e.parameter.decide) return handleDecisionPost_(e.parameter);
    var raw = JSON.parse(e.postData.contents);
    return json_(submitBooking(raw));
  } catch (err) {
    Logger.log('doPost σφάλμα: ' + err + (err && err.stack ? '\n' + err.stack : ''));
    return json_({ ok: false, code: 'ERROR', message: 'Παρουσιάστηκε σφάλμα. Δοκίμασε ξανά ή επικοινώνησε μαζί μου.' });
  }
}

/** Δημόσια διαθεσιμότητα: ΜΟΝΟ τιμές και μπλοκαρισμένες ημερομηνίες, κανένα προσωπικό στοιχείο. */
function availability_() {
  return {
    ok: true,
    apartments: readApartments().map(function (a) { return { id: a.id, pricePerMonth: a.price, active: a.active }; }),
    bookings: blockingBookings_(readAllBookings())
  };
}

/** Καταχώρηση νέου αιτήματος. Επιστρέφει {ok:true,id} ή {ok:false,code,message}. */
function submitBooking(raw) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  var created = null, failure = null;
  try {
    var v = validateRequest(raw, todayAthens());
    if (!v.ok) {
      failure = { ok: false, code: v.code, message: v.message };
    } else {
      var req = v.value;
      var apt = findApartment(req.apartmentId);
      if (!apt || !apt.active) {
        failure = { ok: false, code: 'INVALID', message: 'Το διαμέρισμα δεν είναι διαθέσιμο αυτή τη στιγμή.' };
      } else {
        var all = readAllBookings();
        if (!isRangeFree(blockingBookings_(all), apt.id, req.start, req.end)) {
          failure = { ok: false, code: 'CONFLICT', message: 'Οι ημερομηνίες μόλις δεσμεύτηκαν από άλλον ενδιαφερόμενο.' };
        } else if (countPendingFor_(all, req) >= MAX_PENDING_PER_CONTACT) {
          failure = { ok: false, code: 'RATE_LIMIT', message: 'Έχεις ήδη ' + MAX_PENDING_PER_CONTACT + ' αιτήματα που περιμένουν απάντηση. Θα επικοινωνήσω μαζί σου σύντομα.' };
        } else {
          var id = newRequestId_(all.map(function (b) { return b.id; }));
          var phoneCell = /^\+\d/.test(req.phone) ? req.phone : sheetSafe(req.phone);
          var now = new Date();
          var rowVals = [id, now, apt.id, sheetSafe(apt.name), sheetSafe(req.firstName), sheetSafe(req.lastName), req.email,
            phoneCell, req.guests, req.start, req.end, req.days, apt.price != null ? apt.price : '',
            sheetSafe(req.message), ST_PENDING, '', ''];
          var sh = bookingsSheet_();
          var rowNum = sh.getLastRow() + 1;
          sh.getRange(rowNum, 1, 1, NUM_COLS).setValues([rowVals]);
          SpreadsheetApp.flush();
          created = rowToObject_(rowVals, rowNum);
          created.requested = now;
        }
      }
    }
  } finally {
    lock.releaseLock();
  }
  if (failure) return failure;

  // Emails ΜΕΤΑ την απελευθέρωση του lock. Αν αποτύχουν, το αίτημα μένει στο Sheet.
  try { sendOwnerEmail_(created); } catch (err) { Logger.log('Αποτυχία email προς τον owner (' + created.id + '): ' + err); }
  if (SEND_CONFIRMATION_TO_VISITOR) {
    try {
      sendVisitorEmail_('received', created);
      var lk = LockService.getScriptLock(); lk.waitLock(10000);
      try { bookingsSheet_().getRange(created.rowNum, COL.notified).setValue(ST_PENDING + ' · ' + nowStamp_()); } finally { lk.releaseLock(); }
    } catch (err2) { Logger.log('Αποτυχία email προς τον επισκέπτη (' + created.id + '): ' + err2); }
  }
  return { ok: true, id: created.id };
}

function countPendingFor_(all, req) {
  var n = 0;
  all.forEach(function (b) {
    if (b.status !== ST_PENDING) return;
    var sameEmail = b.email && b.email.toLowerCase() === req.email.toLowerCase();
    var samePhone = b.phone && String(b.phone).replace(/[^\d]/g, '').replace(/^0+/, '') === req.phoneDigits.replace(/^0+/, '');
    if (sameEmail || samePhone) n++;
  });
  return n;
}

function nowStamp_() { return Utilities.formatDate(new Date(), TIMEZONE, 'dd/MM/yyyy HH:mm'); }

// ════════════════════════════════════════════════════════════════
//  ΑΠΟΦΑΣΗ ΑΠΟ ΤΟ EMAIL (σύνδεσμοι με μυστικό token)
// ════════════════════════════════════════════════════════════════

function tokenSecret_() {
  var props = PropertiesService.getScriptProperties();
  var s = props.getProperty('TOKEN_SECRET');
  if (!s) throw new Error('Λείπει το μυστικό των συνδέσμων. Τρέξε τη συνάρτηση setup().');
  return s;
}

function toHex_(bytes) {
  return bytes.map(function (b) { return ((b & 0xff) + 0x100).toString(16).slice(1); }).join('');
}

/** HMAC-SHA256 του «id|action» με το μυστικό των Script Properties. Δεν μαντεύεται. */
function makeToken_(id, action) {
  return toHex_(Utilities.computeHmacSha256Signature(id + '|' + action, tokenSecret_()));
}

function tokenOk_(id, action, token) {
  if (!id || !token) return false;
  var expected = makeToken_(id, action);
  if (expected.length !== token.length) return false;
  var diff = 0;
  for (var i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ token.charCodeAt(i);
  return diff === 0;
}

function webAppUrl_() { return ScriptApp.getService().getUrl(); }

function decisionUrl_(action, id) {
  return webAppUrl_() + '?action=' + action + '&id=' + encodeURIComponent(id) + '&token=' + makeToken_(id, action);
}

function findById_(id) {
  var all = readAllBookings();
  for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
  return null;
}

function htmlPage_(title, bodyHtml) {
  var html = '<!doctype html><html lang="el"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>' + escapeHtml(title) + '</title></head><body style="margin:0;background:#faf7f2;font-family:Arial,Helvetica,sans-serif;color:#1f2a2e">' +
    '<div style="max-width:520px;margin:32px auto;padding:0 16px"><div style="background:#fff;border-radius:14px;padding:28px;box-shadow:0 2px 14px rgba(0,0,0,.08)">' +
    '<p style="margin:0 0 16px;font-weight:700;color:#9c4a2b">' + escapeHtml(SENDER_NAME) + '</p>' + bodyHtml + '</div></div></body></html>';
  return HtmlService.createHtmlOutput(html).setTitle(title);
}

function summaryHtml_(r) {
  return '<p style="margin:0 0 16px;line-height:1.6"><b>' + escapeHtml(r.id) + '</b><br>' + escapeHtml(r.aptName) + '<br>' +
    escapeHtml(formatDMY(r.start)) + ' → ' + escapeHtml(formatDMY(r.end)) + ' (' + escapeHtml(daysText_(r.days)) + ')<br>' +
    escapeHtml(r.firstName + ' ' + r.lastName) + '</p>';
}

/** Βήμα 1 (GET): δείχνει σελίδα επιβεβαίωσης. ΔΕΝ αλλάζει τίποτα (προστασία από email scanners). */
function decisionPage_(action, id, token) {
  if (!tokenOk_(id, action, token)) {
    return htmlPage_('Μη έγκυρος σύνδεσμος', '<h2>Μη έγκυρος σύνδεσμος</h2><p>Ο σύνδεσμος δεν είναι έγκυρος ή έχει λήξει. Μπορείς να αλλάξεις την κατάσταση του αιτήματος απευθείας στο Google Sheet.</p>');
  }
  var r = findById_(id);
  if (!r) return htmlPage_('Δεν βρέθηκε', '<h2>Το αίτημα δεν βρέθηκε</h2><p>Ίσως έχει διαγραφεί από το Google Sheet.</p>');
  if (r.status !== ST_PENDING) {
    return htmlPage_('Δεν υπάρχει κάτι να γίνει', '<h2>Δεν υπάρχει κάτι να γίνει</h2>' + summaryHtml_(r) +
      '<p>Το αίτημα έχει ήδη την κατάσταση «<b>' + escapeHtml(r.status) + '</b>», οπότε δεν έγινε καμία αλλαγή και δεν στάλθηκε email. ' +
      'Αν χρειάζεται να το αλλάξεις, άλλαξε την κατάσταση στο Google Sheet.</p>');
  }
  var confirm = action === 'confirm';
  var form = '<form method="post" action="' + escapeHtml(webAppUrl_()) + '" target="_top">' +
    '<input type="hidden" name="decide" value="1"><input type="hidden" name="action" value="' + action + '">' +
    '<input type="hidden" name="id" value="' + escapeHtml(id) + '"><input type="hidden" name="token" value="' + escapeHtml(token) + '">' +
    '<button type="submit" style="background:' + (confirm ? '#2f6b4f' : '#b3261e') + ';color:#fff;border:0;border-radius:999px;padding:12px 24px;font-size:16px;font-weight:700;cursor:pointer">' +
    (confirm ? 'Ναι, επιβεβαίωση' : 'Ναι, απόρριψη') + '</button></form>';
  return htmlPage_(confirm ? 'Επιβεβαίωση αιτήματος' : 'Απόρριψη αιτήματος',
    '<h2>' + (confirm ? 'Να επιβεβαιωθεί το αίτημα;' : 'Να απορριφθεί το αίτημα;') + '</h2>' + summaryHtml_(r) +
    '<p>Ο επισκέπτης θα ενημερωθεί αυτόματα με email.</p>' + form);
}

/** Βήμα 2 (POST): η πραγματική αλλαγή της κατάστασης. */
function handleDecisionPost_(p) {
  var action = String(p.action || ''), id = String(p.id || ''), token = String(p.token || '');
  if ((action !== 'confirm' && action !== 'reject') || !tokenOk_(id, action, token)) {
    return htmlPage_('Μη έγκυρος σύνδεσμος', '<h2>Μη έγκυρος σύνδεσμος</h2><p>Δεν έγινε καμία αλλαγή.</p>');
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  var r, changed = false;
  try {
    r = findById_(id);
    if (r && r.status === ST_PENDING) {
      var newStatus = action === 'confirm' ? ST_CONFIRMED : ST_REJECTED;
      bookingsSheet_().getRange(r.rowNum, COL.status).setValue(newStatus);
      SpreadsheetApp.flush();
      r.status = newStatus; changed = true;
    }
  } finally {
    lock.releaseLock();
  }
  if (!r) return htmlPage_('Δεν βρέθηκε', '<h2>Το αίτημα δεν βρέθηκε</h2>');
  if (!changed) {
    return htmlPage_('Δεν υπάρχει κάτι να γίνει', '<h2>Δεν υπάρχει κάτι να γίνει</h2>' + summaryHtml_(r) +
      '<p>Το αίτημα έχει ήδη την κατάσταση «<b>' + escapeHtml(r.status) + '</b>». Δεν έγινε αλλαγή και δεν στάλθηκε νέο email.</p>');
  }
  // Οι αλλαγές από script δεν πυροδοτούν το onEdit, γι' αυτό καλούμε απευθείας την αποστολή.
  var res = notifyVisitorForRow(r.rowNum);
  var msg = action === 'confirm' ? 'Το αίτημα <b>' + escapeHtml(id) + '</b> επιβεβαιώθηκε' : 'Το αίτημα <b>' + escapeHtml(id) + '</b> απορρίφθηκε';
  msg += res.sent ? ' και ο ενοικιαστής ενημερώθηκε με email.' : '.';
  if (!res.sent && res.error) msg += '<br><br><b>Προσοχή:</b> το email προς τον επισκέπτη δεν στάλθηκε (' + escapeHtml(res.error) + '). Στο Google Sheet, από το μενού «Solution Apartments», διάλεξε «Επανάληψη αποστολής ειδοποιήσεων».';
  return htmlPage_('Έγινε', '<h2>Έγινε</h2><p>' + msg + '</p>' + summaryHtml_(r));
}

// ════════════════════════════════════════════════════════════════
//  ΕΙΔΟΠΟΙΗΣΗ ΕΠΙΣΚΕΠΤΗ (idempotent, με lock)
// ════════════════════════════════════════════════════════════════

/**
 * Στέλνει στον επισκέπτη το email που αντιστοιχεί στην τρέχουσα κατάσταση της γραμμής,
 * ΜΟΝΟ αν δεν έχει ήδη σταλεί για αυτή την κατάσταση. Η «Τελευταία ειδοποίηση» ενημερώνεται
 * μόνο μετά από επιτυχή αποστολή. Επιστρέφει {sent, reason?, error?}.
 */
function notifyVisitorForRow(rowNum) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = bookingsSheet_();
    var r = rowToObject_(sh.getRange(rowNum, 1, 1, NUM_COLS).getValues()[0], rowNum);
    var d = decideNotification(r.status, r.notified, !!r.email && EMAIL_RE.test(r.email), NOTIFY_ON_EXPIRY);
    if (!d.send) return { sent: false, reason: d.reason };
    try {
      sendVisitorEmail_(d.type, r);
    } catch (err) {
      Logger.log('Αποτυχία email (' + (r.id || 'γραμμή ' + rowNum) + ', ' + d.type + '): ' + err);
      try { sh.getRange(rowNum, COL.notified).setNote('Η αποστολή email απέτυχε (' + nowStamp_() + '): ' + err + '\nΜενού «Solution Apartments» → «Επανάληψη αποστολής ειδοποιήσεων».'); } catch (e2) { /* αγνοείται */ }
      return { sent: false, error: String(err) };
    }
    var cell = sh.getRange(rowNum, COL.notified);
    cell.setValue(r.status + ' · ' + nowStamp_());
    try { cell.clearNote(); } catch (e3) { /* αγνοείται */ }
    return { sent: true, type: d.type };
  } finally {
    lock.releaseLock();
  }
}

/** Installable trigger: αντιδρά ΜΟΝΟ σε αλλαγή της στήλης «Κατάσταση» στο tab «Κρατήσεις». */
function onSheetEdit(e) {
  try {
    if (!e || !e.range) return;
    var sh = e.range.getSheet();
    if (sh.getName() !== SHEET_BOOKINGS) return;
    if (e.range.getColumn() > COL.status || e.range.getLastColumn() < COL.status) return;
    var first = Math.max(2, e.range.getRow()), last = Math.min(e.range.getLastRow(), first + 49);
    var failed = 0, sent = 0;
    for (var row = first; row <= last; row++) {
      var res = notifyVisitorForRow(row);
      if (res.sent) sent++;
      if (res.error) failed++;
    }
    if (failed) ss_().toast('Η αποστολή email στον επισκέπτη απέτυχε. Δες το σχόλιο στο κελί «Τελευταία ειδοποίηση».', 'Solution Apartments', 10);
    else if (sent) ss_().toast('Στάλθηκε ενημέρωση στον επισκέπτη.', 'Solution Apartments', 5);
  } catch (err) {
    Logger.log('onSheetEdit σφάλμα: ' + err);
  }
}

/** Δοκιμάζει ξανά τις ειδοποιήσεις που απέτυχαν (γραμμές που δημιούργησε το site, δηλ. έχουν ID). */
function retryFailedNotifications() {
  var all = readAllBookings(), sent = 0, failed = 0;
  all.forEach(function (b) {
    if (!/^PA-/.test(b.id)) return;
    var d = decideNotification(b.status, b.notified, !!b.email && EMAIL_RE.test(b.email), NOTIFY_ON_EXPIRY);
    if (!d.send) return;
    var res = notifyVisitorForRow(b.rowNum);
    if (res.sent) sent++; else if (res.error) failed++;
  });
  var msg = 'Στάλθηκαν: ' + sent + ' · Απέτυχαν: ' + failed;
  Logger.log(msg);
  try { ss_().toast(msg, 'Solution Apartments', 8); } catch (e) { /* αγνοείται */ }
}

/** Trigger κάθε ώρα: τα «Σε αναμονή» που ξεπέρασαν PENDING_EXPIRY_DAYS γίνονται «Έληξε». */
function expirePending() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  var expiredRows = [];
  try {
    var sh = bookingsSheet_();
    var cutoff = new Date().getTime() - PENDING_EXPIRY_DAYS * MS_DAY;
    readAllBookings().forEach(function (b) {
      if (b.status !== ST_PENDING) return;
      if (Object.prototype.toString.call(b.requested) !== '[object Date]') return;   // χειροκίνητες γραμμές δεν λήγουν
      if (b.requested.getTime() > cutoff) return;
      sh.getRange(b.rowNum, COL.status).setValue(ST_EXPIRED);
      expiredRows.push(b.rowNum);
    });
    if (expiredRows.length) SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  expiredRows.forEach(function (rowNum) { notifyVisitorForRow(rowNum); });
  return expiredRows.length;
}

// ════════════════════════════════════════════════════════════════
//  EMAILS
// ════════════════════════════════════════════════════════════════

function money_(n) { return n == null || n === '' ? '' : (Math.round(n * 100) / 100).toString().replace('.', ',') + ' €'; }

function nl2br_(s) { return escapeHtml(s).replace(/\n/g, '<br>'); }

function sheetUrl_() { return ss_().getUrl(); }

function daysText_(n) { return n == 1 ? '1 ημέρα' : n + ' ημέρες'; }

/** Γραμμές σύνοψης [[ετικέτα, τιμή], ...] κοινές για τα emails. */
function summaryRows_(r) {
  var rows = [['Διαμέρισμα', r.aptName],
    ['Έναρξη', formatDMY(r.start)], ['Λήξη (ημέρα παράδοσης)', formatDMY(r.end)], ['Διάρκεια', daysText_(r.days)]];
  if (r.price != null) rows.push(['Τιμή (ανά μήνα)', money_(r.price) + ' / μήνα']);
  rows.push(['Κωδικός αιτήματος', r.id]);
  return rows;
}

function tableHtml_(rows) {
  var h = '<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:16px 0">';
  rows.forEach(function (row) {
    h += '<tr><td style="padding:8px 12px 8px 0;border-bottom:1px solid #eee;color:#55616a;vertical-align:top;width:42%">' + escapeHtml(row[0]) +
      '</td><td style="padding:8px 0;border-bottom:1px solid #eee;font-weight:600;vertical-align:top">' + escapeHtml(row[1]) + '</td></tr>';
  });
  return h + '</table>';
}

function tableText_(rows) { return rows.map(function (r) { return r[0] + ': ' + r[1]; }).join('\n'); }

function buttonHtml_(url, label, color) {
  return '<a href="' + escapeHtml(url) + '" style="display:inline-block;background:' + color + ';color:#fff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px;margin:0 8px 8px 0">' + escapeHtml(label) + '</a>';
}

function shellHtml_(innerHtml, footerHtml) {
  return '<div style="background:#faf7f2;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:#1f2a2e">' +
    '<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:14px;padding:28px">' +
    '<p style="margin:0 0 18px;font-size:18px;font-weight:700;color:#9c4a2b">' + escapeHtml(SENDER_NAME) + '</p>' + innerHtml + '</div>' +
    '<p style="max-width:560px;margin:14px auto 0;font-size:12px;color:#7a838a;text-align:center;line-height:1.5">' + footerHtml + '</p></div>';
}

function contactLinesText_() {
  var t = 'Email: ' + OWNER_EMAIL;
  if (OWNER_PHONE) t += '\nΤηλέφωνο: ' + OWNER_PHONE;
  return t;
}
function contactLinesHtml_() {
  var h = 'Email: <a href="mailto:' + escapeHtml(OWNER_EMAIL) + '" style="color:#9c4a2b">' + escapeHtml(OWNER_EMAIL) + '</a>';
  if (OWNER_PHONE) h += '<br>Τηλέφωνο: ' + escapeHtml(OWNER_PHONE);
  return h;
}

/** Email προς τον owner για νέο αίτημα, με κουμπιά Επιβεβαίωση / Απόρριψη. */
function sendOwnerEmail_(r) {
  var rows = summaryRows_(r);
  var contact = [['Ονοματεπώνυμο', r.firstName + ' ' + r.lastName], ['Email', r.email], ['Τηλέφωνο', r.phone]];
  if (r.guests !== '' && r.guests != null) contact.push(['Άτομα', String(r.guests)]);
  var requested = Utilities.formatDate(r.requested, TIMEZONE, 'dd/MM/yyyy HH:mm');
  var confirmUrl = decisionUrl_('confirm', r.id), rejectUrl = decisionUrl_('reject', r.id);
  var subject = 'Νέο αίτημα: ' + r.aptName + ' · ' + formatDMY(r.start) + ' → ' + formatDMY(r.end) + ' · ' + r.firstName + ' ' + r.lastName;

  var html = shellHtml_(
    '<h2 style="margin:0 0 8px;font-size:20px">Νέο αίτημα ενοικίασης</h2>' +
    '<p style="margin:0 0 8px;color:#55616a">Ημερομηνία αιτήματος: ' + escapeHtml(requested) + '</p>' +
    tableHtml_(rows) + '<h3 style="margin:20px 0 0;font-size:16px">Στοιχεία επισκέπτη</h3>' + tableHtml_(contact) +
    (r.message ? '<h3 style="margin:20px 0 6px;font-size:16px">Μήνυμα</h3><p style="margin:0 0 16px;background:#faf7f2;padding:12px;border-radius:8px;line-height:1.5">' + nl2br_(r.message) + '</p>' : '') +
    '<p style="margin:20px 0 8px">Οι ημερομηνίες είναι ήδη κρατημένες προσωρινά. Απόφαση:</p>' +
    buttonHtml_(confirmUrl, '✔ Επιβεβαίωση', '#2f6b4f') + buttonHtml_(rejectUrl, '✖ Απόρριψη', '#b3261e') +
    '<p style="margin:16px 0 0;font-size:13px"><a href="' + escapeHtml(sheetUrl_()) + '" style="color:#9c4a2b">Άνοιγμα του Google Sheet</a> · ' +
    'Μπορείς επίσης να αλλάξεις την «Κατάσταση» απευθείας στο Sheet.</p>',
    'Αν δεν αποφασίσεις μέσα σε ' + PENDING_EXPIRY_DAYS + ' ημέρες, το αίτημα λήγει αυτόματα και οι ημερομηνίες ελευθερώνονται. Αν απαντήσεις σε αυτό το email, η απάντηση πηγαίνει στον επισκέπτη.');

  var text = 'ΝΕΟ ΑΙΤΗΜΑ ΕΝΟΙΚΙΑΣΗΣ\nΗμερομηνία αιτήματος: ' + requested + '\n\n' + tableText_(rows) + '\n\nΣτοιχεία επισκέπτη\n' + tableText_(contact) +
    (r.message ? '\n\nΜήνυμα:\n' + r.message : '') + '\n\n✔ Επιβεβαίωση: ' + confirmUrl + '\n✖ Απόρριψη: ' + rejectUrl +
    '\n\nGoogle Sheet: ' + sheetUrl_() + '\nΑν δεν αποφασίσεις σε ' + PENDING_EXPIRY_DAYS + ' ημέρες, το αίτημα λήγει αυτόματα.';

  MailApp.sendEmail({ to: OWNER_EMAIL, subject: subject, body: text, htmlBody: html, name: SENDER_NAME, replyTo: r.email });
}

/** Email προς τον επισκέπτη. type: received | confirmed | rejected | cancelled | expired */
function sendVisitorEmail_(type, r) {
  var rows = summaryRows_(r);
  var hello = 'Γεια σου ' + r.firstName + ',';
  var title, lines = [], afterTable = [];
  var siteLine = SITE_URL ? 'Μπορείς να δεις άλλες ημερομηνίες ή άλλα διαμερίσματα στο ' + SITE_URL : '';

  if (type === 'received') {
    title = 'Λάβαμε το αίτημά σου';
    lines = ['Ευχαριστώ για το ενδιαφέρον! Λάβαμε το αίτημά σου και οι ημερομηνίες έχουν κρατηθεί προσωρινά για σένα.',
      'Θα επικοινωνήσω μαζί σου σύντομα. Αν δεν υπάρξει απόφαση μέσα σε ' + PENDING_EXPIRY_DAYS + ' ημέρες, το αίτημα λήγει αυτόματα και οι ημερομηνίες ελευθερώνονται.'];
  } else if (type === 'confirmed') {
    title = 'Το αίτημά σου επιβεβαιώθηκε';
    lines = ['Το αίτημά σου επιβεβαιώθηκε.'];
    afterTable = ['Θα επικοινωνήσω μαζί σου για να κανονίσουμε τη συμφωνία και την παράδοση του διαμερίσματος. Μπορείς και εσύ να επικοινωνήσεις απευθείας μαζί μου:'];
  } else if (type === 'rejected') {
    title = 'Σχετικά με το αίτημά σου';
    lines = ['Σε ευχαριστώ για το ενδιαφέρον. Δυστυχώς δεν μπορώ να ολοκληρώσω το αίτημά σου για τις συγκεκριμένες ημερομηνίες και οι ημερομηνίες έχουν αποδεσμευτεί.'];
    if (siteLine) afterTable = [siteLine];
  } else if (type === 'cancelled') {
    title = 'Ακύρωση αιτήματος';
    lines = ['Σε ενημερώνω ότι το αίτημά σου ακυρώθηκε και οι ημερομηνίες έχουν αποδεσμευτεί.'];
    if (siteLine) afterTable = [siteLine];
  } else if (type === 'expired') {
    title = 'Το αίτημά σου έληξε';
    lines = ['Το αίτημά σου έληξε και οι ημερομηνίες αποδεσμεύτηκαν. Αν ενδιαφέρεσαι ακόμα, κάνε νέο αίτημα από το site' + (SITE_URL ? ': ' + SITE_URL : '.')];
  } else {
    throw new Error('Άγνωστος τύπος email: ' + type);
  }

  var noteBlockHtml = '', noteBlockText = '';
  if (type !== 'received' && type !== 'expired' && r.note) {
    noteBlockHtml = '<h3 style="margin:20px 0 6px;font-size:16px">Σημείωση</h3><p style="margin:0 0 16px;background:#faf7f2;padding:12px;border-radius:8px;line-height:1.5">' + nl2br_(r.note) + '</p>';
    noteBlockText = '\n\nΣημείωση:\n' + r.note;
  }
  var showContact = (type === 'confirmed' || type === 'received');

  var html = shellHtml_(
    '<h2 style="margin:0 0 12px;font-size:20px">' + escapeHtml(title) + '</h2><p style="margin:0 0 10px">' + escapeHtml(hello) + '</p>' +
    lines.map(function (l) { return '<p style="margin:0 0 10px;line-height:1.6">' + escapeHtml(l) + '</p>'; }).join('') +
    tableHtml_(rows) +
    afterTable.map(function (l) { return '<p style="margin:0 0 10px;line-height:1.6">' + escapeHtml(l) + '</p>'; }).join('') +
    (type === 'confirmed' ? '<p style="margin:0 0 10px;line-height:1.6">' + contactLinesHtml_() + '</p>' : '') + noteBlockHtml,
    'Αυτό το μήνυμα στάλθηκε αυτόματα από το ' + escapeHtml(SENDER_NAME) + '. Μπορείς να απαντήσεις απευθείας σε αυτό το email.' +
    (showContact ? '<br>' + contactLinesHtml_() : ''));

  var text = hello + '\n\n' + lines.join('\n\n') + '\n\n' + tableText_(rows) +
    (afterTable.length ? '\n\n' + afterTable.join('\n') : '') + (type === 'confirmed' ? '\n' + contactLinesText_() : '') + noteBlockText +
    '\n\n— Αυτό το μήνυμα στάλθηκε αυτόματα από το ' + SENDER_NAME + '. Μπορείς να απαντήσεις απευθείας σε αυτό το email.' +
    (showContact && type !== 'confirmed' ? '\n' + contactLinesText_() : '');

  MailApp.sendEmail({ to: r.email, subject: title + ' – ' + SENDER_NAME, body: text, htmlBody: html, name: SENDER_NAME, replyTo: OWNER_EMAIL });
}

// ════════════════════════════════════════════════════════════════
//  ΕΓΚΑΤΑΣΤΑΣΗ: τρέξε τη setup() ΜΙΑ φορά
// ════════════════════════════════════════════════════════════════

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Solution Apartments')
    .addItem('Επανάληψη αποστολής ειδοποιήσεων', 'retryFailedNotifications')
    .addItem('Λήξη εκπρόθεσμων αιτημάτων τώρα', 'expirePending')
    .addToUi();
}

/**
 * Δημιουργεί/ετοιμάζει τα tabs, τη μορφοποίηση, τα dropdowns, το μυστικό των συνδέσμων και τα triggers.
 * Είναι ασφαλές να τρέξει ξανά: δεν σβήνει δεδομένα και δεν δημιουργεί διπλά triggers.
 */
function setup() {
  var ss = ss_();
  ss.setSpreadsheetTimeZone(TIMEZONE);

  // ── Tab «Κρατήσεις» ──
  var sh = ss.getSheetByName(SHEET_BOOKINGS);
  if (!sh) {
    var first = ss.getSheets()[0];
    if (first && first.getLastRow() === 0 && !ss.getSheetByName(SHEET_APTS)) { sh = first; sh.setName(SHEET_BOOKINGS); }
    else sh = ss.insertSheet(SHEET_BOOKINGS);
  }
  var maxRows = Math.max(sh.getMaxRows(), 1000);
  if (sh.getMaxRows() < maxRows) sh.insertRowsAfter(sh.getMaxRows(), maxRows - sh.getMaxRows());
  if (sh.getMaxColumns() < NUM_COLS) sh.insertColumnsAfter(sh.getMaxColumns(), NUM_COLS - sh.getMaxColumns());
  var header = sh.getRange(1, 1, 1, NUM_COLS);
  header.setValues([BOOKING_HEADERS]).setFontWeight('bold').setBackground('#9c4a2b').setFontColor('#ffffff').setVerticalAlignment('middle').setWrap(true);
  sh.setFrozenRows(1);
  sh.setRowHeight(1, 44);

  // Στήλες κειμένου: οι ημερομηνίες/τα id μένουν ως text, και τα «=...» δεν εκτελούνται ως τύποι.
  [COL.id, COL.aptId, COL.aptName, COL.first, COL.last, COL.email, COL.phone, COL.start, COL.end, COL.message, COL.status, COL.note, COL.notified].forEach(function (c) {
    sh.getRange(2, c, maxRows - 1, 1).setNumberFormat('@');
  });
  sh.getRange(2, COL.requested, maxRows - 1, 1).setNumberFormat('dd/mm/yyyy hh:mm');
  sh.getRange(2, COL.price, maxRows - 1, 1).setNumberFormat('#,##0.00 "€"');

  var widths = [150, 130, 110, 260, 110, 130, 210, 140, 60, 100, 100, 70, 100, 300, 130, 260, 190];
  widths.forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });

  var statusRange = sh.getRange(2, COL.status, maxRows - 1, 1);
  statusRange.setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(STATUSES, true).setAllowInvalid(false).build());

  var all = sh.getRange(2, 1, maxRows - 1, NUM_COLS);
  var statusCol = 'O';   // COL.status = 15 = στήλη O
  sh.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=$' + statusCol + '2="' + ST_PENDING + '"').setBackground('#fde8cc').setRanges([all]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=$' + statusCol + '2="' + ST_CONFIRMED + '"').setBackground('#d7efe0').setRanges([all]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=OR($' + statusCol + '2="' + ST_REJECTED + '",$' + statusCol + '2="' + ST_CANCELLED + '",$' + statusCol + '2="' + ST_EXPIRED + '")').setBackground('#e6e6e6').setFontColor('#777777').setRanges([all]).build()
  ]);

  // ── Tab «Διαμερίσματα» ──
  var ap = ss.getSheetByName(SHEET_APTS);
  if (!ap) ap = ss.insertSheet(SHEET_APTS);
  ap.getRange(1, 1, 1, 4).setValues([['id', 'Όνομα', 'Τιμή ανά μήνα (€)', 'Ενεργό (ΝΑΙ/ΟΧΙ)']])
    .setFontWeight('bold').setBackground('#9c4a2b').setFontColor('#ffffff');
  ap.setFrozenRows(1);
  if (ap.getLastRow() < 2) {
    ap.getRange(2, 1, DEFAULT_APARTMENTS.length, 4).setValues(DEFAULT_APARTMENTS.map(function (a) { return [a.id, a.name, '', 'ΝΑΙ']; }));
  }
  ap.getRange(2, 1, 50, 2).setNumberFormat('@');
  ap.getRange(2, 3, 50, 1).setNumberFormat('#,##0.00').setDataValidation(
    SpreadsheetApp.newDataValidation().requireNumberGreaterThan(0).setAllowInvalid(false).setHelpText('Γράψε την τιμή ανά μήνα, μόνο αριθμό (π.χ. 450).').build());
  ap.getRange(2, 4, 50, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['ΝΑΙ', 'ΟΧΙ'], true).setAllowInvalid(false).build());
  [100, 420, 150, 150].forEach(function (w, i) { ap.setColumnWidth(i + 1, w); });

  // ── Μυστικό για τους συνδέσμους Επιβεβαίωση/Απόρριψη ──
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('TOKEN_SECRET')) props.setProperty('TOKEN_SECRET', Utilities.getUuid() + Utilities.getUuid());

  // ── Triggers (χωρίς διπλοεγγραφές) ──
  ScriptApp.getProjectTriggers().forEach(function (t) {
    var fn = t.getHandlerFunction();
    if (fn === 'onSheetEdit' || fn === 'expirePending') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('onSheetEdit').forSpreadsheet(ss).onEdit().create();
  ScriptApp.newTrigger('expirePending').timeBased().everyHours(1).create();

  ss.toast('Η εγκατάσταση ολοκληρώθηκε. Συμπλήρωσε τις τιμές στο tab «' + SHEET_APTS + '» και κάνε Deploy ως Web app.', 'Solution Apartments', 15);
  Logger.log('setup ολοκληρώθηκε.');
}
