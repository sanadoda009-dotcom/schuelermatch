// Admin-Bereich: Schüler-Verifizierungen prüfen und freischalten.
// Zugriff nur für Profile mit ist_admin = true (per RLS zusätzlich in der DB abgesichert).
//
// FEHLERMELDUNGEN SIND HIER ABSICHTLICH ROH.
// Überall sonst laufen sie durch `verstaendlich()` aus js/zustand.js, damit
// ein 14-Jähriger keinen englischen Datenbanktext vorgesetzt bekommt. Hier
// sitzt aber der Betreiber - die einzige Person, die mit „new row violates
// row-level security policy" etwas anfangen kann. Ein freundliches „hat
// gerade nicht geklappt" würde die Fehlersuche unmöglich machen.
// Das ist eine Entscheidung, kein Versehen.

import { supabase } from './supabase.js'
import { requireAuth, logout } from './session.js'
import { toast } from './toast.js'
import { sichereMediaUrl } from './sicher.js'
import { datumDeutsch } from './jugendschutz.js'

// profil_id -> 'JJJJ-MM-TT' (2.12.2026, siehe ladeSchueler)
let geburtsdaten = new Map()
import { istPdf } from './dokument-pfad.js'
import { hinweiseZu } from './firmen-pruefung.js'
import { zweiterFaktor } from './admin-mfa.js'

let profile
let alleSchueler = []
let filter = 'offen'
let alleFirmen = []
let firmaFilter = 'neu'
let alleMeldungen = []
// Die Statistik kommt aus der Datenbank, die Zahl der wartenden
// Verifizierungen aus der Schuelerliste. Beide werden nebenlaeufig geladen,
// deshalb wird gemerkt statt sofort gezeichnet - wer zuerst da ist,
// zeichnet, der zweite zeichnet nach.
let statistik = null
let meldungFilter = 'offen'

const DOKUMENTE = [
  { spalte: 'schuelerausweis_url', label: 'Schülerausweis' },
  { spalte: 'schulbestaetigung_url', label: 'Schulbestätigung' }
]

async function init() {
  profile = await requireAuth()
  if (!profile) return

  if (!profile.ist_admin) {
    document.querySelector('main').innerHTML =
      '<div class="empty-state"><p>Dieser Bereich ist nur für Administratoren.</p></div>'
    return
  }

  // Ohne zweiten Faktor gibt die Datenbank keine Admin-Rechte heraus
  // (supabase/admin-zwei-faktor.sql) - erst den Code, dann alles andere.
  if (!(await zweiterFaktor(document.querySelector('main')))) return

  document.getElementById('logout-btn').addEventListener('click', logout)
  document.getElementById('dok-close').addEventListener('click', schliesseDok)
  document.getElementById('dok-overlay').addEventListener('click', e => {
    if (e.target.id === 'dok-overlay') schliesseDok()
  })
  document.querySelectorAll('#admin-filter .pill').forEach(p => {
    p.addEventListener('click', () => {
      filter = p.dataset.af
      document.querySelectorAll('#admin-filter .pill').forEach(x => x.classList.toggle('active', x.dataset.af === filter))
      render()
    })
  })

  // Reiter-Umschaltung Schüler / Firmen
  document.querySelectorAll('.admin-tab').forEach(t => {
    t.addEventListener('click', () => {
      document.querySelectorAll('.admin-tab').forEach(x => x.classList.toggle('active', x === t))
      document.querySelectorAll('.admin-panel').forEach(p => {
        p.classList.toggle('active', p.id === 'panel-' + t.dataset.tab)
      })
    })
  })
  document.querySelectorAll('#firma-filter .pill').forEach(p => {
    p.addEventListener('click', () => {
      firmaFilter = p.dataset.ff
      document.querySelectorAll('#firma-filter .pill').forEach(x => x.classList.toggle('active', x.dataset.ff === firmaFilter))
      renderFirmen()
    })
  })

  document.querySelectorAll('#meldung-filter .pill').forEach(p => {
    p.addEventListener('click', () => {
      meldungFilter = p.dataset.mf
      document.querySelectorAll('#meldung-filter .pill').forEach(x => x.classList.toggle('active', x.dataset.mf === meldungFilter))
      renderMeldungen()
    })
  })

  await Promise.all([ladeSchueler(), ladeFirmen(), ladeMeldungen(), ladeStatistik()])
}

async function ladeSchueler() {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, name, email, alter_jahre, ort, schule, klasse, verifiziert, schuelerausweis_url, schulbestaetigung_url, erstellt_am')
    .eq('role', 'schueler')
    .order('erstellt_am', { ascending: false })

  if (error) {
    document.getElementById('admin-liste').innerHTML =
      `<div class="empty-state"><p>Konnte nicht laden: ${escapeHtml(error.message)}</p></div>`
    return
  }
  alleSchueler = data || []
  // Geburtsdatum (2.12.2026, supabase/geburtsdatum.sql): eigene Tabelle,
  // nur Betreiber und Schueler selbst lesen sie. Beim Freischalten mit dem
  // Ausweis vergleichen - dort steht das Datum, nicht das Alter.
  // Klappt das Laden nicht, fehlt nur diese Zeile.
  geburtsdaten = new Map()
  try {
    const { data: geb } = await supabase.from('geburtsdaten').select('profil_id, geburtsdatum')
    for (const g of geb || []) geburtsdaten.set(g.profil_id, g.geburtsdatum)
  } catch { /* ohne Datum weiter */ }
  render()
}


