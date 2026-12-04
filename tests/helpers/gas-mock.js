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

function loadCodeGs() {
  const code = fs.readFileSync(path.join(__dirname, '../../apps-script/Code.gs'), 'utf8');
  const env = { outbox: [], logs: [], props: {}, cache: {}, lockHeld: false, failMailTo: null };
  const sandbox = {
    Logger: { log: m => env.logs.push(String(m)) },
    Utilities: {
      formatDate: fmtDate,
      DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (alg, text) => Array.from(crypto.createHash(alg).update(text).digest()).map(b => (b > 127 ? b - 256 : b))
    },
    MailApp: { sendEmail: m => {
      if (env.failMailTo && m.to === env.failMailTo) throw new Error('Service invoked too many times for one day: email');
      env.outbox.push(m);
    } },
    LockService: { getScriptLock: () => ({
      waitLock() { if (env.lockHeld) throw new Error('ΕΛΕΓΧΟΣ: εμφωλευμένο lock (deadlock στο Apps Script)'); env.lockHeld = true; },
      releaseLock() { env.lockHeld = false; } }) },
    PropertiesService: { getScriptProperties: () => ({
      getProperties: () => Object.assign({}, env.props),
      deleteProperty: k => { delete env.props[k]; },
      setProperty: (k, v) => { env.props[k] = v; } }) },
    CacheService: { getScriptCache: () => ({ get: k => env.cache[k] || null, put: (k, v) => { env.cache[k] = v; }, remove: k => { delete env.cache[k]; } }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ content: s, setMimeType() { return this; }, getContent() { return s; } }) },
    Date, Math, JSON, Object, String, Number, isNaN, Intl, RegExp, Array, Error, encodeURIComponent
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(code, ctx, { filename: 'Code.gs' });
  env.ctx = ctx;
  return env;
}

module.exports = { loadCodeGs };
