// "Ähnliche Jobs" (2.12.2026)
//
// Wer eine Absage bekommt oder auf einer beendeten Anzeige landet, war
// bisher in einer Sackgasse: Ein Knopf "Andere Jobs ansehen" führte zur
// ganzen Liste, und dort musste man von vorn suchen. Jetzt stehen gleich
// drei passende Jobs da - auf job.html und unter "Meine Bewerbungen".
//
// Bewusst schlicht und ohne Datenbank-Umbau: Es werden die neuesten
// aktiven Anzeigen geladen (die Lese-Regel der Datenbank laesst nur
// sichtbare durch, also nichts Pausiertes oder Abgelaufenes) und hier
// nach Aehnlichkeit sortiert.

import { supabase } from './supabase.js'

// So viele Kandidaten werden geladen. Reicht fuer eine kleine Plattform;
// wird es mehr, kann die Auswahl in eine Datenbankfunktion wandern.
export const KANDIDATEN = 60

const gleich = (a, b) => Boolean(a && b) &&
  String(a).trim().toLocaleLowerCase('de') === String(b).trim().toLocaleLowerCase('de')

// Punkte: gleicher Ort 3, gleiche Kategorie 2, gleiche Arbeitszeit 1.
// Nur was mindestens im Ort ODER in der Kategorie passt, zaehlt als
// "aehnlich" - sonst waeren es einfach irgendwelche Jobs.
export function aehnlichkeit(basis, job) {
  let p = 0
  if (gleich(basis.ort, job.ort)) p += 3
  if (gleich(basis.kategorie, job.kategorie)) p += 2
  if (p && gleich(basis.arbeitszeit, job.arbeitszeit)) p += 1
  return p
}

// basis:      { id?, ort?, kategorie?, arbeitszeit? }
// kandidaten: Anzeigen aus der Datenbank
// o.ohne:     Ids, die nicht vorkommen sollen (z.B. schon beworben)
// o.alter:    Alter des Schuelers - Anzeigen mit hoeherem Mindestalter fallen weg
export function waehleAehnliche(basis, kandidaten, o = {}) {
  const anzahl = o.anzahl ?? 3
  const ohne = new Set([basis.id, ...(o.ohne || [])].filter(Boolean))
  return (kandidaten || [])
    .filter(j => j && j.id && !ohne.has(j.id) && j.aktiv !== false)
    .filter(j => o.alter == null || j.mindestalter == null || j.mindestalter <= o.alter)
    .map(j => ({ j, p: aehnlichkeit(basis, j) }))
    .filter(x => x.p > 0)
    .sort((a, b) => b.p - a.p || String(b.j.erstellt_am || '').localeCompare(String(a.j.erstellt_am || '')))
    .slice(0, anzahl)
    .map(x => x.j)
}

// Die neuesten aktiven Anzeigen. Bei einer Stoerung: leere Liste - die
// Vorschlaege sind ein Zusatz, an ihnen darf keine Seite scheitern.
export async function ladeKandidaten() {
  try {
    const { data, error } = await supabase.from('jobs').select('*')
      .eq('aktiv', true).order('erstellt_am', { ascending: false }).limit(KANDIDATEN)
    return error ? [] : (data || [])
  } catch {
    return []
  }
}