function hatDokument(s) {
  return Boolean(s.schuelerausweis_url || s.schulbestaetigung_url)
}

// "Zu prüfen" = Dokument liegt vor, aber noch nicht freigeschaltet
function istOffen(s) {
  return hatDokument(s) && !s.verifiziert
}

// Verifiziert UND das Dokument liegt noch da (5.9.2026).
//
// Die Freischalt-Mail sagt dem Schüler: „Dein hochgeladenes Dokument
// haben wir nach der Prüfung direkt wieder gelöscht." Wer hier
// freischaltet, hält das auch — `entscheide()` löscht die Dateien zuerst
// und bricht ab, wenn das misslingt.
//
// Die Mail verschickt aber ein TRIGGER auf `profiles`, kein Knopf. Wird
// `verifiziert` an dieser Oberfläche vorbei gesetzt (SQL-Editor,
// Supabase-Dashboard), geht die Zusage trotzdem raus und das Dokument
// bleibt liegen. Am 5.9.2026 waren das zwei Konten mit Dateien vom Juli.
//
// `supabase/ausweis-weg-bei-freigabe.sql` schließt das in der Datenbank.
// Hier steht es trotzdem sichtbar — für die Fälle, die vorher entstanden
// sind, und als Kontrolle, dass es nicht wieder vorkommt.
function dokumentUebrig(s) {
  return hatDokument(s) && s.verifiziert
}

function render() {
  const offen = alleSchueler.filter(istOffen).length
  const verifiziert = alleSchueler.filter(s => s.verifiziert).length

  // Die Statistik zeigt die wartenden Verifizierungen mit an. War sie
  // schon fertig, bevor die Schuelerliste ankam, muss sie nachziehen -
  // sonst staende dort dauerhaft eine leere Warteschlange.
  if (statistik) renderStatistik()

  const uebrig = alleSchueler.filter(dokumentUebrig).length

  document.getElementById('admin-stats').innerHTML = `
    <div class="stat-box"><b>${offen}</b><span>Zu prüfen</span></div>
    <div class="stat-box"><b>${verifiziert}</b><span>Verifiziert</span></div>
    <div class="stat-box"><b>${alleSchueler.length}</b><span>Schüler gesamt</span></div>
    ${uebrig ? `<div class="stat-box stat-box--warnung" id="dok-uebrig"><b>${uebrig}</b><span>Ausweis liegt noch da</span></div>` : ''}`

  const hinweis = document.getElementById('admin-dok-hinweis')
  if (hinweis) {
    hinweis.hidden = !uebrig
    hinweis.textContent = uebrig
      ? `${uebrig} verifizierte${uebrig === 1 ? 'r Schüler hat' : ' Schüler haben'} noch ein `
        + 'Ausweisdokument in der Ablage. Die Freischalt-Mail sagt, es sei gelöscht — '
        + 'das stimmt dann nicht. Konto zurückziehen und neu freischalten räumt es weg.'
      : ''
  }

  let liste = alleSchueler
  if (filter === 'offen') liste = alleSchueler.filter(istOffen)
  else if (filter === 'verifiziert') liste = alleSchueler.filter(s => s.verifiziert)

  const box = document.getElementById('admin-liste')
  if (!liste.length) {
    box.innerHTML = `
      <div class="empty-state">
        <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M24 6l14 6v10c0 9-6 16-14 19-8-3-14-10-14-19V12l14-6z"/><path d="M18 24l4 4 8-8" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <p>${filter === 'offen' ? 'Nichts zu prüfen – alles erledigt! 🎉' : 'Keine Einträge.'}</p>
      </div>`
    return
  }

  box.innerHTML = liste.map(s => karte(s)).join('')

  box.querySelectorAll('[data-dok]').forEach(btn =>
    btn.addEventListener('click', () => zeigeDokument(btn.dataset.dok, btn.dataset.spalte, btn.dataset.name)))
  box.querySelectorAll('[data-frei]').forEach(btn =>
    btn.addEventListener('click', () => entscheide(btn.dataset.frei, true, btn)))
  box.querySelectorAll('[data-ablehnen]').forEach(btn =>
    btn.addEventListener('click', () => entscheide(btn.dataset.ablehnen, false, btn)))
  box.querySelectorAll('[data-zurueckziehen]').forEach(btn =>
    btn.addEventListener('click', () => zurueckziehen(btn.dataset.zurueckziehen, btn)))
}

