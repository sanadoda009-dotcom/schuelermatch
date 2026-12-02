// Die Altersregeln des Jugendarbeitsschutzes — an einer Stelle.
//
// WARUM ES DIESES MODUL GIBT (26.8.2026)
// Das Anzeigenformular bot als Mindestalter **10, 11 und 12** an, und
// geprüft wurde der Wert nirgends. Eine Firma konnte also eine Anzeige
// „ab 10 Jahren" veröffentlichen, und sie ging sofort live — auf einer
// Plattform, deren Kernversprechen der Jugendarbeitsschutz ist.
//
// Die Seite widersprach sich damit selbst. `jugendarbeitsschutz.html`
// sagt wörtlich: „Unter 13 Jahren: Arbeiten ist grundsätzlich nicht
// erlaubt." Die Startseite wirbt mit „ab 13". Nur das Formular wusste
// davon nichts.
//
// Eigenes Modul ohne Abhängigkeiten, damit die Regeln prüfbar sind und
// nicht ein zweites Mal auseinanderlaufen.
//
// RECHTSSTAND: § 5 Abs. 1 JArbSchG verbietet die Beschäftigung von
// Kindern; § 5 Abs. 3 erlaubt ab 13 leichte, kindgerechte Tätigkeiten
// mit Einwilligung der Eltern. Die Ausnahme in § 6 (Mitwirkung bei
// Veranstaltungen mit behördlicher Genehmigung) bildet diese Plattform
// bewusst NICHT ab — dafür ist sie nicht gedacht.
//
// Das ersetzt keine Rechtsberatung, sondern hält die Seite mit dem in
// Einklang, was sie selbst auf `jugendarbeitsschutz.html` erklärt.

// Unter 13 darf gar nicht gearbeitet werden — die harte Untergrenze.
export const MIN_ALTER = 13

// Nach oben offen gelassen: Ein Arbeitgeber darf einen Job auf
// Volljährige beschränken, das ist sein gutes Recht.
export const MAX_ALTER = 20

export const ALTERSOPTIONEN = Array.from(
  { length: MAX_ALTER - MIN_ALTER + 1 },
  (_, i) => MIN_ALTER + i
)

// Prüft das Mindestalter einer Anzeige.
// Gibt `{ ok: true }` oder `{ ok: false, fehler: '…' }` zurück.
// Liest eine Altersangabe. Gibt `null` zurueck, wenn gar nichts
// dasteht — WICHTIG, denn `Number('')` ist 0 und `Number.isInteger(0)`
// ist wahr. Ohne diesen Schritt bekam eine leere Auswahl die Meldung
// „unter 13 ist nicht erlaubt" statt „bitte waehle dein Alter".
function alsAlter(wert) {
  if (wert === null || wert === undefined) return null
  const t = String(wert).trim()
  if (t === '') return null
  const n = Number(t)
  return Number.isInteger(n) ? n : null
}

export function pruefeMindestalter(alter) {
  const n = alsAlter(alter)

  if (n === null)
    return { ok: false, fehler: 'Bitte gib ein Mindestalter an.' }

  if (n < MIN_ALTER)
    return {
      ok: false,
      fehler: `Unter ${MIN_ALTER} Jahren ist Arbeiten in Deutschland nicht erlaubt (§ 5 Jugendarbeitsschutzgesetz). Bitte trage mindestens ${MIN_ALTER} ein.`
    }

  if (n > MAX_ALTER)
    return { ok: false, fehler: `Bitte gib ein Mindestalter von höchstens ${MAX_ALTER} an.` }

  return { ok: true }
}

// Ein Hinweis an den Arbeitgeber, passend zum gewählten Alter.
// Kein Verbot — die meisten wissen schlicht nicht, was für 13-Jährige
// gilt, und erfahren es sonst nirgends im Ablauf.
//
// Die Texte folgen `jugendarbeitsschutz.html`, damit die Seite nicht
// zweierlei erzählt.
export function hinweisFuer(alter) {
  const n = alsAlter(alter)
  if (n === null) return null

  if (n <= 14)
    return 'Bei 13- und 14-Jährigen sind nur leichte, kindgerechte Tätigkeiten erlaubt – höchstens 2 Stunden am Tag, nicht vor der Schule und nicht nach 18 Uhr. Die Eltern müssen schriftlich einwilligen.'

  if (n <= 17)
    return 'Bei Schulpflichtigen unter 18 gelten während der Schulzeit dieselben engen Grenzen. In den Ferien sind bis zu 8 Stunden täglich möglich, höchstens 4 Wochen im Jahr.'

  return null
}

