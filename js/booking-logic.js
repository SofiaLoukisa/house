/*
 * Solution Apartments – λογική ημερομηνιών και διαθεσιμότητας.
 *
 * Καθαρές συναρτήσεις: δεν αγγίζουν το DOM, ούτε το δίκτυο, ούτε την τοπική ώρα
 * του browser. Όλες οι ημερομηνίες είναι ISO strings "YYYY-MM-DD" και η
 * αριθμητική γίνεται με Date.UTC.
 *
 * ΣΗΜΑΝΤΙΚΟ: οι συναρτήσεις ανάμεσα στα σημάδια «ΚΟΙΝΟΣ ΚΩΔΙΚΑΣ» υπάρχουν ΑΥΤΟΥΣΙΕΣ και
 * στο apps-script/Code.gs. Αν αλλάξεις κάτι εδώ, άλλαξέ το και εκεί (το
 * tests/sync.test.js ελέγχει ότι μένουν ίδιες).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BookingLogic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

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

  var MONTHS_EL = ['Ιανουάριος', 'Φεβρουάριος', 'Μάρτιος', 'Απρίλιος', 'Μάιος', 'Ιούνιος',
    'Ιούλιος', 'Αύγουστος', 'Σεπτέμβριος', 'Οκτώβριος', 'Νοέμβριος', 'Δεκέμβριος'];
  var MONTHS_EL_GEN = ['Ιανουαρίου', 'Φεβρουαρίου', 'Μαρτίου', 'Απριλίου', 'Μαΐου', 'Ιουνίου',
    'Ιουλίου', 'Αυγούστου', 'Σεπτεμβρίου', 'Οκτωβρίου', 'Νοεμβρίου', 'Δεκεμβρίου'];
  var WEEKDAYS_EL = ['Δευ', 'Τρί', 'Τετ', 'Πέμ', 'Παρ', 'Σάβ', 'Κυρ'];

  /** "2026-12-05" -> "05/12/2026" */
  function formatDMY(iso) {
    var p = parseISO(iso);
    return pad2(p.d) + '/' + pad2(p.m) + '/' + p.y;
  }

  /** "2026-12-05" -> "5 Δεκεμβρίου 2026" */
  function formatLong(iso) {
    var p = parseISO(iso);
    return p.d + ' ' + MONTHS_EL_GEN[p.m - 1] + ' ' + p.y;
  }

  /** Η σημερινή ημερομηνία στην Αθήνα (όχι στη ζώνη του επισκέπτη). */
  function todayAthens(now) {
    var parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Athens', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(now || new Date());
    var v = {};
    parts.forEach(function (p) { v[p.type] = p.value; });
    return v.year + '-' + v.month + '-' + v.day;
  }

  /** Ημέρα της εβδομάδας με Δευτέρα = 0 … Κυριακή = 6. */
  function weekdayMonFirst(iso) {
    return (new Date(isoToUTC(iso)).getUTCDay() + 6) % 7;
  }

  /**
   * Παράθυρο επιτρεπτών ημερομηνιών έναρξης: [earliest, latest].
   * rules: {earliestStartDaysFromToday, latestStartMonthsAhead, minDays, maxDays}
   */
  function startWindow(todayISO, rules) {
    return {
      earliest: addDays(todayISO, rules.earliestStartDaysFromToday),
      latest: addMonths(todayISO, rules.latestStartMonthsAhead)
    };
  }

  /**
   * Είναι το day έγκυρη έναρξη; Πρέπει να είναι μέσα στο παράθυρο ΚΑΙ να είναι ελεύθερο
   * για τουλάχιστον rules.minDays ημέρες.
   */
  function isValidStart(bookings, apartmentId, day, todayISO, rules) {
    if (!parseISO(day)) return false;
    var w = startWindow(todayISO, rules);
    if (day < w.earliest || day > w.latest) return false;
    return isRangeFree(bookings, apartmentId, day, addDays(day, rules.minDays));
  }

  /**
   * Κατάσταση ημέρας για το ημερολόγιο:
   *  'past'    παρελθόν (ή πριν την πρώτη επιτρεπτή έναρξη) – ανενεργή
   *  'booked'  κατειλημμένη – ανενεργή
   *  'short'   ελεύθερη, αλλά δεν χωράει την ελάχιστη διάρκεια – διαγραμμισμένη
   *  'closed'  μετά το όριο κρατήσεων μπροστά – ανενεργή
   *  'free'    έγκυρη έναρξη – κλικ
   */
  function dayStatus(bookings, apartmentId, day, todayISO, rules) {
    var w = startWindow(todayISO, rules);
    if (isDayBooked(bookings, apartmentId, day)) return day < w.earliest ? 'past' : 'booked';
    if (day < w.earliest) return 'past';
    if (day > w.latest) return 'closed';
    return isValidStart(bookings, apartmentId, day, todayISO, rules) ? 'free' : 'short';
  }

  /**
   * Πρώτη έγκυρη ημερομηνία έναρξης (ή null αν δεν υπάρχει καμία στο παράθυρο).
   * Χρησιμοποιείται για το badge «Διαθέσιμο τώρα / από …».
   */
  function firstAvailableStart(bookings, apartmentId, todayISO, rules) {
    var w = startWindow(todayISO, rules);
    var day = w.earliest;
    while (day <= w.latest) {
      if (isValidStart(bookings, apartmentId, day, todayISO, rules)) return day;
      day = addDays(day, 1);
    }
    return null;
  }

  return {
    parseISO: parseISO, toISO: toISO, daysInMonth: daysInMonth, addDays: addDays, diffDays: diffDays,
    addMonths: addMonths, overlaps: overlaps, isRangeFree: isRangeFree, isDayBooked: isDayBooked,
    nextBookingStart: nextBookingStart, maxEndDate: maxEndDate, formatDMY: formatDMY, formatLong: formatLong,
    todayAthens: todayAthens, weekdayMonFirst: weekdayMonFirst, startWindow: startWindow,
    isValidStart: isValidStart, dayStatus: dayStatus, firstAvailableStart: firstAvailableStart,
    MONTHS_EL: MONTHS_EL, MONTHS_EL_GEN: MONTHS_EL_GEN, WEEKDAYS_EL: WEEKDAYS_EL
  };
});