function karte(s) {
  const dokButtons = DOKUMENTE
    .filter(d => s[d.spalte])
    .map(d => `<button type="button" class="btn btn-dark admin-dok-btn" data-dok="${escapeHtml(s[d.spalte])}" data-spalte="${d.spalte}" data-name="${escapeHtml(s.name || '')}">📄 ${d.label} ansehen</button>`)
    .join('')

  const status = s.verifiziert
    ? '<span class="admin-status admin-status--ok">✓ Verifiziert</span>'
    : hatDokument(s)
      ? '<span class="admin-status admin-status--warten">⏳ Wartet auf Prüfung</span>'
      : '<span class="admin-status admin-status--keins">Kein Dokument hochgeladen</span>'

  const aktionen = s.verifiziert
    ? `<button type="button" class="btn btn-outline" style="color:var(--coral);" data-zurueckziehen="${s.id}">Verifizierung zurückziehen</button>`
    : hatDokument(s)
      ? `<button type="button" class="btn btn-green" data-frei="${s.id}">✓ Freischalten</button>
         <button type="button" class="btn btn-outline" style="color:var(--coral);" data-ablehnen="${s.id}">Ablehnen</button>`
      : ''

  return `
    <div class="admin-karte">
      <div class="admin-karte-kopf">
        <div>
          <b>${escapeHtml(s.name || 'Ohne Namen')}</b>
          <span class="admin-meta">${s.alter_jahre ? s.alter_jahre + ' Jahre' : 'Alter unbekannt'}${s.ort ? ' · ' + escapeHtml(s.ort) : ''}</span>
        </div>
        ${status}
      </div>
      <div class="admin-details">
        <div><span>Schule</span><b>${escapeHtml(s.schule || '—')}</b></div>
        <div><span>Klasse</span><b>${escapeHtml(s.klasse || '—')}</b></div>
        <div><span>E-Mail</span><b>${escapeHtml(s.email || '—')}</b></div>
        <div><span>Geburtsdatum</span><b>${geburtsdaten.has(s.id) ? escapeHtml(datumDeutsch(geburtsdaten.get(s.id))) : 'noch nicht eingetragen'}</b></div>
      </div>
      ${dokButtons ? `<div class="admin-dok-zeile">${dokButtons}</div>` : ''}
      ${aktionen ? `<div class="admin-aktionen">${aktionen}</div>` : ''}
    </div>`
}

/* ---------- Dokument ansehen ---------- */

async function zeigeDokument(pfad, spalte, name) {
  const inhalt = document.getElementById('dok-inhalt')
  document.getElementById('dok-titel').textContent =
    (spalte === 'gewerbe_url' ? 'Gewerbenachweis' : DOKUMENTE.find(d => d.spalte === spalte)?.label || 'Dokument') + ' – ' + name
  inhalt.innerHTML = '<p style="padding:30px; text-align:center; color:var(--ink-soft);">Wird geladen…</p>'
  document.getElementById('dok-overlay').classList.add('open')

  const { data, error } = await supabase.storage.from('verifizierung').createSignedUrl(pfad, 120)
  if (error || !data?.signedUrl) {
    inhalt.innerHTML = `<p style="padding:30px; text-align:center; color:var(--coral);">Konnte nicht geladen werden: ${escapeHtml(error?.message || 'unbekannt')}</p>`
    return
  }

  // istPdf steht in js/dokument-pfad.js, damit Upload und Anzeige
  // dieselbe Vorstellung davon haben, was ein Pfad bedeutet.
  const zeigeAlsPdf = istPdf(pfad)
  const quelle = sichereMediaUrl(data.signedUrl)
  inhalt.innerHTML = zeigeAlsPdf
    ? `<iframe src="${quelle}" class="dok-frame" title="Dokument"></iframe>`
    : `<img src="${quelle}" class="dok-bild" alt="Verifizierungs-Dokument">`
}

function schliesseDok() {
  document.getElementById('dok-overlay').classList.remove('open')
  document.getElementById('dok-inhalt').innerHTML = ''
}

/* ---------- Entscheiden ---------- */

// Nach der Entscheidung werden die Dokumente gelöscht (Datensparsamkeit):
// Wir brauchen den Ausweis nur zur Prüfung, nicht dauerhaft.
async function entscheide(id, freischalten, btn) {
  const s = alleSchueler.find(x => x.id === id)
  if (!s) return

  // Zwei-Klick-Bestätigung beim Ablehnen (löscht das Dokument)
  if (!freischalten && btn.dataset.confirm !== '1') {
    btn.dataset.confirm = '1'
    btn.textContent = 'Wirklich ablehnen?'
    btn.classList.add('btn-confirm')
    toast('Nochmal klicken – das Dokument wird dabei gelöscht', 'info')
    clearTimeout(btn._t)
    btn._t = setTimeout(() => {
      btn.dataset.confirm = '0'; btn.textContent = 'Ablehnen'; btn.classList.remove('btn-confirm')
    }, 4000)
    return
  }
  clearTimeout(btn._t)

  btn.disabled = true
  btn.textContent = freischalten ? 'Wird freigeschaltet…' : 'Wird abgelehnt…'

  const pfade = DOKUMENTE.map(d => s[d.spalte]).filter(Boolean)
  if (pfade.length) {
    const { error: delErr } = await supabase.storage.from('verifizierung').remove(pfade)
    if (delErr) {
      toast('Dokument konnte nicht gelöscht werden: ' + delErr.message, 'fehler')
      btn.disabled = false
      btn.textContent = freischalten ? '✓ Freischalten' : 'Ablehnen'
      return
    }
  }

  const { error } = await supabase.from('profiles').update({
    verifiziert: freischalten,
    schuelerausweis_url: null,
    schulbestaetigung_url: null
  }).eq('id', id)

  if (error) {
    toast('Fehler: ' + error.message, 'fehler')
    btn.disabled = false
    btn.textContent = freischalten ? '✓ Freischalten' : 'Ablehnen'
    return
  }

  toast(freischalten
    ? `${s.name || 'Schüler'} ist jetzt verifiziert ✓`
    : `${s.name || 'Schüler'} abgelehnt – Dokument gelöscht, er kann neu hochladen`)
  await ladeSchueler()
}

