// Backend (Code.gs): αίτημα → email στον υπεύθυνο. Χωρίς Sheet, χωρίς μπλοκάρισμα ημερομηνιών.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadCodeGs } = require('./helpers/gas-mock.js');

const J = o => JSON.parse(o.getContent());
function req(env, over = {}) {
  const t = env.ctx.todayAthens();
  const start = over.start || env.ctx.addDays(t, 30);
  const o = Object.assign({}, over); delete o.days;
  return Object.assign({
    apartmentId: 'rentis', start, end: ('end' in over) ? over.end : env.ctx.addDays(start, over.days || 90),
    firstName: 'Μαρία', lastName: 'Παπαδοπούλου', email: 'maria@example.com', phone: '+30 691 234 5678',
    guests: 2, message: 'Γεια σας', consent: true, website: '', elapsedMs: 5000
  }, o);
}
const post = (env, body) => J(env.ctx.doPost({ postData: { contents: JSON.stringify(body) } }));

test('doGet: απλός έλεγχος λειτουργίας, χωρίς δεδομένα', () => {
  const env = loadCodeGs();
  const res = J(env.ctx.doGet());
  assert.deepEqual(res, { ok: true, service: 'Solution Apartments' });
});

test('επιτυχής υποβολή: ΕΝΑ email, μόνο στον υπεύθυνο. Ο επισκέπτης δεν λαμβάνει email', () => {
  const env = loadCodeGs();
  const r = req(env);
  const res = post(env, r);
  assert.equal(res.ok, true);
  assert.match(res.id, /^PA-\d{8}-[A-Z0-9]{4}$/);
  assert.equal(env.outbox.length, 1);
  const owner = env.outbox[0];
  assert.equal(owner.to, 'solutionapartmentsgreece@gmail.com');
  assert.equal(owner.replyTo, 'maria@example.com');                       // «Απάντηση» πάει στον επισκέπτη
  assert.equal(owner.name, 'Solution Apartments');
  assert.match(owner.subject, /^Νέο αίτημα: .* · \d\d\/\d\d\/\d{4} → \d\d\/\d\d\/\d{4} · Μαρία Παπαδοπούλου$/);
  for (const must of ['Μαρία Παπαδοπούλου', 'maria@example.com', '+30 691 234 5678', 'Γεια σας', res.id, '90 ημέρες', 'Ισόγειο διαμέρισμα']) {
    assert.ok(owner.htmlBody.includes(must) && owner.body.includes(must), 'λείπει από το email: ' + must);
  }
  assert.match(owner.htmlBody, /Να τον καλέσεις:<\/b> \+30 691 234 5678/); assert.match(owner.body, /ΝΑ ΤΟΝ ΚΑΛΕΣΕΙΣ: \+30 691 234 5678/);
  assert.ok(!env.outbox.some(m => m.to === 'maria@example.com'), 'στάλθηκε email στον επισκέπτη');
  assert.ok(!/€|Τιμή|κρατήθηκαν|κρατημένες/.test(owner.body + owner.htmlBody), 'τιμή/υπόσχεση κράτησης στο email');
  assert.equal(env.lockHeld, false);
});

test('δεν μπλοκάρονται ποτέ ημερομηνίες: οι ίδιες ημερομηνίες γίνονται δεκτές από διαφορετικούς ανθρώπους', () => {
  const env = loadCodeGs();
  assert.equal(post(env, req(env)).ok, true);
  assert.equal(post(env, req(env, { email: 'other@example.com', phone: '+30 698 111 2222', firstName: 'Νίκος' })).ok, true);
  assert.equal(env.outbox.length, 2);
});

test('validation στον server', () => {
  const env = loadCodeGs(); const t = env.ctx.todayAthens(); const r0 = req(env);
  const bad = (over, code = 'INVALID') => { const r = post(env, req(env, over)); assert.equal(r.ok, false, JSON.stringify(over)); assert.equal(r.code, code, JSON.stringify(over)); };
  bad({ website: 'http://spam' }, 'SPAM'); bad({ elapsedMs: 500 }, 'SPAM'); bad({ elapsedMs: undefined }, 'SPAM');
  bad({ consent: false }); bad({ consent: 'true' }); bad({ end: undefined }); bad({ end: '2027-02-30' }); bad({ end: 'xx' });
  bad({ end: r0.start }); bad({ end: env.ctx.addDays(r0.start, -3) }); bad({ end: env.ctx.addDays(r0.start, 732) });
  bad({ start: t, end: env.ctx.addDays(t, 5) }); bad({ start: env.ctx.addDays(t, -5), end: env.ctx.addDays(t, 20) });
  bad({ start: '2027-02-30', end: '2027-03-30' }); bad({ start: env.ctx.addMonths(t, 25), end: env.ctx.addMonths(t, 26) });
  bad({ apartmentId: 'nope' }); bad({ apartmentId: '' });
  bad({ firstName: '' }); bad({ lastName: '   ' }); bad({ email: 'not-an-email' }); bad({ phone: '12' }); bad({ phone: 'abc' });
  bad({ guests: 0 }); bad({ guests: 99 }); bad({ message: 'x'.repeat(1001) });
  assert.equal(env.outbox.length, 0, 'κανένα email για άκυρο αίτημα');
  assert.equal(post(env, req(env, { guests: null, message: '' })).ok, true);
  assert.equal(post(env, req(env, { days: 731, email: 'two@example.com', phone: '+30 696 000 0000' })).ok, true);    // 2 χρόνια
  assert.equal(post(env, req(env, { days: 1, email: 'one@example.com', phone: '+30 697 000 0000' })).ok, true);      // 1 ημέρα
  assert.equal(post(env, { not: 'a request' }).ok, false);
  assert.equal(J(env.ctx.doPost({ postData: { contents: 'not json' } })).code, 'ERROR');
});

