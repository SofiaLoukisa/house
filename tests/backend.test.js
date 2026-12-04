// Ροή του backend (Code.gs) σε sandbox με mock των υπηρεσιών Google.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadCodeGs } = require('./helpers/gas-mock.js');

const J = o => JSON.parse(o.getContent());
function req(env, over = {}) {
  const t = env.ctx.todayAthens();
  const start = over.start || env.ctx.addDays(t, 30);
  const o = Object.assign({}, over); delete o.days;
  return Object.assign({
    apartmentId: 'rentis', start, end: ('end' in over) ? over.end : env.ctx.addDays(start, over.days || 90), firstName: 'Μαρία', lastName: 'Παπαδοπούλου', email: 'maria@example.com',
    phone: '+30 691 234 5678', guests: 2, message: 'Γεια σας', consent: true, website: '', elapsedMs: 5000
  }, o);
}
const post = (env, body) => J(env.ctx.doPost({ postData: { contents: JSON.stringify(body) }, parameter: {} }));
const tokenFor = (env, id, action) => env.ctx.makeToken_(id, action);
const decide = (env, action, id, token) => env.ctx.doPost({ parameter: { decide: '1', action, id, token } }).getContent();

test('επιτυχής υποβολή: γραμμή στο Sheet χωρίς τιμές, 2 emails με υπενθύμιση τηλεφωνικής συνεννόησης', () => {
  const env = loadCodeGs();
  const r = req(env, { pricePerMonth: 1, total: 1 });   // τυχόν τιμή από τον client αγνοείται
  const res = post(env, r);
  assert.equal(res.ok, true);
  assert.match(res.id, /^PA-\d{8}-[A-Z0-9]{4}$/);
  const row = env.bookings.data[1];
  assert.equal(row[9], r.start); assert.equal(row[10], r.end); assert.equal(row[11], 90);
  assert.equal(row.length, 16);                                    // καμία στήλη τιμής
  assert.equal(row[13], 'Σε αναμονή');
  assert.equal(env.outbox.length, 2);
  const [owner, visitor] = env.outbox;
  assert.equal(owner.to, 'solutionapartmentsgreece@gmail.com');
  assert.equal(owner.replyTo, 'maria@example.com');
  assert.match(owner.subject, /^Νέο αίτημα: .* · \d\d\/\d\d\/\d{4} → \d\d\/\d\d\/\d{4} · Μαρία Παπαδοπούλου$/);
  assert.match(owner.htmlBody, /action=confirm&amp;id=PA-/); assert.match(owner.htmlBody, /action=reject&amp;id=PA-/);
  assert.match(owner.body, /action=confirm&id=PA-/);                     // στο plain text οι σύνδεσμοι είναι καθαροί
  assert.match(owner.htmlBody, /✔ Επιβεβαίωση/); assert.ok(owner.body.length > 50);
  assert.match(owner.htmlBody, /Να τον καλέσεις:<\/b> \+30 691 234 5678/); assert.match(owner.body, /ΝΑ ΤΟΝ ΚΑΛΕΣΕΙΣ: \+30 691 234 5678/);
  assert.match(env.outbox[1].body, /θα σε καλέσει σύντομα στο τηλέφωνο που άφησες \(\+30 691 234 5678\).*τιμές ανά ημέρα/);
  for (const m of env.outbox) assert.ok(!/€|Τιμή/.test(m.body + m.htmlBody), 'τιμή σε email');
  assert.equal(visitor.to, 'maria@example.com'); assert.equal(visitor.replyTo, 'solutionapartmentsgreece@gmail.com');
  assert.match(visitor.subject, /^Λάβαμε το αίτημά σου/);
  assert.equal(env.lockHeld, false);
});