async function zurueckziehen(id, btn) {
  if (btn.dataset.confirm !== '1') {
    btn.dataset.confirm = '1'
    btn.textContent = 'Wirklich zurückziehen?'
    btn.classList.add('btn-confirm')
    clearTimeout(btn._t)
    btn._t = setTimeout(() => {
      btn.dataset.confirm = '0'; btn.textContent = 'Verifizierung zurückziehen'; btn.classList.remove('btn-confirm')
    }, 4000)
    return
  }
  clearTimeout(btn._t)
  btn.disabled = true

  const { error } = await supabase.from('profiles').update({ verifiziert: false }).eq('id', id)
  if (error) {
    toast('Fehler: ' + error.message, 'fehler')
    btn.disabled = false
    return
  }
  toast('Verifizierung zurückgezogen')
  await ladeSchueler()
}

/* ============================================================
   FIRMEN-FREIGABE
   ============================================================ */

async function ladeFirmen() {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, name, email, ort, firma_status, erstellt_am, gewerbe_url, gewerbe_geprueft')
    .eq('role', 'firma')
    .order('erstellt_am', { ascending: false })

  if (error) {
    document.getElementById('firma-liste').innerHTML =
      `<div class="empty-state"><p>Konnte nicht laden: ${escapeHtml(error.message)}</p></div>`
    return
  }
  alleFirmen = data || []

  // Job-Anzahl pro Firma dazuladen (ein Query, dann zählen)
  const ids = alleFirmen.map(f => f.id)
  if (ids.length) {
    const { data: jobs } = await supabase.from('jobs').select('id, firma_id, titel, aktiv').in('firma_id', ids)
    const proFirma = {}
    ;(jobs || []).forEach(j => { (proFirma[j.firma_id] ||= []).push(j) })
    alleFirmen.forEach(f => { f.jobs = proFirma[f.id] || [] })
  }
  renderFirmen()
}

function renderFirmen() {
  const neu = alleFirmen.filter(f => f.firma_status === 'neu').length
  const nachweise = alleFirmen.filter(wartetNachweis).length
  document.getElementById('firma-stats').innerHTML = `
    <div class="stat-box"><b>${neu}</b><span>Zu prüfen</span></div>
    <div class="stat-box"><b>${alleFirmen.filter(f => f.firma_status === 'freigegeben').length}</b><span>Freigegeben</span></div>
    <div class="stat-box"><b>${alleFirmen.length}</b><span>Firmen gesamt</span></div>`

  // Badges an den Reitern
  const bs = document.getElementById('tab-badge-firmen')
  if (bs) bs.textContent = neu + nachweise > 0 ? neu + nachweise : ''
  const bn = document.getElementById('badge-nachweis')
  if (bn) bn.textContent = nachweise > 0 ? nachweise : ''

  let liste = alleFirmen
  if (firmaFilter === 'nachweis') liste = alleFirmen.filter(wartetNachweis)
  else if (firmaFilter !== 'alle') liste = alleFirmen.filter(f => f.firma_status === firmaFilter)

  const box = document.getElementById('firma-liste')
  if (!liste.length) {
    box.innerHTML = `<div class="empty-state"><p>${firmaFilter === 'neu' ? 'Keine neuen Firmen zu prüfen 🎉'
      : firmaFilter === 'nachweis' ? 'Kein Gewerbenachweis wartet 🎉' : 'Keine Einträge.'}</p></div>`
    return
  }

  box.innerHTML = liste.map(f => firmaKarte(f)).join('')
  box.querySelectorAll('[data-frei-firma]').forEach(b => b.addEventListener('click', () => setzeFirmaStatus(b.dataset.freiFirma, 'freigegeben', b)))
  box.querySelectorAll('[data-sperr-firma]').forEach(b => b.addEventListener('click', () => setzeFirmaStatus(b.dataset.sperrFirma, 'gesperrt', b)))
  box.querySelectorAll('[data-dok]').forEach(b => b.addEventListener('click', () => zeigeDokument(b.dataset.dok, b.dataset.spalte, b.dataset.name)))
  box.querySelectorAll('[data-gewerbe-ok]').forEach(b => b.addEventListener('click', () => entscheideGewerbe(b.dataset.gewerbeOk, 'ok', b)))
  box.querySelectorAll('[data-gewerbe-nein]').forEach(b => b.addEventListener('click', () => entscheideGewerbe(b.dataset.gewerbeNein, 'nein', b)))
  box.querySelectorAll('[data-gewerbe-weg]').forEach(b => b.addEventListener('click', () => entscheideGewerbe(b.dataset.gewerbeWeg, 'weg', b)))
}

