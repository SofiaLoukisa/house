/*
 * Solution Apartments – διεπαφή (UI).
 * Η λογική ημερομηνιών βρίσκεται στο booking-logic.js και τα δεδομένα στο config.js.
 * Όλα τα κείμενα που προέρχονται από τον χρήστη ή το API μπαίνουν στη σελίδα με
 * textContent (ποτέ innerHTML), ώστε να μην υπάρχει κίνδυνος injection.
 */
(function () {
  'use strict';

  var CFG = window.SITE_CONFIG;
  var L = window.BookingLogic;
  var RULES = CFG.booking;
  var API = (CFG.APPS_SCRIPT_URL || '').trim();
  var DEMO = !API;
  var SVGNS = 'http://www.w3.org/2000/svg';

  /* ═══════════════ Βοηθητικά ═══════════════ */

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function el(tag, props, kids) {
    var n = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      var v = props[k];
      if (v == null || v === false) return;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    });
    (kids || []).forEach(function (c) {
      if (c == null) return;
      n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return n;
  }

  function icon(name) {
    var s = document.createElementNS(SVGNS, 'svg');
    s.setAttribute('class', 'ico');
    s.setAttribute('aria-hidden', 'true');
    var u = document.createElementNS(SVGNS, 'use');
    u.setAttribute('href', '#i-' + name);
    s.appendChild(u);
    return s;
  }

  function daysLabel(n) { return n === 1 ? '1 ημέρα' : n + ' ημέρες'; }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  /** Η εικόνα δοκιμάζει διαδοχικά τους φακέλους (π.χ. web → πρωτότυπο) μέχρι να φορτώσει. */
  function setImg(img, file, kinds) {
    var urls = kinds.map(function (k) { return CFG.photoDirs[k] + encodeURIComponent(file); });
    var i = 0;
    img.onerror = function () {
      i++;
      if (i < urls.length) img.src = urls[i]; else img.onerror = null;
    };
    img.src = urls[0];
  }

  function normPhotos(apt) {
    var list = apt.photos || [];
    return list.map(function (p, i) {
      var file = typeof p === 'string' ? p : p.file;
      var alt = (typeof p === 'object' && p.alt) ? p.alt : apt.name + ' – φωτογραφία ' + (i + 1) + ' από ' + list.length;
      return { file: file, alt: alt };
    });
  }

  function findApt(id) {
    for (var i = 0; i < state.apartments.length; i++) if (state.apartments[i].id === id) return state.apartments[i];
    return null;
  }

  /* ═══════════════ Κατάσταση ═══════════════ */

  var state = {
    today: L.todayAthens(),
    apartments: CFG.apartments.map(function (a) {
      var c = Object.assign({}, a);
      c.active = true;
      return c;
    }),
    bookings: [],          // [{apartmentId, start, end}]
    loaded: false,
    loadError: false,
    loading: true
  };

  /* ═══════════════ Δεδομένα: API ή demo ═══════════════ */

  // Δοκιμαστική λειτουργία: καμία προκατειλημμένη ημερομηνία. Μόνο ό,τι «κλείσεις» στη συγκεκριμένη επίσκεψη.
  var demoBookings = [];
  function demoData() {
    return {
      ok: true,
      apartments: [
        { id: 'rentis', active: true },
        { id: 'karea', active: true },
        { id: 'acharnon', active: true }
      ],
      bookings: demoBookings.slice()
    };
  }

  var fetchSeq = 0;
  function fetchAvailability() {
    if (DEMO) return sleep(250).then(demoData);
    var url = API + (API.indexOf('?') >= 0 ? '&' : '?') + 'action=availability&_=' + Date.now();
    var ctrl = ('AbortController' in window) ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 20000);
    return fetch(url, { method: 'GET', redirect: 'follow', signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (j) { if (!j || j.ok !== true) throw new Error('bad response'); return j; })
      .then(function (j) { clearTimeout(timer); return j; }, function (e) { clearTimeout(timer); throw e; });
  }

  function applyAvailability(data) {
    var byId = {};
    (data.apartments || []).forEach(function (a) { byId[a.id] = a; });
    state.apartments.forEach(function (apt) {
      var api = byId[apt.id];
      if (!api) { apt.active = false; return; }
      apt.active = api.active !== false;
    });
    state.bookings = (data.bookings || []).filter(function (b) {
      return b && L.parseISO(b.start) && L.parseISO(b.end) && b.start < b.end;
    });
  }

  /** Φορτώνει ξανά τη διαθεσιμότητα. Επιστρέφει Promise<boolean> (true = επιτυχία). */
  function refreshAvailability() {
    var seq = ++fetchSeq;
    state.today = L.todayAthens();
    return fetchAvailability().then(function (data) {
      if (seq !== fetchSeq) return true;      // ήρθε νεότερο αίτημα
      applyAvailability(data);
      state.loaded = true; state.loadError = false; state.loading = false;
      updateCards();
      return true;
    }, function () {
      if (seq !== fetchSeq) return false;
      state.loadError = true; state.loading = false;
      updateCards();
      return false;
    });
  }

  /* ═══════════════ Επικοινωνία (κοινά στοιχεία) ═══════════════ */

  function contactNote() {
    var c = CFG.contact, parts = [];
    if (c.email) parts.push(el('a', { href: 'mailto:' + c.email, text: c.email }));
    if (c.phone) parts.push(el('a', { href: 'tel:' + c.phone.replace(/[^\d+]/g, ''), text: c.phone }));
    var wrap = el('span', {}, ['Μπορείς να επικοινωνήσεις απευθείας: ']);
    parts.forEach(function (p, i) { if (i) wrap.appendChild(document.createTextNode(' ή ')); wrap.appendChild(p); });
    return wrap;
  }

  /* ═══════════════ Κάρτες διαμερισμάτων ═══════════════ */

  var cardRefs = {};   // id -> {badge, btn}

  function buildGallery(apt) {
    var photos = normPhotos(apt);
    if (!photos.length) {
      return el('div', { class: 'gallery' }, [
        el('div', { class: 'gal-empty' }, [
          icon('image'),
          el('strong', { text: 'Φωτογραφίες σύντομα' }),
          el('span', { text: 'Οι φωτογραφίες αυτού του διαμερίσματος θα προστεθούν σύντομα.' })
        ])
      ]);
    }
    var idx = 0;
    var img = el('img', { decoding: 'async', alt: photos[0].alt });
    var count = el('span', { class: 'gal-count', 'aria-hidden': 'true' });
    var open = el('button', { class: 'gal-open', type: 'button', 'aria-label': 'Μεγέθυνση φωτογραφίας' }, [img]);
    var prev = el('button', { class: 'gal-arrow gal-prev', type: 'button', 'aria-label': 'Προηγούμενη φωτογραφία' }, [icon('left')]);
    var next = el('button', { class: 'gal-arrow gal-next', type: 'button', 'aria-label': 'Επόμενη φωτογραφία' }, [icon('right')]);
    var main = el('div', { class: 'gal-main' }, [open]);
    if (photos.length > 1) { main.appendChild(prev); main.appendChild(next); }
    main.appendChild(count);
    var thumbsBox = el('div', { class: 'gal-thumbs', role: 'group', 'aria-label': 'Μικρογραφίες φωτογραφιών' });
    var thumbs = photos.map(function (p, i) {
      var t = el('img', { loading: 'lazy', decoding: 'async', alt: '' });
      setImg(t, p.file, ['thumb', 'full', 'original']);
      var b = el('button', { class: 'gal-thumb', type: 'button', 'aria-label': 'Φωτογραφία ' + (i + 1) + ': ' + p.alt, onclick: function () { show(i); } }, [t]);
      thumbsBox.appendChild(b);
      return b;
    });

    function show(i) {
      idx = (i + photos.length) % photos.length;
      img.alt = photos[idx].alt;
      setImg(img, photos[idx].file, ['full', 'original']);
      count.textContent = (idx + 1) + ' / ' + photos.length;
      thumbs.forEach(function (b, k) { b.setAttribute('aria-current', k === idx ? 'true' : 'false'); });
      var t = thumbs[idx];
      thumbsBox.scrollTo({ left: t.offsetLeft - (thumbsBox.clientWidth - t.offsetWidth) / 2, behavior: 'smooth' });
    }
    prev.addEventListener('click', function () { show(idx - 1); });
    next.addEventListener('click', function () { show(idx + 1); });
    open.addEventListener('click', function () { openLightbox(photos, idx, function (i) { show(i); }); });
    // Η πρώτη φωτογραφία φορτώνει χωρίς να περιμένει scroll· οι υπόλοιπες είναι lazy.
    setImg(img, photos[0].file, ['full', 'original']);
    count.textContent = '1 / ' + photos.length;
    if (thumbs[0]) thumbs[0].setAttribute('aria-current', 'true');
    var g = el('div', { class: 'gallery' }, [main]);
    if (photos.length > 1) g.appendChild(thumbsBox);
    return g;
  }

  function buildCard(apt) {
    var badge = el('span', { class: 'badge badge-none', text: 'Έλεγχος διαθεσιμότητας…' });
    var price = el('p', { class: 'apt-price' }, [icon('phone'), 'Τιμή κατόπιν τηλεφωνικής συνεννόησης']);
    var btn = el('button', { class: 'btn btn-primary', type: 'button', onclick: function () { openBooking(apt.id); } }, ['Δες διαθεσιμότητα & κάνε αίτημα']);

    var area = el('p', { class: 'apt-area' }, [icon('pin'), el('span', { text: apt.area })]);
    if (apt.mapQuery) {
      area.appendChild(el('a', {
        href: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(apt.mapQuery),
        target: '_blank', rel: 'noopener noreferrer', text: 'Δες την περιοχή στον χάρτη'
      }));
    }

    var body = el('div', { class: 'apt-body' }, [
      el('div', { class: 'apt-top' }, [badge]),
      el('h3', { class: 'apt-name', text: apt.name }),
      apt.tagline ? el('p', { class: 'apt-tagline', text: apt.tagline }) : null,
      area,
      price
    ]);
    if (apt.facts && apt.facts.length) {
      body.appendChild(el('ul', { class: 'facts' }, apt.facts.map(function (f) { return el('li', {}, [icon(f.icon), f.label]); })));
    }
    if (apt.description) body.appendChild(el('p', { class: 'apt-desc', text: apt.description }));
    if (apt.features && apt.features.length) {
      body.appendChild(el('ul', { class: 'features', 'aria-label': 'Χαρακτηριστικά' },
        apt.features.map(function (f) { return el('li', {}, [icon(f.icon), el('span', { text: f.label })]); })));
    }
    var share = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: function () {
      copyText(location.href.split('#')[0] + '#apt-' + apt.id, 'Ο σύνδεσμος του διαμερίσματος αντιγράφηκε.');
    } }, [icon('link'), 'Αντιγραφή συνδέσμου']);
    body.appendChild(el('div', { class: 'apt-cta' }, [btn, share]));

    cardRefs[apt.id] = { badge: badge, btn: btn };
    return el('article', { class: 'apt-card reveal', id: 'apt-' + apt.id, 'aria-label': apt.name }, [buildGallery(apt), body]);
  }

  function renderCards() {
    var list = $('#apartment-list');
    clear(list);
    state.apartments.forEach(function (apt) { list.appendChild(buildCard(apt)); });
    observeReveal();
  }

  function updateCards() {
    var list = $('#apartment-list');
    var errBox = $('#load-error');
    if (state.loadError) {
      if (!errBox) {
        errBox = el('div', { id: 'load-error', class: 'form-error', role: 'alert' });
        list.parentNode.insertBefore(errBox, list);
      }
      clear(errBox);
      errBox.appendChild(el('p', { text: 'Δεν μπόρεσα να φορτώσω τη διαθεσιμότητα αυτή τη στιγμή.' }));
      errBox.appendChild(el('p', {}, [contactNote()]));
      errBox.appendChild(el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: function () { refreshAvailability(); } }, ['Δοκίμασε ξανά']));
    } else if (errBox) {
      errBox.parentNode.removeChild(errBox);
    }

    state.apartments.forEach(function (apt) {
      var r = cardRefs[apt.id];
      if (!r) return;
      var cls = 'badge badge-none', text = 'Έλεγχος διαθεσιμότητας…', canBook = false;
      if (state.loadError && !state.loaded) { text = 'Η διαθεσιμότητα δεν φορτώθηκε'; }
      else if (!state.loading) {
        if (!apt.active) { text = 'Μη διαθέσιμο προσωρινά'; }
        else {
          var first = L.firstAvailableStart(state.bookings, apt.id, state.today, RULES);
          if (!first) { text = 'Μη διαθέσιμο προσωρινά'; }
          else if (first === L.startWindow(state.today, RULES).earliest) { cls = 'badge'; text = 'Διαθέσιμο τώρα'; canBook = true; }
          else { cls = 'badge badge-wait'; text = 'Διαθέσιμο από ' + L.formatDMY(first); canBook = true; }
        }
      }
      r.badge.className = cls; r.badge.textContent = text;
      // Αν δεν υπάρχει διαθεσιμότητα, ο επισκέπτης μπορεί παρ' όλα αυτά να δει το ημερολόγιο.
      r.btn.disabled = state.loading || (state.loadError && !state.loaded) || !apt.active;
      r.btn.setAttribute('data-can-book', canBook ? '1' : '0');
    });
  }

  /* ═══════════════ Dialogs ═══════════════ */

  function syncBodyLock() {
    var anyOpen = $$('dialog').some(function (d) { return d.open; });
    document.body.classList.toggle('modal-open', anyOpen);
  }
  function openDialog(d) { if (!d.open) d.showModal(); syncBodyLock(); }
  $$('dialog').forEach(function (d) { d.addEventListener('close', syncBodyLock); });

  document.addEventListener('click', function (e) {
    var closer = e.target.closest('[data-close]');
    if (closer) { var d = closer.closest('dialog'); if (d) d.close(); return; }
    var opener = e.target.closest('[data-open]');
    if (opener) { var t = document.getElementById(opener.getAttribute('data-open')); if (t) openDialog(t); return; }
    // Κλικ στο φόντο κλείνει το lightbox και την πολιτική απορρήτου (όχι τη φόρμα, για να μη χαθούν στοιχεία).
    if (e.target.tagName === 'DIALOG' && e.target.id !== 'booking-dialog') e.target.close();
  });

  /* ═══════════════ Lightbox ═══════════════ */

  var lb = { dlg: $('#lightbox'), img: $('#lb-img'), cap: $('#lb-cap'), photos: [], i: 0, onChange: null };

  function lbShow(i) {
    var n = lb.photos.length;
    lb.i = (i + n) % n;
    var p = lb.photos[lb.i];
    lb.img.alt = p.alt;
    setImg(lb.img, p.file, ['full', 'original']);
    lb.cap.textContent = p.alt + ' (' + (lb.i + 1) + '/' + n + ')';
    [1, -1].forEach(function (d) { var q = lb.photos[(lb.i + d + n) % n]; var pre = new Image(); setImg(pre, q.file, ['full', 'original']); });
    if (lb.onChange) lb.onChange(lb.i);
  }
  function openLightbox(photos, i, onChange) {
    lb.photos = photos; lb.onChange = onChange;
    lbShow(i);
    openDialog(lb.dlg);
  }
  $('.lb-prev', lb.dlg).addEventListener('click', function () { lbShow(lb.i - 1); });
  $('.lb-next', lb.dlg).addEventListener('click', function () { lbShow(lb.i + 1); });
  lb.dlg.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowLeft') { e.preventDefault(); lbShow(lb.i - 1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); lbShow(lb.i + 1); }
  });
  (function swipe() {
    var x0 = null, y0 = null, fig = $('.lb-figure', lb.dlg);
    fig.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    fig.addEventListener('touchend', function (e) {
      if (x0 == null) return;
      var dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) lbShow(lb.i + (dx < 0 ? 1 : -1));
    }, { passive: true });
  })();

  /* ═══════════════ Panel κράτησης ═══════════════ */

  var bk = {
    aptId: null, start: null, end: null,   // end = ημέρα λήξης (παράδοσης), δεν υπολογίζεται ως ενοικιαζόμενη
    viewY: 0, viewM: 0,                    // πρώτος μήνας που εμφανίζεται
    openedAt: 0, submitting: false
  };
  var dlg = $('#booking-dialog');
  var form = $('#bk-form');
  var mq = window.matchMedia('(min-width: 1000px)');

  function curApt() { return findApt(bk.aptId); }
  function aptBookings() { return state.bookings.filter(function (b) { return b.apartmentId === bk.aptId; }); }
  function daysCount() { return (bk.start && bk.end) ? L.diffDays(bk.start, bk.end) : null; }
  /** Η πιο μακρινή έγκυρη λήξη για την τρέχουσα έναρξη (μέχρι την επόμενη κράτηση ή maxDays). */
  function selMaxEnd() { return bk.start ? L.maxEndDate(aptBookings(), bk.aptId, bk.start, RULES.maxDays) : null; }
  function selMinEnd() { return bk.start ? L.addDays(bk.start, RULES.minDays) : null; }

  function monthIndex(y, m) { return y * 12 + (m - 1); }
  /** Από τον τρέχοντα μήνα έως τον τελευταίο έγκυρο μήνα έναρξης· όταν υπάρχει έναρξη, έως τον μήνα της πιο μακρινής λήξης. */
  function viewBounds() {
    var t = L.parseISO(state.today), last = L.startWindow(state.today, RULES).latest;
    if (bk.start) { var me = selMaxEnd(); if (me > last) last = me; }
    var w = L.parseISO(last);
    return { min: monthIndex(t.y, t.m), max: monthIndex(w.y, w.m) };
  }

  function openBooking(aptId) {
    bk.aptId = aptId; bk.start = null; bk.end = null; bk.submitting = false;
    bk.openedAt = Date.now();
    $('#bk-result').hidden = true;
    form.hidden = false;
    showFormError(null);
    clearFieldErrors();
    populateAptSelect();
    gotoFirstAvailableMonth();
    refreshBookingUI();
    openDialog(dlg);
    // Φρέσκια διαθεσιμότητα κάθε φορά που ανοίγει το panel.
    refreshAvailability().then(function (ok) {
      if (!dlg.open) return;
      if (!ok) { showFormError(['Δεν μπόρεσα να ανανεώσω τη διαθεσιμότητα. ', contactNote()]); }
      revalidateSelection(true);
      refreshBookingUI();
    });
  }

  function populateAptSelect() {
    var sel = $('#f-apt');
    clear(sel);
    state.apartments.forEach(function (a) {
      var label = a.name;
      if (!a.active) label += ' (μη διαθέσιμο)';
      var o = el('option', { value: a.id, text: label });
      if (!a.active) o.disabled = true;
      sel.appendChild(o);
    });
    sel.value = bk.aptId;
  }

  function gotoFirstAvailableMonth() {
    var first = L.firstAvailableStart(aptBookings(), bk.aptId, state.today, RULES) || L.startWindow(state.today, RULES).earliest;
    var p = L.parseISO(first), b = viewBounds();
    var idx = Math.max(b.min, monthIndex(p.y, p.m));
    bk.viewY = Math.floor(idx / 12); bk.viewM = (idx % 12) + 1;
  }

  /** Αν η τρέχουσα επιλογή δεν ισχύει πια (π.χ. την πήρε άλλος), την αναιρεί. */
  function revalidateSelection(silent) {
    if (!bk.start) return;
    var b = aptBookings();
    if (!L.isValidStart(b, bk.aptId, bk.start, state.today, RULES)) {
      bk.start = null; bk.end = null;
      if (!silent) showFormError(['Οι ημερομηνίες που είχες επιλέξει δεν είναι πια διαθέσιμες. Διάλεξε άλλες.']);
      return;
    }
    if (bk.end && (bk.end < selMinEnd() || bk.end > selMaxEnd())) {
      bk.end = null;
      if (!silent) showFormError(['Η ημερομηνία λήξης που είχες επιλέξει δεν είναι πια διαθέσιμη. Διάλεξε άλλη.']);
    }
  }

  function refreshBookingUI() {
    renderCalendar();
    syncForm();
  }

  /* ── Ημερολόγιο ── */

  function renderCalendar() {
    $('#legend-short').hidden = RULES.minDays <= 1;
    var wrap = $('#cal');
    clear(wrap);
    var two = mq.matches;
    wrap.className = 'cal-months' + (two ? ' two' : '');
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', 'Ημερολόγιο διαθεσιμότητας');
    var count = two ? 2 : 1;
    var b = viewBounds(), cur = monthIndex(bk.viewY, bk.viewM);
    $('#cal-prev').disabled = cur <= b.min;
    $('#cal-next').disabled = cur + count - 1 >= b.max;

    var ctx = {
      bookings: aptBookings(),
      picking: !!(bk.start && !bk.end),            // έχει επιλεγεί έναρξη, περιμένουμε λήξη
      minEnd: selMinEnd(), maxEnd: selMaxEnd()
    };
    var names = [];
    for (var k = 0; k < count; k++) {
      var idx = cur + k, y = Math.floor(idx / 12), m = (idx % 12) + 1;
      if (idx > b.max) break;
      names.push(L.MONTHS_EL[m - 1] + ' ' + y);
      wrap.appendChild(buildMonth(y, m, ctx));
    }
    $('#cal-range').textContent = names.join(' – ');
  }

  function buildMonth(y, m, ctx) {
    var title = L.MONTHS_EL[m - 1] + ' ' + y;
    var grid = el('div', { class: 'cal-grid' });
    L.WEEKDAYS_EL.forEach(function (w) { grid.appendChild(el('span', { class: 'cal-wd', text: w, 'aria-hidden': 'true' })); });
    var firstISO = L.toISO(y, m, 1);
    for (var e = 0; e < L.weekdayMonFirst(firstISO); e++) grid.appendChild(el('span', { class: 'day day-empty', 'aria-hidden': 'true' }));
    var dim = L.daysInMonth(y, m);
    for (var d = 1; d <= dim; d++) grid.appendChild(buildDay(L.toISO(y, m, d), d, ctx));
    return el('div', { class: 'cal-month', role: 'group', 'aria-label': title }, [el('div', { class: 'cal-month-title', text: title }), grid]);
  }

  var STATUS_TEXT = {
    past: 'δεν είναι διαθέσιμη', closed: 'εκτός ορίου κρατήσεων', booked: 'κατειλημμένη',
    short: 'ελεύθερη, αλλά δεν χωράει την ελάχιστη διάρκεια', free: 'ελεύθερη, επιλέξιμη έναρξη'
  };

  function buildDay(iso, dayNum, ctx) {
    var st = L.dayStatus(ctx.bookings, bk.aptId, iso, state.today, RULES);
    var cls = 'day ' + st, label = L.formatLong(iso) + ', ' + STATUS_TEXT[st], pressed = null, onClick = null, title = null;

    if (ctx.picking && iso >= ctx.minEnd && iso <= ctx.maxEnd) {
      // Έγκυρη ημέρα λήξης. Μπορεί να είναι και η ημέρα που ξεκινά η επόμενη κράτηση (ημέρα παράδοσης).
      cls += ' pick-end'; label = L.formatLong(iso) + ', επιλογή ως ημέρα λήξης (παράδοσης)';
      title = 'Επιλογή ως ημέρα λήξης';
      onClick = function () { selectEnd(iso); };
    } else if (st === 'free') {
      onClick = function () { selectStart(iso); };
    } else if (st === 'short') {
      title = 'Ελεύθερη, αλλά δεν χωράει την ελάχιστη διάρκεια';
    }

    if (bk.start) {
      if (iso === bk.start) { cls += ' sel'; label = L.formatLong(iso) + ', επιλεγμένη έναρξη'; pressed = 'true'; }
      else if (bk.end && iso > bk.start && iso < bk.end) { cls += ' in-range'; label = L.formatLong(iso) + ', μέσα στις επιλεγμένες ημέρες'; }
      else if (bk.end && iso === bk.end) { cls += ' end-day'; label = L.formatLong(iso) + ', επιλεγμένη ημέρα λήξης (παράδοσης)'; title = 'Ημέρα παράδοσης'; }
    }
    var btn = el('button', { class: cls, type: 'button', 'data-date': iso, 'aria-label': label, 'aria-pressed': pressed, title: title, text: String(dayNum) });
    if (onClick) btn.addEventListener('click', onClick); else btn.disabled = true;
    return btn;
  }

  function focusDay(iso) {
    var again = $('.day[data-date="' + iso + '"]', dlg);
    if (again && !again.disabled) again.focus({ preventScroll: true });
  }

  function selectStart(iso) {
    bk.start = iso; bk.end = null;
    showFormError(null);
    refreshBookingUI();
    focusDay(iso);
  }

  function selectEnd(iso) {
    bk.end = iso;
    showFormError(null);
    refreshBookingUI();
    focusDay(iso);
  }

  $('#clear-sel').addEventListener('click', function () { bk.start = null; bk.end = null; showFormError(null); refreshBookingUI(); });
  $('#cal-prev').addEventListener('click', function () { shiftView(-1); });
  $('#cal-next').addEventListener('click', function () { shiftView(1); });
  function shiftView(delta) {
    var idx = monthIndex(bk.viewY, bk.viewM) + delta;
    bk.viewY = Math.floor(idx / 12); bk.viewM = (idx % 12) + 1;
    renderCalendar();
  }
  (mq.addEventListener ? mq.addEventListener.bind(mq, 'change') : mq.addListener.bind(mq))(function () { if (dlg.open) renderCalendar(); });

  /* ── Σύνοψη και πεδία που υπολογίζονται ── */

  function syncForm() {
    var apt = curApt(), n = daysCount();
    $('#f-start').value = bk.start ? L.formatDMY(bk.start) : '';
    $('#f-end').value = bk.end ? L.formatDMY(bk.end) : '';
    $('#f-days').value = n ? daysLabel(n) : '';

    var hint = $('#range-hint');
    if (bk.start && !bk.end) {
      var me = selMaxEnd(), blocked = me < L.addDays(bk.start, RULES.maxDays);
      hint.textContent = 'Διάλεξε τώρα την ημερομηνία λήξης στο ημερολόγιο (έως ' + L.formatDMY(me) + (blocked ? ', γιατί μετά υπάρχει άλλη κράτηση' : '') + ').';
    } else hint.textContent = '';

    renderSummary(n);
    renderQuick();
    $('#clear-sel').hidden = !bk.start;
    updateSubmitState();
  }

  var QUICK = [
    { label: '1 εβδομάδα', end: function (s) { return L.addDays(s, 7); } },
    { label: '2 εβδομάδες', end: function (s) { return L.addDays(s, 14); } },
    { label: '1 μήνας', end: function (s) { return L.addMonths(s, 1); } },
    { label: '3 μήνες', end: function (s) { return L.addMonths(s, 3); } },
    { label: '6 μήνες', end: function (s) { return L.addMonths(s, 6); } },
    { label: '1 έτος', end: function (s) { return L.addMonths(s, 12); } },
    { label: '2 χρόνια', end: function (s) { return L.addMonths(s, 24); } }
  ];
  /** Κουμπιά γρήγορης διάρκειας: εμφανίζονται όταν υπάρχει έναρξη· όσα δεν χωράνε είναι ανενεργά. */
  function renderQuick() {
    var box = $('#quick-btns');
    clear(box);
    $('#quick').hidden = !bk.start;
    if (!bk.start) return;
    var minE = selMinEnd(), maxE = selMaxEnd();
    QUICK.forEach(function (q) {
      var e = q.end(bk.start);
      var b = el('button', { type: 'button', class: 'pill', 'aria-pressed': bk.end === e ? 'true' : 'false', text: q.label });
      if (e < minE || e > maxE) { b.disabled = true; b.title = 'Δεν χωράει πριν την επόμενη κράτηση'; }
      else b.addEventListener('click', function () { selectEnd(e); });
      box.appendChild(b);
    });
  }

  function renderSummary(n) {
    var box = $('#summary');
    clear(box);
    if (!bk.start) {
      box.appendChild(document.createTextNode('Διάλεξε μια ελεύθερη ημερομηνία έναρξης από το ημερολόγιο.'));
      return;
    }
    if (!bk.end) {
      box.appendChild(el('p', { class: 'sum-line' }, ['Έναρξη: ', el('strong', { text: L.formatDMY(bk.start) })]));
      box.appendChild(el('p', { class: 'sum-note', text: 'Τώρα διάλεξε την ημερομηνία λήξης.' }));
      return;
    }
    box.appendChild(el('p', { class: 'sum-line' }, [
      'Από ', el('strong', { text: L.formatDMY(bk.start) }), ' έως ', el('strong', { text: L.formatDMY(bk.end) }), ' · ', daysLabel(n)
    ]));
    box.appendChild(el('p', { class: 'sum-note', text: 'Η ημερομηνία «έως» (' + L.formatDMY(bk.end) + ') είναι η ημέρα παράδοσης: εκείνη τη μέρα το διαμέρισμα επιστρέφεται.' }));
  }

  $('#f-apt').addEventListener('change', function (e) {
    bk.aptId = e.target.value; bk.start = null; bk.end = null;
    showFormError(null);
    gotoFirstAvailableMonth();
    refreshBookingUI();
  });
  $('#f-msg').addEventListener('input', function (e) { $('#msg-count').textContent = String(e.target.value.length); });

  /* ── Έλεγχος φόρμας ── */

  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  function phoneOk(p) { return /^\+?\d{7,15}$/.test(p.replace(/[\s\-().]/g, '')); }

  function setFieldError(name, msg) {
    var p = $('[data-err="' + name + '"]', form);
    if (!p) return;
    p.textContent = msg || '';
    var field = p.closest('.field');
    if (field) field.classList.toggle('invalid', !!msg);
  }
  function clearFieldErrors() { $$('[data-err]', form).forEach(function (p) { setFieldError(p.getAttribute('data-err'), ''); }); }
  form.addEventListener('input', function (e) { if (e.target.name) setFieldError(e.target.name, ''); updateSubmitState(); });
  form.addEventListener('change', function (e) { if (e.target.name === 'consent') setFieldError('consent', ''); updateSubmitState(); });
  // Όταν ο χρήστης φεύγει από ένα πεδίο, δείχνουμε αμέσως αν λείπει ή είναι λάθος.
  form.addEventListener('focusout', function (e) {
    var n = e.target.name, v = readForm();
    var msg = '';
    if (n === 'firstName' && !v.firstName) msg = 'Συμπλήρωσε το όνομά σου.';
    else if (n === 'lastName' && !v.lastName) msg = 'Συμπλήρωσε το επώνυμό σου.';
    else if (n === 'email' && !EMAIL_RE.test(v.email)) msg = v.email ? 'Το email δεν φαίνεται σωστό.' : 'Συμπλήρωσε το email σου.';
    else if (n === 'phone' && !phoneOk(v.phone)) msg = v.phone ? 'Το τηλέφωνο δεν φαίνεται σωστό (π.χ. +30 69X XXX XXXX).' : 'Συμπλήρωσε ένα τηλέφωνο επικοινωνίας.';
    else if (n === 'guests' && v.guests !== '' && !(/^\d+$/.test(v.guests) && +v.guests >= 1 && +v.guests <= 20)) msg = 'Δώσε αριθμό από 1 έως 20.';
    else if (!['firstName', 'lastName', 'email', 'phone', 'guests'].includes(n)) return;
    setFieldError(n, msg);
  });

  /** Τι λείπει ακόμα για να μπορεί να σταλεί το αίτημα (ονόματα όπως φαίνονται στη φόρμα). */
  function missingList() {
    var v = readForm(), apt = curApt(), miss = [];
    if (!bk.start) miss.push('ημερομηνία έναρξης');
    else if (!bk.end) miss.push('ημερομηνία λήξης');
    if (!apt || !apt.active) miss.push('διαθέσιμο διαμέρισμα');
    if (!v.firstName) miss.push('Όνομα');
    if (!v.lastName) miss.push('Επώνυμο');
    if (!EMAIL_RE.test(v.email)) miss.push('Email');
    if (!phoneOk(v.phone)) miss.push('Τηλέφωνο');
    if (v.guests !== '' && !(/^\d+$/.test(v.guests) && +v.guests >= 1 && +v.guests <= 20)) miss.push('σωστός αριθμός ατόμων');
    if (!v.consent) miss.push('συναίνεση (τικάρισμα του κουτιού)');
    return miss;
  }

  /** Το κουμπί αποστολής ανοίγει ΜΟΝΟ όταν είναι όλα τα υποχρεωτικά πεδία συμπληρωμένα και τσεκαρισμένη η συναίνεση. */
  function updateSubmitState() {
    var miss = missingList();
    $('#submit-btn').disabled = miss.length > 0 || bk.submitting;
    $('#submit-hint').textContent = miss.length ? 'Για να στείλεις το αίτημα, συμπλήρωσε: ' + miss.join(', ') + '.' : '';
  }

  function validate() {
    var v = readForm(), errs = [];
    function bad(name, msg, id) { errs.push({ name: name, msg: msg, id: id }); }
    if (!v.firstName) bad('firstName', 'Συμπλήρωσε το όνομά σου.', 'f-first');
    if (!v.lastName) bad('lastName', 'Συμπλήρωσε το επώνυμό σου.', 'f-last');
    if (!v.email) bad('email', 'Συμπλήρωσε το email σου.', 'f-email');
    else if (!EMAIL_RE.test(v.email)) bad('email', 'Το email δεν φαίνεται σωστό.', 'f-email');
    if (!v.phone) bad('phone', 'Συμπλήρωσε ένα τηλέφωνο επικοινωνίας.', 'f-phone');
    else if (!phoneOk(v.phone)) bad('phone', 'Το τηλέφωνο δεν φαίνεται σωστό (π.χ. +30 69X XXX XXXX).', 'f-phone');
    if (v.guests !== '' && !(/^\d+$/.test(v.guests) && +v.guests >= 1 && +v.guests <= 20)) bad('guests', 'Δώσε αριθμό από 1 έως 20.', 'f-guests');
    if (!v.consent) bad('consent', 'Χρειάζεται η συναίνεσή σου για να στείλεις το αίτημα.', 'f-consent');
    clearFieldErrors();
    errs.forEach(function (e) { setFieldError(e.name, e.msg); });
    if (errs.length) { var f = document.getElementById(errs[0].id); if (f) f.focus(); }
    return errs.length === 0;
  }

  function readForm() {
    return {
      firstName: $('#f-first').value.trim(), lastName: $('#f-last').value.trim(),
      email: $('#f-email').value.trim(), phone: $('#f-phone').value.trim(),
      guests: $('#f-guests').value.trim(), message: $('#f-msg').value.trim(),
      website: $('#f-website').value, consent: $('#f-consent').checked
    };
  }

  function showFormError(content) {
    var box = $('#form-error');
    clear(box);
    if (!content) { box.hidden = true; return; }
    content.forEach(function (c) { box.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    box.hidden = false;
  }

  /* ── Υποβολή ── */

  function setLoading(on) {
    bk.submitting = on;
    var b = $('#submit-btn');
    b.classList.toggle('is-loading', on);
    b.disabled = on || missingList().length > 0;
    $('.btn-label', b).textContent = on ? 'Αποστολή…' : 'Στείλε το αίτημα';
  }

  function post(payload) {
    var ctrl = ('AbortController' in window) ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 30000);
    // Χωρίς custom headers: το text/plain αποφεύγει το CORS preflight που το Apps Script δεν υποστηρίζει.
    return fetch(API, { method: 'POST', body: JSON.stringify(payload), redirect: 'follow', signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { return r.json(); })
      .then(function (j) { clearTimeout(timer); return j; }, function (e) { clearTimeout(timer); throw e; });
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (bk.submitting) return;
    showFormError(null);
    if (!bk.start || !bk.end) { showFormError(['Διάλεξε πρώτα ημερομηνία έναρξης και ημερομηνία λήξης από το ημερολόγιο.']); return; }
    if (!validate()) return;
    submitRequest();
  });

  function submitRequest() {
    var apt = curApt(), start = bk.start, end = bk.end, n = daysCount();
    var v = readForm();
    setLoading(true);

    // Αν η φόρμα ολοκληρώθηκε πολύ γρήγορα (π.χ. αυτόματη συμπλήρωση), περιμένουμε λίγο (αντι-spam).
    var wait = Math.max(0, CFG.minFormTimeMs + 100 - (Date.now() - bk.openedAt));
    sleep(wait)
      .then(refreshAvailability)
      .then(function (ok) {
        if (!ok) { throw { kind: 'network-check' }; }
        if (!apt.active || !L.isRangeFree(aptBookings(), apt.id, start, end)) throw { kind: 'conflict' };
        var payload = {
          apartmentId: apt.id, start: start, end: end,
          firstName: v.firstName, lastName: v.lastName, email: v.email, phone: v.phone,
          guests: v.guests === '' ? null : +v.guests, message: v.message,
          consent: true, website: v.website, elapsedMs: Date.now() - bk.openedAt
        };
        if (DEMO) {
          return sleep(700).then(function () {
            demoBookings.push({ apartmentId: apt.id, start: start, end: end });
            return { ok: true, id: 'DEMO' };
          });
        }
        return post(payload).catch(function () { return recoverUnreadablePost(apt.id, start, end); });
      })
      .then(function (res) {
        if (res && res.ok) return onSuccess(apt, start, end, n, res.id);
        return onServerRejected(res || {});
      })
      .catch(function (err) {
        if (err && err.kind === 'conflict') return onConflict();
        if (err && err.kind === 'network-check') {
          showFormError(['Δεν μπόρεσα να ελέγξω τη διαθεσιμότητα και γι\' αυτό δεν έστειλα το αίτημα. Δοκίμασε ξανά σε λίγο. ', contactNote()]);
        } else {
          showFormError(['Κάτι πήγε στραβά και το αίτημα ίσως δεν στάλθηκε. Δοκίμασε ξανά ή επικοινώνησε μαζί μου. ', contactNote()]);
        }
      })
      .then(function () { setLoading(false); syncForm(); });
  }

  /**
   * Ο browser μερικές φορές δεν μπορεί να διαβάσει την απάντηση του POST (redirect του Apps Script),
   * ενώ το αίτημα έχει καταχωρηθεί. Ξαναφορτώνουμε τη διαθεσιμότητα και ελέγχουμε αν
   * οι ημερομηνίες μας εμφανίζονται πλέον κατειλημμένες.
   */
  function recoverUnreadablePost(aptId, start, end) {
    return sleep(1500).then(refreshAvailability).then(function (ok) {
      if (!ok) throw new Error('unreadable');
      var found = state.bookings.some(function (b) { return b.apartmentId === aptId && b.start === start && b.end === end; });
      if (found) return { ok: true, id: null };
      throw new Error('not recorded');
    });
  }

  function onSuccess(apt, start, end, n, id) {
    form.hidden = true;
    var box = $('#bk-result');
    clear(box);
    box.appendChild(el('h3', {}, [icon('check'), 'Το αίτημά σου στάλθηκε']));
    box.appendChild(el('p', { text: 'Οι ημερομηνίες έχουν κρατηθεί προσωρινά για σένα. Ο υπεύθυνος του καταλύματος θα σε καλέσει σύντομα στο τηλέφωνο που άφησες, για να σε ενημερώσει για τις τιμές ανά ημέρα και να συνεννοηθείτε.' + (DEMO ? '' : ' Σου στείλαμε και email με τη σύνοψη.') }));
    if (DEMO) box.appendChild(el('p', { class: 'hint', text: 'Δοκιμαστική λειτουργία: δεν στάλθηκε πραγματικό αίτημα ή email.' }));
    var rows = [['Διαμέρισμα', apt.name], ['Από', L.formatDMY(start)], ['Έως (παράδοση)', L.formatDMY(end)], ['Διάρκεια', daysLabel(n)]];
    if (id && id !== 'DEMO') rows.push(['Κωδικός αιτήματος', id]);
    var dl = el('dl');
    rows.forEach(function (r) { dl.appendChild(el('dt', { text: r[0] })); dl.appendChild(el('dd', { text: r[1] })); });
    box.appendChild(dl);
    box.appendChild(el('p', { class: 'hint', text: 'Δεν γίνεται καμία πληρωμή μέσω της ιστοσελίδας.' }));
    box.appendChild(el('button', { class: 'btn btn-primary', type: 'button', 'data-close': '' }, ['Κλείσιμο']));
    box.hidden = false;
    box.focus();
    form.reset();
    $('#f-apt').value = bk.aptId;
    $('#msg-count').textContent = '0';
    bk.start = null; bk.end = null;
    refreshBookingUI();
    updateCards();
    return refreshAvailability().then(function () { if (dlg.open) refreshBookingUI(); });
  }

  function onConflict() {
    // Τα στοιχεία της φόρμας μένουν· καθαρίζει μόνο η επιλογή ημερομηνιών.
    bk.start = null; bk.end = null;
    showFormError(['Οι ημερομηνίες μόλις δεσμεύτηκαν από άλλον ενδιαφερόμενο. Διάλεξε άλλες ημερομηνίες από το ημερολόγιο.']);
    return refreshAvailability().then(function () { gotoFirstAvailableMonth(); refreshBookingUI(); });
  }

  function onServerRejected(res) {
    var code = res.code;
    if (code === 'CONFLICT') return onConflict();
    var msg = res.message || 'Το αίτημα δεν έγινε δεκτό.';
    if (code === 'RATE_LIMIT') msg = res.message || 'Έχεις ήδη στείλει αρκετά αιτήματα που περιμένουν απάντηση. Θα επικοινωνήσουμε μαζί σου σύντομα.';
    showFormError([msg, ' ', contactNote()]);
    return refreshAvailability().then(function () { if (dlg.open) refreshBookingUI(); });
  }

  /* ═══════════════ Υπόλοιπη σελίδα ═══════════════ */

  // «Ζήτησε διαθεσιμότητα» (header): ανοίγει κατευθείαν το ημερολόγιο. Το διαμέρισμα αλλάζει από το dropdown.
  document.addEventListener('click', function (e) {
    var trigger = e.target.closest('[data-open-booking]');
    if (!trigger) return;
    var wanted = trigger.getAttribute('data-apt');
    var first = (wanted && findApt(wanted) && findApt(wanted).active) ? findApt(wanted) : state.apartments.filter(function (a) { return a.active; })[0];
    if (state.loadError && !state.loaded) return;   // αφήνουμε το link να οδηγήσει στα διαμερίσματα, όπου φαίνεται το σφάλμα
    if (!first) return;
    e.preventDefault();
    var nav = $('#site-nav'); nav.classList.remove('open'); $('.nav-toggle').setAttribute('aria-expanded', 'false');
    openBooking(first.id);
  });

  /** Σύντομο μήνυμα επιβεβαίωσης στο κάτω μέρος της οθόνης. */
  var toastTimer = null;
  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2600);
  }

  function copyText(text, okMsg) {
    function fallback() {
      var ta = el('textarea', { style: 'position:fixed;opacity:0' }); ta.value = text;
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast(okMsg); } catch (e) { toast(text); }
      document.body.removeChild(ta);
    }
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(function () { toast(okMsg); }, fallback);
    else fallback();
  }

  function telHref(phone) { return 'tel:' + phone.replace(/[^\d+]/g, ''); }

  /* ── «Γιατί Solution Apartments» ── */
  function renderHighlights() {
    var box = $('#highlights');
    var items = (CFG.highlights || []).filter(function (h) { return h.text; });
    if (!items.length) { $('#why').hidden = true; return; }
    items.forEach(function (h) {
      box.appendChild(el('div', { class: 'highlight reveal' }, [
        el('span', { class: 'highlight-ico' }, [icon(h.icon)]),
        el('h3', { text: h.title }),
        el('p', { text: h.text })
      ]));
    });
  }

  /* ── Γρήγορη μετάβαση σε διαμέρισμα ── */
  function renderAptJump() {
    var nav = $('#apt-jump');
    state.apartments.forEach(function (a) {
      nav.appendChild(el('a', { href: '#apt-' + a.id, class: 'pill' }, [icon('pin'), a.areaName || a.shortName || a.name]));
    });
  }

  /* ── Πίνακας σύγκρισης ── */
  var COMPARE_ROWS = [
    ['furnished', 'Επιπλωμένο'], ['appliances', 'Ηλεκτρικές συσκευές'], ['ac', 'Κλιματισμός (A/C)'], ['wifi', 'Internet'],
    ['solar', 'Ηλιακός θερμοσίφωνας'], ['door', 'Πόρτα ασφαλείας'], ['alarm', 'Συναγερμός'], ['camera', 'Κάμερες ασφαλείας'],
    ['intercom', 'Θυροτηλεόραση'], ['transit', 'Άμεση πρόσβαση σε ΜΜΜ'], ['mountain', 'Θέα βουνό'], ['quiet', 'Ήσυχη περιοχή']
  ];
  function renderCompare() {
    var t = $('#compare-table'), apts = state.apartments;
    var has = function (a, key) { return (a.features || []).some(function (f) { return f.icon === key; }); };
    var head = el('tr', {}, [el('th', { scope: 'col' }, [el('span', { class: 'sr-only', text: 'Χαρακτηριστικό' })])]);
    apts.forEach(function (a) { head.appendChild(el('th', { scope: 'col' }, [el('a', { href: '#apt-' + a.id, text: a.shortName || a.name })])); });
    t.appendChild(el('thead', {}, [head]));
    var tb = el('tbody');
    function row(label, cells) {
      var tr = el('tr', {}, [el('th', { scope: 'row', text: label })]);
      cells.forEach(function (c) { tr.appendChild(el('td', {}, [c])); });
      tb.appendChild(tr);
    }
    row('Περιοχή', apts.map(function (a) { return a.areaName || a.area; }));
    row('Βασικά', apts.map(function (a) { return (a.facts || []).map(function (f) { return f.label; }).join(' · '); }));
    COMPARE_ROWS.forEach(function (r) {
      if (!apts.some(function (a) { return has(a, r[0]); })) return;
      row(r[1], apts.map(function (a) {
        return has(a, r[0]) ? el('span', { class: 'yes', 'aria-label': 'Ναι', text: '✓' }) : el('span', { class: 'no', 'aria-label': 'Δεν αναφέρεται', text: '—' });
      }));
    });
    row('Φωτογραφίες', apts.map(function (a) { return (a.photos && a.photos.length) ? String(a.photos.length) : 'Σύντομα'; }));
    row('', apts.map(function (a) {
      return el('button', { class: 'btn btn-primary btn-sm', type: 'button', 'data-open-booking': '', 'data-apt': a.id }, ['Διαθεσιμότητα']);
    }));
    t.appendChild(tb);
  }

  /* ── Περιοχές ── */
  function renderAreas() {
    var box = $('#area-list');
    state.apartments.forEach(function (a) {
      if (!a.areaInfo) return;
      var links = el('div', { class: 'area-links' }, [el('a', { href: '#apt-' + a.id }, ['Δες το διαμέρισμα ', icon('arrow')])]);
      if (a.mapQuery) links.appendChild(el('a', { href: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(a.mapQuery), target: '_blank', rel: 'noopener noreferrer', text: 'Άνοιγμα στον χάρτη' }));
      box.appendChild(el('article', { class: 'area reveal' }, [
        el('span', { class: 'area-ico' }, [icon('pin')]),
        el('h3', { text: a.areaName || a.area }),
        el('p', { class: 'area-apt', text: a.name }),
        el('p', { text: a.areaInfo }),
        links
      ]));
    });
  }

  /* ── Συχνές ερωτήσεις: κατηγορίες + αναζήτηση ── */
  function norm(t) { return String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
  function renderFaq() {
    var items = (CFG.faq || []).filter(function (f) { return f.a && f.a.trim(); });
    if (!items.length) return;
    var list = $('#faq-list'), catsBox = $('#faq-cats'), search = $('#faq-search');
    var cats = [];
    items.forEach(function (f) { var c = f.cat || 'Γενικά'; if (cats.indexOf(c) < 0) cats.push(c); });
    var current = null;
    var groups = cats.map(function (c) {
      var g = el('div', { class: 'faq-group' }, [el('h3', { class: 'faq-cat', text: c })]);
      g._items = [];
      items.filter(function (f) { return (f.cat || 'Γενικά') === c; }).forEach(function (f) {
        var d = el('details', {}, [el('summary', { text: f.q }), el('div', { class: 'faq-a' }, [el('p', { text: f.a })])]);
        d._text = norm(f.q + ' ' + f.a);
        g.appendChild(d); g._items.push(d);
      });
      g._cat = c;
      list.appendChild(g);
      return g;
    });
    function apply() {
      var q = norm(search.value.trim()), any = false;
      groups.forEach(function (g) {
        var visible = 0;
        g._items.forEach(function (d) {
          var ok = (!current || g._cat === current) && (!q || d._text.indexOf(q) >= 0);
          d.hidden = !ok; if (ok) visible++;
          // Κατά την αναζήτηση ανοίγουν τα αποτελέσματα· όταν σβηστεί, κλείνουν όσα άνοιξε η αναζήτηση.
          if (q && ok && !d.open) { d.open = true; d._auto = true; }
          if (!q && d._auto) { d.open = false; d._auto = false; }
        });
        g.hidden = visible === 0; if (visible) any = true;
      });
      $('#faq-empty').hidden = any;
    }
    var chips = [el('button', { type: 'button', class: 'pill', 'aria-pressed': 'true', text: 'Όλες' })].concat(cats.map(function (c) {
      return el('button', { type: 'button', class: 'pill', 'aria-pressed': 'false', text: c });
    }));
    chips.forEach(function (b, k) {
      b.addEventListener('click', function () {
        current = k === 0 ? null : cats[k - 1];
        chips.forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        apply();
      });
      catsBox.appendChild(b);
    });
    search.addEventListener('input', apply);
    $('#faq').hidden = false;

    // Δομημένα δεδομένα FAQ για τις μηχανές αναζήτησης.
    var ld = document.createElement('script');
    ld.type = 'application/ld+json';
    ld.textContent = JSON.stringify({
      '@context': 'https://schema.org', '@type': 'FAQPage',
      mainEntity: items.map(function (f) { return { '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } }; })
    });
    document.head.appendChild(ld);
  }

  /* ── Επικοινωνία (κάρτες, footer, mobile bar) ── */
  function renderContact() {
    var c = CFG.contact, box = $('#contact-list'), foot = $('#footer-contact');
    function card(ic, label, value, actions, extra) {
      box.appendChild(el('div', { class: 'contact-card reveal' }, [
        el('span', { class: 'contact-ico' }, [icon(ic)]),
        el('div', { class: 'contact-body' }, [el('p', { class: 'contact-label', text: label }), el('p', { class: 'contact-value', text: value }), extra || null]),
        el('div', { class: 'contact-actions' }, actions)
      ]));
    }
    if (c.phone) {
      card('phone', 'Τηλέφωνο', c.phone, [
        el('a', { class: 'btn btn-primary btn-sm', href: telHref(c.phone) }, ['Κλήση']),
        el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: function () { copyText(c.phone, 'Το τηλέφωνο αντιγράφηκε.'); } }, [icon('copy'), 'Αντιγραφή'])
      ], c.hours ? el('p', { class: 'contact-hours' }, [icon('clock'), c.hours]) : null);
      foot.appendChild(el('li', {}, [el('a', { href: telHref(c.phone), text: c.phone })]));
      $('#mobile-call').href = telHref(c.phone);
    } else {
      $('#mobile-call').hidden = true;
    }
    if (c.email) {
      card('mail', 'Email', c.email, [
        el('a', { class: 'btn btn-primary btn-sm', href: 'mailto:' + c.email }, ['Στείλε email']),
        el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: function () { copyText(c.email, 'Το email αντιγράφηκε.'); } }, [icon('copy'), 'Αντιγραφή'])
      ]);
      foot.appendChild(el('li', {}, [el('a', { href: 'mailto:' + c.email, text: c.email })]));
    }
    if (c.whatsapp) {
      var wa = 'https://wa.me/' + c.whatsapp.replace(/\D/g, '');
      card('chat', 'WhatsApp', '+' + c.whatsapp.replace(/\D/g, ''), [el('a', { class: 'btn btn-primary btn-sm', href: wa, target: '_blank', rel: 'noopener noreferrer' }, ['Μήνυμα'])]);
    }
    if (c.hours) foot.appendChild(el('li', { text: c.hours }));
    var fa = $('#footer-apts');
    state.apartments.forEach(function (a) { fa.appendChild(el('li', {}, [el('a', { href: '#apt-' + a.id, text: a.shortName || a.name })])); });
  }

  /** Ενεργός σύνδεσμος στο μενού ανάλογα με την ενότητα που βλέπει ο επισκέπτης. */
  function scrollSpy() {
    if (!('IntersectionObserver' in window)) return;
    var links = $$('#site-nav a[href^="#"]:not(.btn)');
    var map = {};
    links.forEach(function (a) { var sec = document.getElementById(a.getAttribute('href').slice(1)); if (sec) map[sec.id] = a; });
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        links.forEach(function (a) { a.classList.remove('active'); a.removeAttribute('aria-current'); });
        var a = map[en.target.id]; if (a) { a.classList.add('active'); a.setAttribute('aria-current', 'true'); }
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    Object.keys(map).forEach(function (id) { io.observe(document.getElementById(id)); });
  }

  function observeReveal() {
    var items = $$('.reveal');
    if (!('IntersectionObserver' in window)) { items.forEach(function (n) { n.classList.add('in'); }); return; }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } });
    }, { rootMargin: '0px 0px -8% 0px' });
    items.forEach(function (n) { io.observe(n); });
  }

  function initChrome() {
    $('#year').textContent = String(new Date().getFullYear());
    var toggle = $('.nav-toggle'), nav = $('#site-nav');
    toggle.addEventListener('click', function () {
      var open = nav.classList.toggle('open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    nav.addEventListener('click', function (e) {
      if (e.target.tagName === 'A') { nav.classList.remove('open'); toggle.setAttribute('aria-expanded', 'false'); }
    });
    var top = $('#to-top');
    var header = $('.site-header');
    window.addEventListener('scroll', function () {
      top.hidden = window.scrollY < 700;
      header.classList.toggle('scrolled', window.scrollY > 8);
    }, { passive: true });
    top.addEventListener('click', function () { window.scrollTo({ top: 0, behavior: 'smooth' }); });
    if (DEMO && window.console) console.warn('Solution Apartments: το APPS_SCRIPT_URL είναι κενό, οπότε τα αιτήματα ΔΕΝ αποστέλλονται (δοκιμαστική λειτουργία).');
  }

  /* ═══════════════ Εκκίνηση ═══════════════ */

  initChrome();
  renderHighlights();
  renderAptJump();
  renderCards();
  renderCompare();
  renderAreas();
  renderFaq();
  renderContact();
  observeReveal();
  scrollSpy();
  // Σύνδεσμος της μορφής …#book-rentis ανοίγει κατευθείαν το ημερολόγιο του διαμερίσματος.
  function openFromHash() {
    var m = /^#book-([\w-]+)$/.exec(location.hash);
    if (m && findApt(m[1]) && findApt(m[1]).active && !(state.loadError && !state.loaded) && !dlg.open) openBooking(m[1]);
  }
  window.addEventListener('hashchange', openFromHash);
  refreshAvailability().then(openFromHash);
})();