test('όριο αιτημάτων ανά email και ανά τηλέφωνο', () => {
  const env = loadCodeGs();
  assert.equal(post(env, req(env)).ok, true); assert.equal(post(env, req(env)).ok, true); assert.equal(post(env, req(env)).ok, true);
  const r = post(env, req(env)); assert.equal(r.code, 'RATE_LIMIT');
  assert.equal(post(env, req(env, { email: 'other@example.com' })).code, 'RATE_LIMIT');                              // ίδιο τηλέφωνο
  assert.equal(post(env, req(env, { phone: '+30 698 111 2222' })).code, 'RATE_LIMIT');                                // ίδιο email
  assert.equal(post(env, req(env, { email: 'other@example.com', phone: '+30 698 111 2222' })).ok, true);
  assert.equal(env.lockHeld, false);
});

test('συνολικό ημερήσιο όριο προστατεύει το όριο emails της Google', () => {
  const env = loadCodeGs();
  let ok = 0;
  for (let i = 0; i < 80; i++) if (post(env, req(env, { email: `u${i}@example.com`, phone: `+30 69${String(i).padStart(8, '0')}` })).ok) ok++;
  assert.equal(ok, 60);
  assert.equal(env.outbox.length, 60);                                      // ένα email ανά αίτημα
});

test('μηνιαίο όριο: μετά το όριο τα αιτήματα απορρίπτονται με RATE_LIMIT και δεν στέλνεται email', () => {
  const env = loadCodeGs();
  const month = env.ctx.todayAthens().slice(0, 7);
  env.props['m:' + month] = '299';
  assert.equal(post(env, req(env)).ok, true);                                 // το 300ό περνά
  assert.equal(env.outbox.length, 1);
  const r = post(env, req(env, { email: 'x@example.com', phone: '+30 698 111 2222' }));
  assert.equal(r.ok, false); assert.equal(r.code, 'RATE_LIMIT');
  assert.equal(env.outbox.length, 1);
  assert.equal(env.props['m:' + month], '300');
});

test('ο μηνιαίος μετρητής ξεκινά από την αρχή τον επόμενο μήνα', () => {
  const env = loadCodeGs();
  env.props['m:2020-01'] = '300';
  assert.equal(post(env, req(env)).ok, true);
  assert.ok(!('m:2020-01' in env.props));
});

test('ο μετρητής ξεκινά από την αρχή την επόμενη ημέρα και οι παλιοί μετρητές σβήνονται', () => {
  const env = loadCodeGs();
  env.props['c:20200101:all'] = '45'; env.props['c:20200101:e:abc'] = '3';
  assert.equal(post(env, req(env)).ok, true);
  assert.ok(!Object.keys(env.props).some(k => k.startsWith('c:20200101')), 'παλιός μετρητής δεν σβήστηκε');
});

test('idempotency: ίδιο requestId δεν ξαναστέλνει email (ασφαλής αυτόματη επανάληψη)', () => {
  const env = loadCodeGs();
  const body = req(env, { requestId: 'abcdef123456' });
  const a = post(env, body); const b = post(env, body);
  assert.equal(a.ok, true); assert.equal(b.ok, true); assert.equal(a.id, b.id);
  assert.equal(env.outbox.length, 1);                                       // όχι 2
  assert.equal(post(env, req(env, { requestId: 'zzzzzzzz9999' })).ok, true);   // άλλο requestId = νέο αίτημα
  assert.equal(env.outbox.length, 2);
});

test('αποτυχία email προς τον υπεύθυνο → σφάλμα (το αίτημα δεν χάνεται σιωπηλά) και δυνατότητα επανάληψης', () => {
  const env = loadCodeGs();
  env.failMailTo = 'solutionapartmentsgreece@gmail.com';
  const body = req(env, { requestId: 'retryid12345' });
  const r = post(env, body);
  assert.equal(r.ok, false); assert.equal(r.code, 'ERROR');
  assert.equal(env.outbox.length, 0);
  assert.ok(env.logs.some(l => /Αποτυχία email προς τον owner/.test(l)));
  env.failMailTo = null;
  const again = post(env, body);                                             // ίδιο requestId: επιτρέπεται νέα προσπάθεια
  assert.equal(again.ok, true); assert.equal(env.outbox.length, 1);
});

test('ασφάλεια: HTML escape και header injection στα emails', () => {
  const env = loadCodeGs();
  const res = post(env, req(env, { firstName: 'Μαρία\r\nBcc: evil@example.com', lastName: '<b>x</b>', message: '<script>alert(1)</script>\n=HYPERLINK("x")' }));
  assert.equal(res.ok, true);
  const owner = env.outbox[0];
  assert.ok(!/[\r\n]/.test(owner.subject), 'νέα γραμμή στο θέμα');
  assert.ok(!owner.htmlBody.includes('<script>') && owner.htmlBody.includes('&lt;script&gt;'));
  assert.ok(!owner.htmlBody.includes('<b>x</b>') && owner.htmlBody.includes('&lt;b&gt;x&lt;/b&gt;'));
});

test('δεν υπάρχει πλέον κώδικας για Sheet, τιμές ή μπλοκάρισμα', () => {
  const code = require('node:fs').readFileSync(require('node:path').join(__dirname, '../apps-script/Code.gs'), 'utf8');
  for (const gone of ['SpreadsheetApp', 'getSheet', 'pricePerMonth', 'TOKEN_SECRET', 'setup(', 'expirePending', 'availability', 'sendVisitorEmail_', 'SEND_CONFIRMATION_TO_VISITOR', 'OWNER_PHONE']) {
    assert.ok(!code.includes(gone), 'παλιός κώδικας: ' + gone);
  }
});