// Ein Gewerbenachweis liegt vor und ist noch nicht entschieden.
function wartetNachweis(f) {
  return !!f.gewerbe_url && !f.gewerbe_geprueft
}

// Abzeichen "Gewerbe nachgewiesen" (22.11.2026, supabase/gewerbe-nachweis.sql).
// Wie beim Schuelerausweis: Erst wird die Datei geloescht, dann entschieden
// - die Datenbank vergibt das Abzeichen nicht, solange der Nachweis noch
// in der Ablage liegt.
async function entscheideGewerbe(id, art, btn) {
  const f = alleFirmen.find(x => x.id === id)
  if (!f) return
  if (art !== 'ok' && btn.dataset.confirm !== '1') {
    btn.dataset.confirm = '1'
    btn.dataset.orig = btn.textContent
    btn.textContent = art === 'nein' ? 'Wirklich ablehnen?' : 'Wirklich entziehen?'
    btn.classList.add('btn-confirm')
    clearTimeout(btn._t)
    btn._t = setTimeout(() => { btn.dataset.confirm = '0'; btn.textContent = btn.dataset.orig; btn.classList.remove('btn-confirm') }, 4000)
    return
  }
  clearTimeout(btn._t)
  btn.disabled = true

  if (art !== 'weg' && f.gewerbe_url) {
    const { error: delErr } = await supabase.storage.from('verifizierung').remove([f.gewerbe_url])
    if (delErr) {
      toast('Nachweis konnte nicht gelöscht werden: ' + delErr.message, 'fehler')
      btn.disabled = false
      return
    }
  }
  const aenderung = art === 'ok'
    ? { gewerbe_geprueft: true, gewerbe_url: null }
    : art === 'nein'
      ? { gewerbe_url: null }
      : { gewerbe_geprueft: false }
  const { error } = await supabase.from('profiles').update(aenderung).eq('id', id)
  if (error) {
    toast('Fehler: ' + error.message, 'fehler')
    btn.disabled = false
    return
  }
  toast(art === 'ok'
    ? `${f.name || 'Firma'}: Abzeichen vergeben, Nachweis gelöscht`
    : art === 'nein'
      ? `${f.name || 'Firma'}: Nachweis abgelehnt und gelöscht – die Firma kann einen neuen hochladen`
      : `${f.name || 'Firma'}: Abzeichen entzogen`)
  await ladeFirmen()
}

function firmaKarte(f) {
  const jobs = f.jobs || []
  const status = f.firma_status === 'freigegeben'
    ? '<span class="admin-status admin-status--ok">✓ Freigegeben</span>'
    : f.firma_status === 'gesperrt'
      ? '<span class="admin-status admin-status--keins">Gesperrt</span>'
      : '<span class="admin-status admin-status--warten">⏳ Zu prüfen</span>'

  // Anhaltspunkte zur Firma. Die Seite verspricht den Arbeitgebern
  // "Wir pruefen von Hand, dass ein echtes Unternehmen dahintersteckt" -
  // dafuer standen bisher nur Name, Ort und E-Mail zur Verfuegung.
  // Entschieden wird hier nichts, es ist eine Lesehilfe.
  const hinweise = f.firma_status === 'neu' ? hinweiseZu(f) : []
  const hinweisListe = hinweise.length
    ? `<ul class="pruef-hinweise">${hinweise.map(h =>
        `<li class="pruef-hinweis pruef-hinweis--${h.art}">${escapeHtml(h.text)}</li>`).join('')}</ul>`
    : ''

  const jobListe = jobs.length
    ? `<div class="admin-details" style="grid-template-columns:1fr;">
         ${jobs.map(j => `<div><span>Job</span><b>${escapeHtml(j.titel || 'Ohne Titel')}${j.aktiv ? '' : ' (pausiert)'}</b></div>`).join('')}
       </div>`
    : `<p class="admin-meta" style="margin-top:12px;">Noch keine Jobs angelegt.</p>`

  let aktionen = ''
  if (f.firma_status === 'neu') {
    aktionen = `<button type="button" class="btn btn-green" data-frei-firma="${f.id}">✓ Firma freigeben</button>
                <button type="button" class="btn btn-outline" style="color:var(--coral);" data-sperr-firma="${f.id}">Sperren</button>`
  } else if (f.firma_status === 'freigegeben') {
    aktionen = `<button type="button" class="btn btn-outline" style="color:var(--coral);" data-sperr-firma="${f.id}">Sperren</button>`
  } else {
    aktionen = `<button type="button" class="btn btn-green" data-frei-firma="${f.id}">✓ Wieder freigeben</button>`
  }

  // Gewerbenachweis (22.11.2026)
  let gewerbe = ''
  if (f.gewerbe_geprueft) {
    gewerbe = `<div class="admin-gewerbe"><span class="firma-marke">✓ Gewerbe nachgewiesen</span>
      <button type="button" class="btn btn-outline" style="color:var(--coral);" data-gewerbe-weg="${f.id}">Abzeichen entziehen</button></div>`
  } else if (f.gewerbe_url) {
    gewerbe = `<div class="admin-gewerbe">
      <button type="button" class="btn btn-dark admin-dok-btn" data-dok="${escapeHtml(f.gewerbe_url)}" data-spalte="gewerbe_url" data-name="${escapeHtml(f.name || '')}">📄 Gewerbenachweis ansehen</button>
      <button type="button" class="btn btn-green" data-gewerbe-ok="${f.id}">✓ Gewerbe bestätigen</button>
      <button type="button" class="btn btn-outline" style="color:var(--coral);" data-gewerbe-nein="${f.id}">Nachweis ablehnen</button></div>`
  }

  return `
    <div class="admin-karte">
      <div class="admin-karte-kopf">
        <div>
          <b>${escapeHtml(f.name || 'Ohne Namen')}</b>
          <span class="admin-meta">${f.ort ? escapeHtml(f.ort) : 'Ort unbekannt'} · ${escapeHtml(f.email || '')}</span>
        </div>
        ${status}
      </div>
      ${hinweisListe}
      ${jobListe}
      ${gewerbe}
      <div class="admin-aktionen">${aktionen}</div>
    </div>`
}