// ---------------------------------------------------------------------
// Dieselbe Grenze auf der Schülerseite.
//
// Die Registrierung bot als Alter ebenfalls **10, 11 und 12** an — auf
// einer Plattform, die überall „ab 13" sagt. Ein Zehnjähriger konnte
// sich ein Konto anlegen. Geprüft wurde der Wert weder im Browser noch
// in der Datenbank (`chk_alter_jahre` liess ab 10 zu).
//
// Der Text ist ein anderer als bei der Anzeige: Hier liest ihn ein Kind,
// nicht ein Arbeitgeber. Deshalb ohne Paragraphen und ohne Vorwurf.
export function pruefeAlter(alter) {
  const n = alsAlter(alter)

  if (n === null)
    return { ok: false, fehler: 'Bitte wähle dein Alter.' }

  if (n < MIN_ALTER)
    return {
      ok: false,
      fehler: `SchülerMatch ist ab ${MIN_ALTER} Jahren. Jünger darf man in Deutschland leider noch nicht arbeiten.`
    }

  if (n > MAX_ALTER)
    return { ok: false, fehler: 'Bitte wähle ein Alter aus der Liste.' }

  return { ok: true }
}

// Braucht diese Person die Einwilligung der Eltern?
// Art. 8 DSGVO: In Deutschland ab 16 selbst einwilligungsfähig.
export const EINWILLIGUNG_BIS = 16

export function brauchtEinwilligung(alter) {
  const n = alsAlter(alter)
  // Ohne Altersangabe im Zweifel ja — lieber einmal zu viel fragen.
  if (n === null) return true
  return n < EINWILLIGUNG_BIS
}

// ---------------------------------------------------------------------
// Passen Alter und Arbeitszeit einer Anzeige zusammen? (2.12.2026)
//
// Bisher stand nur ein allgemeiner Hinweis unter der Alterswahl. Eine
// Anzeige "ab 13, abends" oder "ab 14, Sa & So 10–16 Uhr" ging ohne ein
// Wort durch, obwohl jugendarbeitsschutz.html genau das ausschliesst.
//
// Sanads Vorgabe: WARNEN, NICHT SPERREN. Die Firma kann trotzdem
// veroeffentlichen - es gibt Ausnahmen (Ferien, Gaststaetten ab 16,
// Landwirtschaft), und die Freitext-Zeiten koennen wir nur grob lesen.
//
// Die Regeln folgen jugendarbeitsschutz.html (vereinfacht), dazu
// § 14 JArbSchG (6–20 Uhr, Gaststaetten ab 16 bis 22 Uhr) und die Liste
// erlaubter Taetigkeiten in § 2 KindArbSchV.
//
// Gibt eine Liste kurzer Saetze zurueck, leer = nichts aufgefallen.

// Kategorien, die NICHT in der Liste erlaubter Taetigkeiten fuer
// 13- und 14-Jaehrige stehen (§ 2 KindArbSchV). "Lieferung & Kurier"
// fehlt hier mit Absicht: Zeitungen austragen gehoert dazu und ist erlaubt.
export const NICHT_FUER_KINDER = ['Verkauf', 'Gastronomie', 'Büro & Organisation', 'Technik & Computer']