test('σύγκρουση: επικαλυπτόμενο διάστημα απορρίπτεται, ημιανοιχτό όριο επιτρέπεται', () => {
  const env = loadCodeGs();
  const a = req(env); assert.equal(post(env, a).ok, true);
  const endA = a.end;
  const overlap = post(env, req(env, { start: env.ctx.addDays(endA, -1), days: 30, email: 'x@example.com', phone: '+30 699 000 0001' }));
  assert.equal(overlap.code, 'CONFLICT');
  const back = post(env, req(env, { start: endA, days: 30, email: 'y@example.com', phone: '+30 699 000 0002' }));   // η ημέρα παράδοσης
  assert.equal(back.ok, true);
  assert.equal(env.bookings.data.length, 3);               // καμία εγγραφή για την άκυρη
});

test('rate limit: ανά email και ανά τηλέφωνο', () => {
  const env = loadCodeGs();
  const t = env.ctx.todayAthens();
  assert.equal(post(env, req(env, { start: env.ctx.addDays(t, 10), days: 30 })).ok, true);
  assert.equal(post(env, req(env, { start: env.ctx.addDays(t, 60), days: 30 })).ok, true);
  assert.equal(post(env, req(env, { start: env.ctx.addDays(t, 120), days: 30 })).code, 'RATE_LIMIT');
  assert.equal(post(env, req(env, { start: env.ctx.addDays(t, 120), days: 30, email: 'other@example.com' })).code, 'RATE_LIMIT'); // ίδιο τηλέφωνο
  assert.equal(post(env, req(env, { start: env.ctx.addDays(t, 120), days: 30, email: 'other@example.com', phone: '+30 698 111 2222' })).ok, true);
});

test('validation στον server', () => {
  const env = loadCodeGs(); const t = env.ctx.todayAthens(); const r0 = req(env);
  const bad = (over, code = 'INVALID') => { const r = post(env, req(env, over)); assert.equal(r.ok, false, JSON.stringify(over)); assert.equal(r.code, code, JSON.stringify(over)); };
  bad({ website: 'http://spam' }, 'SPAM'); bad({ elapsedMs: 500 }, 'SPAM'); bad({ elapsedMs: undefined }, 'SPAM');
  bad({ consent: false }); bad({ end: undefined }); bad({ end: '2027-02-30' }); bad({ end: 'xx' }); bad({ end: r0.start }); bad({ end: env.ctx.addDays(r0.start, -3) });
  bad({ end: env.ctx.addDays(r0.start, 732) }); bad({ days: undefined, end: 90 });
  bad({ start: t, end: env.ctx.addDays(t, 5) }); bad({ start: env.ctx.addDays(t, -5), end: env.ctx.addDays(t, 20) });
  bad({ start: '2027-02-30', end: '2027-03-30' }); bad({ start: env.ctx.addMonths(t, 25), end: env.ctx.addMonths(t, 26) });
  bad({ apartmentId: 'nope' }); bad({ apartmentId: 'acharnon' });          // ανύπαρκτο / ανενεργό
  bad({ firstName: '' }); bad({ lastName: '   ' }); bad({ email: 'not-an-email' }); bad({ phone: '12' }); bad({ phone: 'abc' });
  bad({ guests: 0 }); bad({ guests: 99 }); bad({ message: 'x'.repeat(1001) });
  assert.equal(env.bookings.data.length, 1);                                  // μόνο η κεφαλίδα
  assert.equal(post(env, req(env, { guests: null, message: '' })).ok, true);
  assert.equal(post(env, req(env, { start: env.ctx.addDays(t, 300), days: 731, email: 'two@example.com', phone: '+30 696 000 0000' })).ok, true);   // 2 χρόνια είναι επιτρεπτά
  assert.equal(post(env, req(env, { start: env.ctx.addDays(t, 200), days: 1, email: 'one@example.com', phone: '+30 697 000 0000' })).ok, true);   // 1 ημέρα είναι επιτρεπτή
});