async function setzeFirmaStatus(id, neuerStatus, btn) {
  // Sperren mit Zwei-Klick-Bestätigung
  if (neuerStatus === 'gesperrt' && btn.dataset.confirm !== '1') {
    btn.dataset.confirm = '1'
    btn.dataset.orig = btn.textContent
    btn.textContent = 'Wirklich sperren?'
    btn.classList.add('btn-confirm')
    clearTimeout(btn._t)
    btn._t = setTimeout(() => { btn.dataset.confirm = '0'; btn.textContent = btn.dataset.orig; btn.classList.remove('btn-confirm') }, 4000)
    return
  }
  clearTimeout(btn._t)
  btn.disabled = true

  const f = alleFirmen.find(x => x.id === id)
  const { error } = await supabase.from('profiles').update({ firma_status: neuerStatus }).eq('id', id)
  if (error) {
    toast('Fehler: ' + error.message, 'fehler')
    btn.disabled = false
    return
  }
  toast(neuerStatus === 'freigegeben'
    ? `${f?.name || 'Firma'} freigegeben – Jobs sind jetzt sichtbar, E-Mail geht raus`
    : `${f?.name || 'Firma'} gesperrt – Jobs nicht mehr sichtbar`)
  await ladeFirmen()
}


/* ---------- MELDUNGEN ---------- */

const GRUND_LABEL = {
  unangemessen:  'Unangemessener Inhalt',
  betrug:        'Betrug / Abzocke',
  kontaktdaten:  'Kontakt außerhalb der Plattform',
  unrealistisch: 'Unrealistisches Angebot',
  sonstiges:     'Sonstiges'
}
const STATUS_LABEL = { offen: 'Offen', geprueft: 'In Prüfung', erledigt: 'Erledigt' }

async function ladeMeldungen() {
  // melder + gemeldete Person mitladen (Admin darf Profile lesen).
  // Der gemeldete Inhalt steckt als "zitat" in der Meldung selbst -> kein
  // Zugriff auf fremde Chats nötig.
  const { data, error } = await supabase
    .from('meldungen')
    .select('*, melder:melder_id(name, email), gemeldet:gemeldet_user_id(name, email, role)')
    .order('erstellt_am', { ascending: false })

  if (error) {
    document.getElementById('meldung-liste').innerHTML =
      `<div class="empty-state"><p>Konnte nicht laden: ${escapeHtml(error.message)}</p></div>`
    return
  }
  alleMeldungen = data || []
  renderMeldungen()
}

