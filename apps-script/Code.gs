/**
 * ════════════════════════════════════════════════════════════════
 *  Solution Apartments – Backend (Google Apps Script)
 * ════════════════════════════════════════════════════════════════
 *  Δέχεται τα αιτήματα από το site και τα στέλνει ΩΣ EMAIL στο OWNER_EMAIL.
 *  Δεν υπάρχει Google Sheet και δεν μπλοκάρονται ποτέ ημερομηνίες:
 *   • στέλνει email σε σένα με όλα τα στοιχεία του αιτήματος
 *     (πατώντας «Απάντηση» απαντάς κατευθείαν στον επισκέπτη)
 *   • στέλνει στον επισκέπτη email «Λάβαμε το αίτημά σου»
 *
 *  Οδηγίες εγκατάστασης: βλ. ΟΔΗΓΙΕΣ.md στο repo.
 *  ΠΡΟΣΟΧΗ: μετά από ΚΑΘΕ αλλαγή του κώδικα πρέπει να κάνεις νέο version του deployment
 *  (Deploy → Manage deployments → Edit → New version), αλλιώς τρέχει ο παλιός κώδικας.
 */

// ──────────────── ΡΥΘΜΙΣΕΙΣ (αλλάζεις μόνο αυτά) ────────────────

/** Εδώ φτάνουν τα αιτήματα και από εδώ φεύγουν τα emails. */
var OWNER_EMAIL = 'solutionapartmentsgreece@gmail.com';
/** Τηλέφωνο που εμφανίζεται στα emails προς τον επισκέπτη (κενό = δεν εμφανίζεται). */
var OWNER_PHONE = '+30 693 181 7597';
/** Η διεύθυνση του site. TODO: όταν αποκτήσεις domain, άλλαξέ τη (π.χ. 'https://www.solutionapartments.gr/'). */
var SITE_URL = 'https://sofialoukisa.github.io/house/';
/** Το όνομα που βλέπει ο επισκέπτης ως αποστολέα. */
var SENDER_NAME = 'Solution Apartments';

/** Στέλνεται email «Λάβαμε το αίτημά σου» στον επισκέπτη; */
var SEND_CONFIRMATION_TO_VISITOR = true;
/** Μέγιστος αριθμός αιτημάτων ανά ημέρα για το ίδιο email ή το ίδιο τηλέφωνο (αντι-κατάχρηση). */
var MAX_REQUESTS_PER_CONTACT_PER_DAY = 3;
/**
 * Μέγιστος αριθμός αιτημάτων συνολικά ανά ημέρα. Η Google επιτρέπει περίπου 100 emails την ημέρα
 * για κανονικό Gmail και κάθε αίτημα στέλνει 2, οπότε το 45 προστατεύει από «γέμισμα» του ορίου.
 */
var MAX_REQUESTS_PER_DAY = 45;

/** Κανόνες κράτησης: ΙΔΙΟΙ με το js/config.js του site. */
var MIN_DAYS = 1;
var MAX_DAYS = 731;   // 2 χρόνια (731 ημέρες καλύπτουν κάθε διάστημα 24 μηνών, ακόμα και με δίσεκτο έτος)
var EARLIEST_START_DAYS_FROM_TODAY = 1;
var LATEST_START_MONTHS_AHEAD = 24;
/** Ελάχιστος χρόνος συμπλήρωσης φόρμας (ms) – αντι-spam. */
var MIN_FORM_TIME_MS = 3000;

// ──────────────── ΣΤΑΘΕΡΕΣ (μην τις αλλάξεις) ────────────────

var TIMEZONE = 'Europe/Athens';