test('formula injection και HTML στα emails', () => {
  const env = loadCodeGs();
  const res = post(env, req(env, { firstName: '=HYPERLINK("http://x")', lastName: '@evil', message: '=1+1 <script>alert(1)</script>' }));
  assert.equal(res.ok, true);
  const row = env.bookings.data[1];
  assert.equal(row[4], "'=HYPERLINK(\"http://x\")"); assert.equal(row[5], "'@evil"); assert.equal(row[12], "'=1+1 <script>alert(1)</script>");
  assert.equal(row[7], '+30 691 234 5678');                                    // τηλέφωνο +… χωρίς '
  const html = env.outbox[0].htmlBody;
  assert.ok(!html.includes('<script>')); assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(!/Subject|\r|\n/.test(env.outbox[0].subject));
});

test('δημόσιο availability: χωρίς προσωπικά δεδομένα, μόνο μπλοκαρισμένες κρατήσεις', () => {
  const env = loadCodeGs({ bookings: [
    ['M-1', '', 'karea', 'Καρέας', 'Νίκος', 'Χ', 'nikos@example.com', '6900000000', '', '2027-05-01', '2027-06-01', 31, 'κρυφό', 'Επιβεβαιωμένο', '', ''],
    ['M-2', '', 'karea', 'Καρέας', 'Άλλος', 'Ψ', 'a@example.com', '6900000001', '', '2027-07-01', '2027-08-01', 31, '', 'Απορρίφθηκε', '', ''],
    ['M-3', '', 'rentis', 'Ρέντης', '', '', '', '', '', new Date('2027-09-10T00:00:00+03:00'), '10/10/2027', '', '', 'Σε αναμονή', '', '']
  ] });
  post(env, req(env));
  const res = J(env.ctx.doGet({ parameter: { action: 'availability' } }));
  const text = JSON.stringify(res);
  assert.equal(res.ok, true);
  for (const secret of ['nikos', 'example.com', 'κρυφό', 'Μαρία', '6900', '+30']) assert.ok(!text.includes(secret), 'διαρροή: ' + secret);
  assert.deepEqual(res.apartments, [{ id: 'rentis', active: true }, { id: 'karea', active: true }, { id: 'acharnon', active: false }]);   // καμία τιμή
  assert.ok(!/price|τιμ/i.test(text));
  assert.equal(res.bookings.length, 3);   // M-1, M-3 (Date + dd/mm/yyyy), και το νέο αίτημα. Όχι το Απορρίφθηκε.
  assert.deepEqual(res.bookings.find(b => b.apartmentId === 'rentis' && b.start === '2027-09-10'), { apartmentId: 'rentis', start: '2027-09-10', end: '2027-10-10' });
  assert.deepEqual(Object.keys(res.bookings[0]).sort(), ['apartmentId', 'end', 'start']);
});

test('χειροκίνητη επιβεβαιωμένη γραμμή (χωρίς email) μπλοκάρει και δεν στέλνει email', () => {
  const t = loadCodeGs().ctx.todayAthens();
  const ctx0 = loadCodeGs().ctx; const start = ctx0.addDays(t, 40);
  const env = loadCodeGs({ bookings: [['', '', 'rentis', 'Ρέντης', 'Υπάρχων', '', '', '', '', start, ctx0.addDays(start, 180), 180, '', 'Επιβεβαιωμένο', '', '']] });
  const r = post(env, req(env, { start: ctx0.addDays(start, 10), days: 30 }));
  assert.equal(r.code, 'CONFLICT');
  env.ctx.onSheetEdit({ range: env.bookings.getRange(2, 14) });              // αλλαγή κατάστασης σε γραμμή χωρίς email
  assert.equal(env.outbox.length, 0);
});