function renderMeldungen() {
  const offen = alleMeldungen.filter(m => m.status === 'offen').length
  const erledigt = alleMeldungen.filter(m => m.status === 'erledigt').length

  document.getElementById('meldung-stats').innerHTML = `
    <div class="stat-box"><b>${offen}</b><span>Offen</span></div>
    <div class="stat-box"><b>${erledigt}</b><span>Erledigt</span></div>
    <div class="stat-box"><b>${alleMeldungen.length}</b><span>Gesamt</span></div>`

  // Badge am Reiter zeigt offene Meldungen
  const badge = document.getElementById('tab-badge-meldungen')
  if (badge) badge.textContent = offen > 0 ? offen : ''

  const liste = meldungFilter === 'alle'
    ? alleMeldungen
    : alleMeldungen.filter(m => m.status === meldungFilter)

  const box = document.getElementById('meldung-liste')
  if (!liste.length) {
    box.innerHTML = `
      <div class="empty-state">
        <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M24 6l18 30H6L24 6z" stroke-linejoin="round"/><path d="M24 18v10M24 32h.01" stroke-linecap="round"/></svg>
        <p>${meldungFilter === 'offen' ? 'Keine offenen Meldungen – alles ruhig. 🎉' : 'Keine Meldungen in dieser Ansicht.'}</p>
      </div>`
    return
  }

  box.innerHTML = liste.map(m => meldungKarte(m)).join('')

  box.querySelectorAll('[data-mstatus]').forEach(btn => {
    btn.addEventListener('click', () => setzeMeldungStatus(btn.dataset.mid, btn.dataset.mstatus, btn))
  })
}

function meldungKarte(m) {
  const datum = m.erstellt_am
    ? new Date(m.erstellt_am).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })
    : ''
  const zielLabel = m.typ === 'job' ? '📋 Job-Anzeige' : '💬 Chat-Nachricht'
  // Beide Seiten koennen fehlen, weil das Konto geloescht wurde. Das ist
  // kein Datenfehler, sondern der Normalfall nach einer Loeschanfrage -
  // und der Vorgang bleibt trotzdem bestehen (siehe
  // supabase/meldungen-fk.sql). Deshalb steht das ausdruecklich da statt
  // eines vagen „Unbekannt".
  const KONTO_WEG = '<i>Konto gelöscht</i>'
  const gemeldet = m.gemeldet
    ? `${escapeHtml(m.gemeldet.name || 'ohne Namen')} (${escapeHtml(m.gemeldet.role || '?')})`
    : KONTO_WEG
  const melder = m.melder ? escapeHtml(m.melder.name || 'ohne Namen') : KONTO_WEG

  return `
    <div class="meldung-card">
      <div class="kopf">
        <b>${zielLabel}</b>
        <span class="meldung-grund-chip">${escapeHtml(GRUND_LABEL[m.grund] || m.grund)}</span>
        <span class="meldung-status-chip meldung-status-${escapeHtml(m.status)}">${escapeHtml(STATUS_LABEL[m.status] || m.status)}</span>
        <span class="meldung-meta" style="margin-left:auto;">${datum}</span>
      </div>

      <div class="meldung-meta" style="margin-bottom:6px;">
        Gemeldet von <b>${melder}</b> ·
        Betrifft <b>${gemeldet}</b>
      </div>

      ${m.zitat ? `<div class="meldung-zitat">${escapeHtml(m.zitat)}</div>` : '<p class="cv-preview-empty">Inhalt nicht mehr verfügbar.</p>'}

      ${m.beschreibung ? `<p style="font-size:0.88rem; line-height:1.6;"><b>Anmerkung:</b> ${escapeHtml(m.beschreibung)}</p>` : ''}

      <div class="admin-aktionen">
        ${m.typ === 'job' && m.job_id
          ? `<a href="job.html?id=${encodeURIComponent(m.job_id)}" target="_blank" rel="noopener" class="btn btn-outline">Job ansehen ↗</a>` : ''}
        ${m.status !== 'geprueft' ? `<button type="button" class="btn btn-outline" data-mid="${m.id}" data-mstatus="geprueft">👁 In Prüfung</button>` : ''}
        ${m.status !== 'erledigt' ? `<button type="button" class="btn btn-green" data-mid="${m.id}" data-mstatus="erledigt">✓ Erledigt</button>` : ''}
        ${m.status !== 'offen' ? `<button type="button" class="btn btn-outline" data-mid="${m.id}" data-mstatus="offen">Wieder öffnen</button>` : ''}
      </div>
    </div>`
}

async function setzeMeldungStatus(id, status, btn) {
  btn.disabled = true
  const { error } = await supabase.from('meldungen').update({ status }).eq('id', id)
  if (error) {
    toast('Fehler: ' + error.message, 'fehler')
    btn.disabled = false
    return
  }
  toast(status === 'erledigt' ? 'Meldung als erledigt markiert ✓' : `Status: ${STATUS_LABEL[status] || status}`)
  await ladeMeldungen()
}


/* ---------- BETREIBER-STATISTIK ---------- */

// Holt aggregierte Zahlen ueber die RPC `betreiber_statistik`.
// Bewusst eine Funktion statt direkter Tabellen-Abfragen: Admins duerfen
// `bewerbungen` nicht lesen (Motivationsschreiben sind privat) - die RPC
// liefert nur Summen, keine Inhalte.
async function ladeStatistik() {
  const box = document.getElementById('stat-inhalt')
  if (!box) return

  const { data, error } = await supabase.rpc('betreiber_statistik')
  if (error || !data) {
    box.innerHTML = `<div class="empty-state"><p>Statistik konnte nicht geladen werden${error ? ': ' + escapeHtml(error.message) : ''}.</p></div>`
    return
  }
  statistik = data
  renderStatistik()
}

