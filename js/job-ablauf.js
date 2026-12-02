// Wann laeuft eine Anzeige ab? (2.12.2026) - siehe supabase/anzeigen-ablauf.sql
//
// Nach 60 Tagen ohne "noch aktuell" sehen Schueler eine Anzeige nicht
// mehr. Hier steht die Rechnung fuer die Anzeige im Firmen-Dashboard und
// fuer Google (validThrough). Die 60 muessen mit der Lese-Regel in der
// Datenbank uebereinstimmen - tests/anzeigen-ablauf.spec.js prueft das.
export const LAUFZEIT_TAGE = 60
export const WARNUNG_TAGE = 7
const TAG = 24 * 3600 * 1000

// Ohne `bestaetigt_am` (sollte es seit dem Einspielen nicht mehr geben)
// wird nichts behauptet: lieber keine Warnung als eine falsche.
export function ablauf(job, jetzt = Date.now()) {
  const basis = Date.parse(job?.bestaetigt_am ?? '')
  if (!Number.isFinite(basis)) return { bekannt: false, abgelaufen: false, bald: false, restTage: null, endet: null }
  const endet = basis + LAUFZEIT_TAGE * TAG
  const restTage = Math.ceil((endet - jetzt) / TAG)
  return {
    bekannt: true,
    endet: new Date(endet),
    restTage,
    abgelaufen: endet <= jetzt,
    bald: endet > jetzt && restTage <= WARNUNG_TAGE,
  }
}

export function ablaufDatumText(datum) {
  return datum ? datum.toLocaleDateString('de-DE', { day: 'numeric', month: 'long' }) : ''
}