test('onSheetEdit: στέλνει email ανά κατάσταση, μία φορά, μόνο για τη στήλη «Κατάσταση»', () => {
  const env = loadCodeGs();
  const id = post(env, req(env)).id; env.outbox.length = 0;
  const sh = env.bookings;
  // Επεξεργασία άλλης στήλης: τίποτα
  env.ctx.onSheetEdit({ range: sh.getRange(2, 13) }); assert.equal(env.outbox.length, 0);
  // Σημείωση προς επισκέπτη και μετά Επιβεβαίωση
  sh.getRange(2, 15).setValue('Θα σε καλέσω αύριο.');
  sh.getRange(2, 14).setValue('Επιβεβαιωμένο'); env.ctx.onSheetEdit({ range: sh.getRange(2, 14) });
  assert.equal(env.outbox.length, 1);
  assert.match(env.outbox[0].subject, /^Το αίτημά σου επιβεβαιώθηκε/); assert.match(env.outbox[0].htmlBody, /Θα σε καλέσω αύριο\./);
  assert.match(sh.data[1][15], /^Επιβεβαιωμένο · \d\d\/\d\d\/\d{4} \d\d:\d\d$/);
  env.ctx.onSheetEdit({ range: sh.getRange(2, 14) }); assert.equal(env.outbox.length, 1);       // διπλό: τίποτα
  sh.getRange(2, 14).setValue('Ακυρώθηκε'); env.ctx.onSheetEdit({ range: sh.getRange(2, 14) });
  assert.equal(env.outbox.length, 2); assert.match(env.outbox[1].subject, /^Ακύρωση αιτήματος/);
  assert.equal(env.lockHeld, false);
  // Ελευθερώθηκαν οι ημερομηνίες;
  const av = J(env.ctx.doGet({ parameter: { action: 'availability' } })); assert.equal(av.bookings.length, 0);
});

test('σύνδεσμοι email: token, δύο βήματα, καμία διπλή αποστολή', () => {
  const env = loadCodeGs();
  const id = post(env, req(env)).id; env.outbox.length = 0;
  const get = (action, tok) => env.ctx.doGet({ parameter: { action, id, token: tok } }).getContent();
  // λάθος token / token άλλης ενέργειας
  assert.match(get('confirm', 'x'.repeat(64)), /Μη έγκυρος σύνδεσμος/);
  assert.match(get('confirm', tokenFor(env, id, 'reject')), /Μη έγκυρος σύνδεσμος/);
  assert.match(decide(env, 'confirm', id, 'bad'), /Μη έγκυρος σύνδεσμος/);
  // Βήμα 1 (GET): δείχνει φόρμα και ΔΕΝ αλλάζει τίποτα
  const page = get('confirm', tokenFor(env, id, 'confirm'));
  assert.match(page, /Ναι, επιβεβαίωση/); assert.equal(env.bookings.data[1][13], 'Σε αναμονή'); assert.equal(env.outbox.length, 0);
  // Βήμα 2 (POST)
  assert.match(decide(env, 'confirm', id, tokenFor(env, id, 'confirm')), /επιβεβαιώθηκε και ο ενοικιαστής ενημερώθηκε/);
  assert.equal(env.bookings.data[1][13], 'Επιβεβαιωμένο'); assert.equal(env.outbox.length, 1);
  assert.match(env.outbox[0].subject, /επιβεβαιώθηκε/);
  // Ξανά (και απόρριψη μετά την επιβεβαίωση): τίποτα να γίνει, κανένα email
  assert.match(decide(env, 'confirm', id, tokenFor(env, id, 'confirm')), /Δεν υπάρχει κάτι να γίνει/);
  assert.match(decide(env, 'reject', id, tokenFor(env, id, 'reject')), /Δεν υπάρχει κάτι να γίνει/);
  assert.match(get('reject', tokenFor(env, id, 'reject')), /Δεν υπάρχει κάτι να γίνει/);
  assert.equal(env.outbox.length, 1); assert.equal(env.lockHeld, false);
});

