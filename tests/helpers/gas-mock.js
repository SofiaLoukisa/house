// Mock του περιβάλλοντος Google Apps Script, ώστε το apps-script/Code.gs να τρέχει σε Node (vm).
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function fmtDate(date, tz, pattern) {
  const parts = {};
  new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(date).forEach(p => { parts[p.type] = p.value; });
  return pattern.replace('yyyy', parts.year).replace('MM', parts.month).replace('dd', parts.day).replace('HH', parts.hour).replace('mm', parts.minute);
}

function makeSheet(name, header, rows) {
  const data = [header.slice()].concat(rows.map(r => r.slice()));
  const notes = {};
  const sheet = {
    name, data, notes,
    getName() { return name; },
    getMaxRows() { return 1000; },
    getLastRow() { let n = data.length; while (n > 0 && data[n - 1].every(v => v === '' || v == null)) n--; return n; },
    getRange(r, c, nr = 1, nc = 1) {
      const rng = {
        getValues() { const out = []; for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) { const v = (data[r - 1 + i] || [])[c - 1 + j]; row.push(v === undefined ? '' : v); } out.push(row); } return out; },
        setValues(vals) { vals.forEach((row, i) => row.forEach((v, j) => { data[r - 1 + i] = data[r - 1 + i] || []; data[r - 1 + i][c - 1 + j] = v; })); return rng; },
        setValue(v) { data[r - 1] = data[r - 1] || []; data[r - 1][c - 1] = v; return rng; },
        setNote(t) { notes[r + ',' + c] = t; return rng; },
        clearNote() { delete notes[r + ',' + c]; return rng; },
        getSheet() { return sheet; }, getRow() { return r; }, getLastRow() { return r + nr - 1; },
        getColumn() { return c; }, getLastColumn() { return c + nc - 1; }
      };
      return rng;
    }
  };
  return sheet;
}

function loadCodeGs(opts = {}) {
  const code = fs.readFileSync(path.join(__dirname, '../../apps-script/Code.gs'), 'utf8');
  const env = { outbox: [], logs: [], toasts: [], props: {}, lockHeld: false, failMail: false };
  const bookingsHeader = ['ID', 'Ημ/νία αιτήματος', 'Διαμέρισμα (id)', 'Διαμέρισμα (όνομα)', 'Όνομα', 'Επώνυμο', 'Email', 'Τηλέφωνο', 'Άτομα', 'Έναρξη', 'Λήξη', 'Μήνες', 'Τιμή/μήνα', 'Εκτιμώμενο σύνολο', 'Μήνυμα', 'Κατάσταση', 'Σημείωση προς επισκέπτη', 'Τελευταία ειδοποίηση'];
  env.bookings = makeSheet('Κρατήσεις', bookingsHeader, opts.bookings || []);
  env.apts = makeSheet('Διαμερίσματα', ['id', 'Όνομα', 'Τιμή ανά μήνα (€)', 'Ενεργό (ΝΑΙ/ΟΧΙ)'],
    opts.apartments || [['rentis', 'Ισόγειο διαμέρισμα 2 υπνοδωματίων – Άγιος Ιωάννης Ρέντης', 450, 'ΝΑΙ'], ['karea', 'Γκαρσονιέρα στον Καρέα', '', 'ΝΑΙ'], ['acharnon', 'Διαμέρισμα 1ου ορόφου – Αχαρνών (Μεγάλου Βασιλείου)', 380, 'ΟΧΙ']]);
  const sheets = { 'Κρατήσεις': env.bookings, 'Διαμερίσματα': env.apts };
  env.props.TOKEN_SECRET = 'test-secret-123';

  const sandbox = {
    Logger: { log: m => env.logs.push(String(m)) },
    Utilities: {
      formatDate: fmtDate,
      getUuid: () => crypto.randomUUID(),
      computeHmacSha256Signature: (v, k) => Array.from(crypto.createHmac('sha256', k).update(v).digest()).map(b => (b > 127 ? b - 256 : b))
    },
    MailApp: { sendEmail: m => { if (env.failMail) throw new Error('Service invoked too many times for one day: email'); env.outbox.push(m); } },
    LockService: { getScriptLock: () => ({
      waitLock() { if (env.lockHeld) throw new Error('ΕΛΕΓΧΟΣ: εμφωλευμένο lock (deadlock στο Apps Script)'); env.lockHeld = true; },
      releaseLock() { env.lockHeld = false; } }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => env.props[k] || null, setProperty: (k, v) => { env.props[k] = v; } }) },
    ScriptApp: { getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/TEST/exec' }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ content: s, setMimeType() { return this; }, getContent() { return s; } }) },
    HtmlService: { createHtmlOutput: h => ({ html: h, setTitle() { return this; }, getContent() { return h; } }) },
    SpreadsheetApp: {
      getActive: () => ({ getSheetByName: n => sheets[n] || null, getUrl: () => 'https://docs.google.com/spreadsheets/d/SHEET', toast: (m) => env.toasts.push(m) }),
      flush() {}
    },
    Date, Math, JSON, Object, String, Number, isNaN, parseFloat, Intl, RegExp, Array, Error, encodeURIComponent
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(code, ctx, { filename: 'Code.gs' });
  env.ctx = ctx; env.sandbox = sandbox;
  return env;
}

module.exports = { loadCodeGs, makeSheet };