// Liest Uhrzeiten aus einem Freitext wie "Sa & So, 10–16 Uhr",
// "Mo–Fr 15:30-17:00", "ab 19 Uhr", "bis 21 Uhr".
// Absichtlich nur mit "Uhr" oder hh:mm - sonst wuerde "2–4 Std/Woche"
// als 2 bis 4 Uhr gelesen.
export function leseUhrzeiten(text) {
  const t = String(text || '')
  const zahl = (h, m) => Number(h) + (m ? Number(m) / 60 : 0)
  const spannen = []
  const einzeln = []
  const SPANNE = /(\d{1,2})(?:[:.](\d{2}))?\s*(?:uhr\s*)?(?:–|—|-|bis)\s*(\d{1,2})(?:[:.](\d{2}))?\s*uhr/gi
  const SPANNE_HHMM = /(\d{1,2})[:.](\d{2})\s*(?:–|—|-|bis)\s*(\d{1,2})[:.](\d{2})/g
  let rest = t
  for (const re of [SPANNE, SPANNE_HHMM]) {
    rest = rest.replace(re, (_, h1, m1, h2, m2) => {
      const von = zahl(h1, m1), bis = zahl(h2, m2)
      if (von <= 24 && bis <= 24) spannen.push({ von, bis })
      return ' '
    })
  }
  for (const m of rest.matchAll(/(\d{1,2})(?:[:.](\d{2}))?\s*uhr/gi)) {
    const h = zahl(m[1], m[2])
    if (h <= 24) einzeln.push(h)
  }
  return { spannen, einzeln }
}

// Nennt der Freitext das Wochenende? "So" allein ist ein gewoehnliches
// Wort ("so oft du willst") - deshalb nur in Verbindung wie "Sa & So".
export function nenntWochenende(text) {
  const t = String(text || '')
  return /\b(samstags?|sonntags?|wochenenden?)\b/i.test(t) ||
    /\bSa\b/.test(t) ||
    /\b(Mo|Di|Mi|Do|Fr|Sa)\.?\s*(?:&|und|\/|–|-|,|bis)\s*So\b/.test(t)
}

const uhr = h => {
  const std = Math.floor(h), min = Math.round((h - std) * 60)
  return min ? `${std}:${String(min).padStart(2, '0')} Uhr` : `${std} Uhr`
}

export function arbeitszeitWarnungen({ mindestalter, arbeitszeit, verfuegbarkeit, kategorie } = {}) {
  const alter = alsAlter(mindestalter)
  if (alter === null || alter >= 18) return []

  const kind = alter <= 14
  const { spannen, einzeln } = leseUhrzeiten(verfuegbarkeit)
  const enden = [...spannen.map(s => s.bis), ...einzeln]
  const anfaenge = [...spannen.map(s => s.von), ...einzeln]
  const spaetestens = enden.length ? Math.max(...enden) : null
  const fruehestens = anfaenge.length ? Math.min(...anfaenge) : null
  const laengste = spannen.length ? Math.max(...spannen.map(s => s.bis - s.von)) : null
  const warnungen = []

  if (kind) {
    if (arbeitszeit === 'Abends')
      warnungen.push('13- und 14-Jährige dürfen nicht nach 18 Uhr arbeiten – „Abends“ passt nicht zu diesem Mindestalter.')
    else if (spaetestens !== null && spaetestens > 18)
      warnungen.push(`In der Verfügbarkeit steht ${uhr(spaetestens)}. 13- und 14-Jährige dürfen nur bis 18 Uhr arbeiten.`)

    if (fruehestens !== null && fruehestens < 8)
      warnungen.push(`In der Verfügbarkeit steht ${uhr(fruehestens)}. 13- und 14-Jährige dürfen erst ab 8 Uhr und nicht vor der Schule arbeiten.`)

    if (arbeitszeit === 'Wochenende' || nenntWochenende(verfuegbarkeit))
      warnungen.push('13- und 14-Jährige dürfen nicht am Wochenende arbeiten.')

    if (laengste !== null && laengste > 2)
      warnungen.push('Bei 13- und 14-Jährigen sind höchstens 2 Stunden am Tag erlaubt – die angegebene Zeit ist länger.')
    else if (arbeitszeit === 'Ferienjob')
      warnungen.push('Auch in den Ferien dürfen 13- und 14-Jährige höchstens 2 Stunden am Tag arbeiten.')

    if (NICHT_FUER_KINDER.includes(kategorie))
      warnungen.push(`„${kategorie}“ gehört nicht zu den leichten Tätigkeiten, die für 13- und 14-Jährige erlaubt sind (z. B. Zeitungen austragen, Nachhilfe, Babysitten, Garten, Tiere).`)
  } else {
    if (spaetestens !== null && spaetestens > 20) {
      const gastro = kategorie === 'Gastronomie' && alter >= 16 && spaetestens <= 22
      if (!gastro)
        warnungen.push(`In der Verfügbarkeit steht ${uhr(spaetestens)}. Unter 18 ist nur bis 20 Uhr erlaubt${kategorie === 'Gastronomie' ? ' (in der Gastronomie ab 16 Jahren bis 22 Uhr)' : ''}.`)
    }
    if (fruehestens !== null && fruehestens < 6)
      warnungen.push(`In der Verfügbarkeit steht ${uhr(fruehestens)}. Unter 18 ist Arbeit erst ab 6 Uhr erlaubt.`)
    if (laengste !== null && laengste > 8)
      warnungen.push('Unter 18 sind höchstens 8 Stunden am Tag erlaubt – die angegebene Zeit ist länger.')
  }
  return warnungen
}