test('απόρριψη μέσω συνδέσμου: email ευγενικής άρνησης και αποδέσμευση ημερομηνιών', () => {
  const env = loadCodeGs();
  const id = post(env, req(env)).id; env.outbox.length = 0;
  decide(env, 'reject', id, tokenFor(env, id, 'reject'));
  assert.equal(env.bookings.data[1][13], 'Απορρίφθηκε'); assert.equal(env.outbox.length, 1);
  assert.match(env.outbox[0].subject, /^Σχετικά με το αίτημά σου/); assert.match(env.outbox[0].body, /αποδεσμευτεί/);
  assert.equal(J(env.ctx.doGet({ parameter: { action: 'availability' } })).bookings.length, 0);
});

test('λήξη αναμονής: λήγει μόνο ό,τι ξεπέρασε το όριο, στέλνει email, δεν αγγίζει χειροκίνητες γραμμές', () => {
  const env = loadCodeGs();
  const id1 = post(env, req(env)).id;
  const t = env.ctx.todayAthens();
  post(env, req(env, { start: env.ctx.addDays(t, 200), days: 30, email: 'b@example.com', phone: '+30 698 000 0000' }));
  env.bookings.data[1][1] = new Date(Date.now() - 4 * 86400000);                      // 4 ημέρες πριν > 3
  env.bookings.data.push(['', '', 'karea', 'Καρέας', 'Χειροκίνητο', '', '', '', '', '2027-04-01', '2027-05-01', 30, '', 'Σε αναμονή', '', '']);
  env.outbox.length = 0;
  assert.equal(env.ctx.expirePending(), 1);
  assert.equal(env.bookings.data[1][13], 'Έληξε'); assert.equal(env.bookings.data[2][13], 'Σε αναμονή'); assert.equal(env.bookings.data[3][13], 'Σε αναμονή');
  assert.equal(env.outbox.length, 1); assert.match(env.outbox[0].subject, /^Το αίτημά σου έληξε/); assert.match(env.outbox[0].body, /νέο αίτημα/);
  assert.equal(env.ctx.expirePending(), 0); assert.equal(env.outbox.length, 1);       // δεύτερο τρέξιμο: τίποτα
  assert.equal(env.lockHeld, false);
});

test('αποτυχία email: το αίτημα δεν χάνεται, δεν σημειώνεται ειδοποίηση, η επανάληψη δουλεύει', () => {
  const env = loadCodeGs();
  env.failMail = true;
  const res = post(env, req(env));
  assert.equal(res.ok, true);                                                         // το αίτημα καταγράφηκε
  assert.equal(env.bookings.data[1][13], 'Σε αναμονή'); assert.ok(env.logs.some(l => /Αποτυχία email/.test(l)));
  const id = res.id;
  decide(env, 'confirm', id, tokenFor(env, id, 'confirm'));                           // η απόφαση περνά, το email αποτυγχάνει
  assert.equal(env.bookings.data[1][13], 'Επιβεβαιωμένο');
  assert.ok(!/Επιβεβαιωμένο/.test(env.bookings.data[1][15]));                          // ΔΕΝ σημειώθηκε ως ειδοποιημένο
  assert.ok(env.bookings.notes['2,16']);
  env.failMail = false;
  env.ctx.retryFailedNotifications();
  assert.equal(env.outbox.length, 1); assert.match(env.outbox[0].subject, /επιβεβαιώθηκε/);
  assert.match(env.bookings.data[1][15], /^Επιβεβαιωμένο · /); assert.ok(!env.bookings.notes['2,16']);
  env.ctx.retryFailedNotifications(); assert.equal(env.outbox.length, 1);
});

test('ταυτόχρονα αιτήματα: το lock διατηρείται και ελευθερώνεται πάντα', () => {
  const env = loadCodeGs();
  post(env, req(env));
  post(env, req(env, { website: 'x' }));                                              // αποτυχία validation
  post(env, req(env, { apartmentId: 'karea', email: 'k@example.com', phone: '+30 690 000 0000' }));
  assert.equal(env.lockHeld, false);
});