/** Τα διαμερίσματα που δέχονται αιτήματα (το id πρέπει να είναι ίδιο με του js/config.js). */
var APARTMENTS = [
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

// ════════════════════════════════════════════════════════════════
//  ΕΛΕΓΧΟΣ ΑΙΤΗΜΑΤΟΣ (καθαρές συναρτήσεις)
// ════════════════════════════════════════════════════════════════

/** Καθαρίζει κείμενο: αφαιρεί χαρακτήρες ελέγχου, κόβει σε maxLen. Στη μονόγραμμη μορφή αφαιρεί και αλλαγές γραμμής. */
function cleanText(s, maxLen, multiline) {
  s = String(s == null ? '' : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  if (!multiline) s = s.replace(/[\r\n\t]+/g, ' ');
  else s = s.replace(/\r\n?/g, '\n');
  return s.trim().slice(0, maxLen);
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function findApartment(id) {
  for (var i = 0; i < APARTMENTS.length; i++) if (APARTMENTS[i].id === id) return APARTMENTS[i];
  return null;
}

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
  if (!findApartment(v.apartmentId)) return bad('INVALID', 'Μη έγκυρο διαμέρισμα.');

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
  v.phoneDigits = digits.replace(/^\+/, '').replace(/^0+/, '');

  if (raw.guests === null || raw.guests === undefined || raw.guests === '') v.guests = '';
  else {
    var g = Number(raw.guests);
    if (!(Math.floor(g) === g && g >= 1 && g <= 20)) return bad('INVALID', 'Ο αριθμός ατόμων πρέπει να είναι από 1 έως 20.');
    v.guests = g;
  }
  if (raw.message != null && String(raw.message).length > 1000) return bad('INVALID', 'Το μήνυμα είναι πολύ μεγάλο (μέγιστο 1000 χαρακτήρες).');
  v.message = cleanText(raw.message, 1000, true);
  v.clientRequestId = /^[A-Za-z0-9_-]{8,64}$/.test(String(raw.requestId || '')) ? String(raw.requestId) : '';
  return { ok: true, value: v };
}

// ════════════════════════════════════════════════════════════════
//  WEB APP: doGet / doPost
// ════════════════════════════════════════════════════════════════

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Απλός έλεγχος ότι το web app τρέχει: ανοίγεις το URL /exec στον browser και βλέπεις {"ok":true,...}. */
function doGet() {
  return json_({ ok: true, service: 'Solution Apartments' });
}

function doPost(e) {
  try {
    var raw = JSON.parse(e.postData.contents);
    return json_(submitRequest(raw));
  } catch (err) {
    Logger.log('doPost σφάλμα: ' + err + (err && err.stack ? '\n' + err.stack : ''));
    return json_({ ok: false, code: 'ERROR', message: 'Παρουσιάστηκε σφάλμα. Δοκίμασε ξανά ή επικοινώνησε μαζί μας.' });
  }
}

function newRequestId_() {
  var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = '';
  for (var i = 0; i < 4; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
  return 'PA-' + todayAthens().replace(/-/g, '') + '-' + s;
}

function sha_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text).map(function (b) { return ((b & 0xff) + 0x100).toString(16).slice(1); }).join('').slice(0, 24);
}

/**
 * Αυξάνει έναν ημερήσιο μετρητή και επιστρέφει false αν ξεπεράστηκε το όριο.
 * Οι μετρητές αποθηκεύονται στα Script Properties, με την ημερομηνία στο κλειδί, και οι παλιοί σβήνονται.
 */
function bumpCounters_(keys, limits, day) {
  var props = PropertiesService.getScriptProperties();
  var all = props.getProperties();
  Object.keys(all).forEach(function (k) { if (k.indexOf('c:') === 0 && k.indexOf('c:' + day + ':') !== 0) props.deleteProperty(k); });
  for (var i = 0; i < keys.length; i++) {
    var n = parseInt(all['c:' + day + ':' + keys[i]] || '0', 10);
    if (n >= limits[i]) return false;
  }
  keys.forEach(function (k) {
    var n = parseInt(all['c:' + day + ':' + k] || '0', 10);
    props.setProperty('c:' + day + ':' + k, String(n + 1));
  });
  return true;
}

/**
 * Παραλαβή αιτήματος: έλεγχος, όρια αντι-κατάχρησης, email σε σένα (και στον επισκέπτη).
 * Επιστρέφει {ok:true,id} ή {ok:false,code,message}.
 * Αν το email προς εσένα αποτύχει, επιστρέφεται ΣΦΑΛΜΑ (αλλιώς το αίτημα θα χανόταν χωρίς να το μάθει κανείς).
 */
function submitRequest(raw) {
  var today = todayAthens();
  var v = validateRequest(raw, today);
  if (!v.ok) return { ok: false, code: v.code, message: v.message };
  var req = v.value;
  var apt = findApartment(req.apartmentId);

  var cache = CacheService.getScriptCache();
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  var id;
  try {
    // Ίδιο requestId (π.χ. αυτόματη επανάληψη του browser) δεν ξαναστέλνει email.
    if (req.clientRequestId) {
      var seen = cache.get('req:' + req.clientRequestId);
      if (seen) return { ok: true, id: seen };
    }
    var okLimits = bumpCounters_(
      ['all', 'e:' + sha_(req.email.toLowerCase()), 'p:' + sha_(req.phoneDigits)],
      [MAX_REQUESTS_PER_DAY, MAX_REQUESTS_PER_CONTACT_PER_DAY, MAX_REQUESTS_PER_CONTACT_PER_DAY], today);
    if (!okLimits) {
      return { ok: false, code: 'RATE_LIMIT', message: 'Έχουν σταλεί πολλά αιτήματα σήμερα. Δοκίμασε αύριο ή επικοινώνησε μαζί μας τηλεφωνικά.' };
    }
    id = newRequestId_();
    if (req.clientRequestId) cache.put('req:' + req.clientRequestId, id, 21600);
  } finally {
    lock.releaseLock();
  }

  var r = {
    id: id, requested: new Date(), aptName: apt.name, area: apt.area, start: req.start, end: req.end, days: req.days,
    firstName: req.firstName, lastName: req.lastName, email: req.email, phone: req.phone, guests: req.guests, message: req.message
  };
  try {
    sendOwnerEmail_(r);
  } catch (err) {
    Logger.log('Αποτυχία email προς τον owner (' + id + '): ' + err);
    if (req.clientRequestId) cache.remove('req:' + req.clientRequestId);   // να επιτραπεί νέα προσπάθεια
    return { ok: false, code: 'ERROR', message: 'Το αίτημα δεν μπόρεσε να σταλεί. Δοκίμασε ξανά ή επικοινώνησε μαζί μας.' };
  }
  if (SEND_CONFIRMATION_TO_VISITOR) {
    try { sendVisitorEmail_(r); } catch (err2) { Logger.log('Αποτυχία email προς τον επισκέπτη (' + id + '): ' + err2); }
  }
  return { ok: true, id: id };
}

// ════════════════════════════════════════════════════════════════
//  EMAILS
// ════════════════════════════════════════════════════════════════

function nl2br_(s) { return escapeHtml(s).replace(/\n/g, '<br>'); }

function daysText_(n) { return n == 1 ? '1 ημέρα' : n + ' ημέρες'; }

/** Γραμμές σύνοψης [[ετικέτα, τιμή], ...] κοινές για τα emails. */
function summaryRows_(r) {
  return [['Διαμέρισμα', r.aptName], ['Έναρξη', formatDMY(r.start)], ['Λήξη (ημέρα παράδοσης)', formatDMY(r.end)],
    ['Διάρκεια', daysText_(r.days)], ['Κωδικός αιτήματος', r.id]];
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

/** Email προς εσένα: όλα τα στοιχεία του αιτήματος. Το replyTo είναι το email του επισκέπτη. */
function sendOwnerEmail_(r) {
  var rows = summaryRows_(r);
  var contact = [['Ονοματεπώνυμο', r.firstName + ' ' + r.lastName], ['Τηλέφωνο', r.phone], ['Email', r.email]];
  if (r.guests !== '' && r.guests != null) contact.push(['Άτομα', String(r.guests)]);
  var requested = Utilities.formatDate(r.requested, TIMEZONE, 'dd/MM/yyyy HH:mm');
  var subject = 'Νέο αίτημα: ' + r.aptName + ' · ' + formatDMY(r.start) + ' → ' + formatDMY(r.end) + ' · ' + r.firstName + ' ' + r.lastName;

  var html = shellHtml_(
    '<h2 style="margin:0 0 8px;font-size:20px">Νέο αίτημα ενοικίασης</h2>' +
    '<p style="margin:0 0 12px;color:#55616a">Ημερομηνία αιτήματος: ' + escapeHtml(requested) + '</p>' +
    '<p style="margin:0 0 12px;background:#f3e1d8;padding:12px;border-radius:8px;line-height:1.5"><b>Να τον καλέσεις:</b> ' + escapeHtml(r.phone) +
    '<br>Επιβεβαίωσε τη διαθεσιμότητα και συμφωνήστε την τιμή ανά ημέρα. Μπορείς και να απαντήσεις σε αυτό το email: η απάντηση πηγαίνει στον επισκέπτη.</p>' +
    tableHtml_(rows) + '<h3 style="margin:20px 0 0;font-size:16px">Στοιχεία επισκέπτη</h3>' + tableHtml_(contact) +
    (r.message ? '<h3 style="margin:20px 0 6px;font-size:16px">Μήνυμα</h3><p style="margin:0 0 16px;background:#faf7f2;padding:12px;border-radius:8px;line-height:1.5">' + nl2br_(r.message) + '</p>' : ''),
    'Οι ημερομηνίες δεν δεσμεύονται αυτόματα: μπορεί να υπάρχουν και άλλα αιτήματα για τις ίδιες ημέρες. Αν απαντήσεις σε αυτό το email, η απάντηση πηγαίνει στον επισκέπτη.');

  var text = 'ΝΕΟ ΑΙΤΗΜΑ ΕΝΟΙΚΙΑΣΗΣ\nΗμερομηνία αιτήματος: ' + requested + '\n\nΝΑ ΤΟΝ ΚΑΛΕΣΕΙΣ: ' + r.phone +
    '\n(επιβεβαίωσε τη διαθεσιμότητα και συμφωνήστε την τιμή ανά ημέρα)\n\n' + tableText_(rows) + '\n\nΣτοιχεία επισκέπτη\n' + tableText_(contact) +
    (r.message ? '\n\nΜήνυμα:\n' + r.message : '') + '\n\nΑν απαντήσεις σε αυτό το email, η απάντηση πηγαίνει στον επισκέπτη.';

  MailApp.sendEmail({ to: OWNER_EMAIL, subject: subject, body: text, htmlBody: html, name: SENDER_NAME, replyTo: r.email });
}

/** Email προς τον επισκέπτη «Λάβαμε το αίτημά σου». Χωρίς υποσχέσεις κράτησης. */
function sendVisitorEmail_(r) {
  var rows = summaryRows_(r);
  var title = 'Λάβαμε το αίτημά σου';
  var lines = [
    'Γεια σου ' + r.firstName + ',',
    'Ευχαριστούμε για το ενδιαφέρον! Λάβαμε το αίτημά σου για τις παρακάτω ημερομηνίες.',
    'Ο υπεύθυνος του καταλύματος θα σε καλέσει στο τηλέφωνο που άφησες (' + r.phone + ') ή θα σου στείλει email, για να επιβεβαιώσει τη διαθεσιμότητα και να σε ενημερώσει για τις τιμές ανά ημέρα.',
    'Σημείωση: το αίτημα δεν αποτελεί κράτηση. Η κράτηση ολοκληρώνεται μόνο αφού συμφωνήσετε με τον υπεύθυνο.'
  ];
  function para(t) { return '<p style="margin:0 0 10px;line-height:1.6">' + escapeHtml(t) + '</p>'; }
  var html = shellHtml_(
    '<h2 style="margin:0 0 12px;font-size:20px">' + escapeHtml(title) + '</h2>' +
    para(lines[0]) + para(lines[1]) + tableHtml_(rows) + para(lines[2]) + para(lines[3]) +
    '<p style="margin:14px 0 0;line-height:1.6">' + contactLinesHtml_() + '</p>',
    'Αυτό το μήνυμα στάλθηκε αυτόματα από το ' + escapeHtml(SENDER_NAME) + '. Μπορείς να απαντήσεις απευθείας σε αυτό το email.');
  var text = lines[0] + '\n\n' + lines[1] + '\n\n' + tableText_(rows) + '\n\n' + lines[2] + '\n\n' + lines[3] + '\n\n' + contactLinesText_() +
    '\n\n— Αυτό το μήνυμα στάλθηκε αυτόματα από το ' + SENDER_NAME + '. Μπορείς να απαντήσεις απευθείας σε αυτό το email.';
  MailApp.sendEmail({ to: r.email, subject: title + ' – ' + SENDER_NAME, body: text, htmlBody: html, name: SENDER_NAME, replyTo: OWNER_EMAIL });
}

// ════════════════════════════════════════════════════════════════
//  ΕΛΕΓΧΟΣ ΕΓΚΑΤΑΣΤΑΣΗΣ
// ════════════════════════════════════════════════════════════════

/**
 * Τρέξε τη ΜΙΑ φορά από τον editor (διάλεξε «sendTestEmail» και πάτα Εκτέλεση).
 * Ζητά τις άδειες αποστολής email και στέλνει ένα δοκιμαστικό μήνυμα στο OWNER_EMAIL.
 */
function sendTestEmail() {
  MailApp.sendEmail({
    to: OWNER_EMAIL, name: SENDER_NAME,
    subject: 'Δοκιμή: το email του ' + SENDER_NAME + ' δουλεύει',
    body: 'Αν βλέπεις αυτό το μήνυμα, η αποστολή email λειτουργεί σωστά. Μπορείς να συνεχίσεις με το Deploy ως Web app.'
  });
  Logger.log('Στάλθηκε δοκιμαστικό email στο ' + OWNER_EMAIL);
}
