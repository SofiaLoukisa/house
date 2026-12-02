# Solution Apartments

Στατικό site (GitHub Pages) για ενοικίαση 3 διαμερισμάτων, με αιτήματα μέσω Google Sheet + Apps Script. Ο επισκέπτης διαλέγει ελεύθερα ημερομηνία έναρξης και λήξης (όσες ημέρες θέλει). Η τιμή που εμφανίζεται είναι η τιμή ανά μήνα.
Οδηγίες για τον ιδιοκτήτη (μη τεχνικές): [ΟΔΗΓΙΕΣ.md](ΟΔΗΓΙΕΣ.md).

## Δομή

| Αρχείο | Ρόλος |
|---|---|
| `index.html`, `css/style.css` | σελίδα και στυλ (vanilla, χωρίς build) |
| `js/config.js` | **όλες** οι ρυθμίσεις και το περιεχόμενο (διαμερίσματα, φωτογραφίες, FAQ, επικοινωνία, URL του API) |
| `js/booking-logic.js` | καθαρές συναρτήσεις ημερομηνιών/διαθεσιμότητας (χωρίς DOM) |
| `js/app.js` | UI: κάρτες, gallery, lightbox, ημερολόγιο, φόρμα, demo mode |
| `apps-script/Code.gs` | backend (Google Apps Script, container-bound στο Sheet) |
| `apps-script/appsscript.json` | προαιρετικό manifest (ζώνη ώρας, Web app) |
| `tools/optimize_images.py` | προαιρετική βελτιστοποίηση φωτογραφιών → `assets/web/` (χρειάζεται Pillow) |
| `tests/` | tests με `node:test`, χωρίς εξωτερικά πακέτα |

## Τοπικό preview

```sh
python3 -m http.server 8000   # και άνοιξε http://localhost:8000
```

Όσο το `APPS_SCRIPT_URL` στο `js/config.js` είναι κενό, το site τρέχει σε **δοκιμαστική λειτουργία (demo)**: δοκιμαστικά δεδομένα και τιμές, τίποτα δεν στέλνεται και δεν εμφανίζεται κανένα banner (μόνο προειδοποίηση στην κονσόλα). Μην ανεβάσεις το site σε παραγωγή χωρίς URL.

## Tests

```sh
node --test tests/*.test.js
```

Καλύπτουν την αριθμητική ημερομηνιών (`addMonths` με clamp, ημιανοιχτά διαστήματα, ζώνη Europe/Athens), τη διαθεσιμότητα, την ταύτιση του κοινού κώδικα μεταξύ `booking-logic.js` και `Code.gs`, τη λογική ειδοποιήσεων και ολόκληρη τη ροή του backend σε sandbox (`vm`) με mock των υπηρεσιών Google (`tests/helpers/gas-mock.js`).

## Σχεδιαστικές αποφάσεις

- **Ημερομηνίες:** μόνο ISO strings `YYYY-MM-DD` και αριθμητική `Date.UTC`. Τα διαστήματα είναι ημιανοιχτά `[έναρξη, λήξη)`: η ημέρα λήξης είναι ημέρα παράδοσης. Το «σήμερα» υπολογίζεται στη ζώνη Europe/Athens.
- **Κοινός κώδικας:** οι συναρτήσεις ανάμεσα στα σημάδια `ΚΟΙΝΟΣ ΚΩΔΙΚΑΣ` είναι αυτούσιες στο `js/booking-logic.js` και στο `apps-script/Code.gs`. Το `tests/sync.test.js` αποτυγχάνει αν αποκλίνουν.
- **API:** `GET ?action=availability` επιστρέφει μόνο τιμές και μπλοκαρισμένες ημερομηνίες (κανένα προσωπικό στοιχείο). Το `POST` στέλνει JSON ως `text/plain` χωρίς custom headers, ώστε να αποφεύγεται το CORS preflight που το Apps Script δεν υποστηρίζει. Ο server ξαναϋπολογίζει τη λήξη και παίρνει την τιμή από το Sheet, ποτέ από τον client.
- **Μη αναγνώσιμη απάντηση POST:** λόγω των redirects του Apps Script, ο browser μερικές φορές δεν μπορεί να διαβάσει την απάντηση ενώ το αίτημα έχει καταχωρηθεί. Ο client τότε ξαναφορτώνει τη διαθεσιμότητα και θεωρεί επιτυχία αν οι ημερομηνίες του εμφανίζονται κατειλημμένες (δοκιμασμένο με mock API στον browser).
- **Αποφάσεις από email:** σύνδεσμοι με HMAC token (`id|action`, μυστικό στα Script Properties) και σελίδα επιβεβαίωσης σε δύο βήματα (GET δείχνει φόρμα, POST εκτελεί).
- **Ειδοποιήσεις:** idempotent (στήλη «Τελευταία ειδοποίηση» ενημερώνεται μόνο μετά από επιτυχή αποστολή), κάτω από `LockService`.
- **Ασφάλεια:** κανένα secret στο frontend· τα δεδομένα στο DOM μπαίνουν με `textContent`· στο Sheet γίνεται sanitize για formula injection και στα HTML emails escape.