// ---------------------------------------------------------------------
// Geburtsdatum statt Alter (2.12.2026, supabase/geburtsdatum.sql)
//
// Das Alter blieb nach der Verifizierung fuer immer gleich - nach jedem
// Geburtstag haette der Betreiber es von Hand aendern muessen. Jetzt
// geben Schueler ihr Geburtsdatum an; die Datenbank rechnet das Alter
// daraus und zaehlt es am Geburtstag selbst hoch.
//
// Hier im Browser nur die Vorpruefung, damit Fehler sofort am Feld
// stehen. Verbindlich rechnet die Datenbank (alter_am, deutsche Zeit).

export const MAX_SCHUELER_ALTER = MAX_ALTER

// 'JJJJ-MM-TT' -> Date (lokal, 0 Uhr) oder null. Lehnt auch den 31.2. ab:
// new Date('2010-02-31') wuerde still zum 3. Maerz.
function alsDatum(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim())
  if (!m) return null
  const [j, mo, t] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const d = new Date(j, mo - 1, t)
  return d.getFullYear() === j && d.getMonth() === mo - 1 && d.getDate() === t ? d : null
}

const isoTag = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function alterAusGeburtsdatum(iso, heute = new Date()) {
  const d = alsDatum(iso)
  if (!d) return null
  let alter = heute.getFullYear() - d.getFullYear()
  if (heute.getMonth() < d.getMonth() || (heute.getMonth() === d.getMonth() && heute.getDate() < d.getDate())) alter--
  return alter
}

export function pruefeGeburtsdatum(iso, heute = new Date()) {
  if (!String(iso || '').trim()) return { ok: false, fehler: 'Bitte gib dein Geburtsdatum an.' }
  const d = alsDatum(iso)
  if (!d || d > heute) return { ok: false, fehler: 'Bitte gib ein gültiges Datum an.' }
  const alter = alterAusGeburtsdatum(iso, heute)
  if (alter < MIN_ALTER) return { ok: false, fehler: `SchülerMatch ist ab ${MIN_ALTER} Jahren. Jünger darf man in Deutschland leider noch nicht arbeiten.` }
  if (alter > MAX_SCHUELER_ALTER) return { ok: false, fehler: `SchülerMatch ist für Schüler bis ${MAX_SCHUELER_ALTER} Jahre.` }
  return { ok: true, alter }
}

// Grenzen fuer <input type="date" min max>: der Kalender bietet dann
// gar nicht erst an, was abgelehnt wuerde.
export function geburtsdatumGrenzen(heute = new Date()) {
  const max = new Date(heute.getFullYear() - MIN_ALTER, heute.getMonth(), heute.getDate())
  const min = new Date(heute.getFullYear() - MAX_SCHUELER_ALTER - 1, heute.getMonth(), heute.getDate() + 1)
  return { min: isoTag(min), max: isoTag(max) }
}

// '2010-03-12' -> '12.03.2010'
export function datumDeutsch(iso) {
  const d = alsDatum(iso)
  return d ? d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : ''
}