function renderStatistik() {
  const box = document.getElementById('stat-inhalt')
  if (!box || !statistik) return

  const g = statistik.gesamt || {}
  const wochen = Array.isArray(statistik.wochen) ? statistik.wochen : []

  // Wartende Schueler-Verifizierungen liefert `betreiber_statistik` nicht -
  // die Zahl steckt in der Schuelerliste, die dieser Bereich ohnehin laedt.
  // Sie gehoert in "Wartet auf dich": Ein Schueler ohne Verifizierung kann
  // sich auf gar nichts bewerben, das ist die dringendste Warteschlange.
  const schuelerOffen = alleSchueler.filter(istOffen).length

  const quote = (teil, ganz) => ganz > 0 ? Math.round((teil / ganz) * 100) + '%' : '–'
  const proJob = g.jobs > 0 ? (g.bewerbungen / g.jobs).toFixed(1) : '–'

  box.innerHTML = `
    <div class="stat-gruppe">
      <h3>Nutzer</h3>
      <div class="stats-row">
        <div class="stat-box"><b>${g.schueler ?? 0}</b><span>Schüler</span></div>
        <div class="stat-box"><b>${g.schueler_verifiziert ?? 0}</b><span>davon verifiziert (${quote(g.schueler_verifiziert, g.schueler)})</span></div>
        <div class="stat-box"><b>${g.firmen ?? 0}</b><span>Arbeitgeber</span></div>
        <div class="stat-box"><b>${g.firmen_freigegeben ?? 0}</b><span>davon freigegeben</span></div>
      </div>
    </div>

    <div class="stat-gruppe">
      <h3>Aktivität</h3>
      <div class="stats-row">
        <div class="stat-box"><b>${g.jobs_aktiv ?? 0}</b><span>aktive Jobs (von ${g.jobs ?? 0})</span></div>
        <div class="stat-box"><b>${g.bewerbungen ?? 0}</b><span>Bewerbungen</span></div>
        <div class="stat-box"><b>${proJob}</b><span>Bewerbungen je Job</span></div>
        <div class="stat-box"><b>${g.bewerbungen_angenommen ?? 0}</b><span>Zusagen (${quote(g.bewerbungen_angenommen, g.bewerbungen)})</span></div>
      </div>
    </div>

    ${(schuelerOffen > 0 || g.firmen_offen > 0 || g.meldungen_offen > 0) ? `
    <div class="stat-gruppe">
      <h3>Wartet auf dich</h3>
      <div class="stats-row">
        ${schuelerOffen > 0 ? `<div class="stat-box stat-box--achtung"><b>${schuelerOffen}</b><span>Schüler zu verifizieren</span></div>` : ''}
        ${g.firmen_offen > 0 ? `<div class="stat-box stat-box--achtung"><b>${g.firmen_offen}</b><span>Firmen zu prüfen</span></div>` : ''}
        ${g.meldungen_offen > 0 ? `<div class="stat-box stat-box--achtung"><b>${g.meldungen_offen}</b><span>offene Meldungen</span></div>` : ''}
      </div>
    </div>` : ''}

    <div class="stat-gruppe">
      <h3>Die letzten 8 Wochen</h3>
      ${wochenTabelle(wochen)}
    </div>`
}

// Einfache Balken aus CSS - kein Diagramm-Framework noetig.
function wochenTabelle(wochen) {
  if (!wochen.length) return '<p class="cv-preview-empty">Noch keine Daten.</p>'

  const max = Math.max(1, ...wochen.map(w =>
    Math.max(Number(w.anmeldungen) || 0, Number(w.jobs) || 0, Number(w.bewerbungen) || 0)))

  const reihen = wochen.map(w => {
    const datum = new Date(w.woche + 'T00:00:00')
    const label = datum.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })
    const balken = (wert, klasse, titel) => {
      const n = Number(wert) || 0
      return `<div class="stat-balken-zelle" title="${titel}: ${n}">
        <div class="stat-balken ${klasse}" style="width:${(n / max) * 100}%"></div>
        <span>${n}</span>
      </div>`
    }
    return `
      <tr>
        <th scope="row">ab ${label}</th>
        <td>${balken(w.anmeldungen, 'balken-anmeldung', 'Anmeldungen')}</td>
        <td>${balken(w.jobs, 'balken-job', 'Neue Jobs')}</td>
        <td>${balken(w.bewerbungen, 'balken-bewerbung', 'Bewerbungen')}</td>
      </tr>`
  }).join('')

  return `
    <div class="stat-tabelle-wrap">
      <table class="stat-tabelle">
        <thead>
          <tr><th scope="col">Woche</th><th scope="col">Anmeldungen</th><th scope="col">Neue Jobs</th><th scope="col">Bewerbungen</th></tr>
        </thead>
        <tbody>${reihen}</tbody>
      </table>
    </div>`
}

function escapeHtml(str) {
  const div = document.createElement('div')
  div.textContent = str ?? ''
  return div.innerHTML
}

init()
