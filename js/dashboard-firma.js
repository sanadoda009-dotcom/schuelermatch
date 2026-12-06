import { supabase } from './supabase.js'
import { pruefeMindestalter, hinweisFuer, arbeitszeitWarnungen } from './jugendschutz.js'
import { hole, zeigeLadefehler, verstaendlich } from './zustand.js'
import { requireAuth, logout } from './session.js'
import { ICONS } from './icons.js'
import { zeigeVeroeffentlicht } from './feier.js'
import { lohnText, jobKarteHtml, baueBeschreibung, zerlegeBeschreibung, ABSCHNITTE } from './job-karte.js'
import { ladeLebenslaufAlsPdf } from './pdf.js'
import { initSidebar, oeffneAnsichtAusAdresse } from './sidebar.js'
import { toast } from './toast.js'
import { initGlocke } from './notifications.js'
import { geocode, uebernehmeKoordinaten } from './geo.js'
import { sichereMediaUrl } from './sicher.js'
import { initBilder, bilderVorbereiten, anzeigeUrl } from './bilder.js'
import { dokumentPfad, pruefeFuerBucket } from './dokument-pfad.js'
import { initGewerbe } from './gewerbe-nachweis.js'
import { ABSAGE_GRUENDE } from './absage.js'
import { initKontoLoeschen } from './konto-loeschen.js'
import { verkleinereBild } from './bild-verkleinern.js'
import { ablauf, ablaufDatumText, LAUFZEIT_TAGE } from './job-ablauf.js'

let profile
let editingJobId = null
let bewerberFilter = ''

// Anzeigen-Vorlagen: 1 Klick -> Formular fertig vorausgefüllt
// Anzeigen-Vorlagen: 1 Klick -> Formular fertig vorausgefuellt.
// Seit 24.11.2026 mit den drei Abschnitten statt einem Fliesstext.
const JOB_VORLAGEN = {
  eisverkauf: { titel: 'Eisverkäufer/in (Sa/So)', kategorie: 'Verkauf', arbeitszeit: 'Wochenende', mindestalter: '15', verfuegbarkeit: 'Sa & So, nach Absprache',
    aufgaben: 'Eis portionieren und verkaufen\nKassieren\nTheke sauber halten',
    mitbringen: 'Freundlichkeit und Zuverlässigkeit – alles andere zeigen wir dir',
    bieten: 'Feste Zeiten am Wochenende, eine ruhige Einarbeitung' },
  nachhilfe: { titel: 'Nachhilfe für Unterstufe gesucht', kategorie: 'Nachhilfe', arbeitszeit: 'Nachmittags', mindestalter: '14', verfuegbarkeit: '1–2x pro Woche, nachmittags',
    aufgaben: 'Jüngere Schüler 1–2x pro Woche in Mathe oder Deutsch unterstützen\nHausaufgaben gemeinsam durchgehen',
    mitbringen: 'Gute Noten im Fach und Geduld beim Erklären',
    bieten: 'Flexible Termine nach deinem Stundenplan' },
  babysitten: { titel: 'Babysitter/in gesucht', kategorie: 'Babysitten', arbeitszeit: 'Flexibel', mindestalter: '15', verfuegbarkeit: 'Nach Absprache',
    aufgaben: 'Unser Kind gelegentlich nachmittags oder abends betreuen\nSpielen, vorlesen, ins Bett bringen',
    mitbringen: 'Erfahrung mit jüngeren Geschwistern ist ein Plus',
    bieten: 'Ein Kennenlernen vorab, feste Ansprechpartner' },
  garten: { titel: 'Hilfe für Garten & Haushalt', kategorie: 'Haushalt & Garten', arbeitszeit: 'Flexibel', mindestalter: '13', verfuegbarkeit: 'Flexibel, ca. 2–4 Std/Woche',
    aufgaben: 'Rasen mähen, Laub rechen\nEinkäufe tragen',
    mitbringen: 'Lust, draußen mit anzupacken',
    bieten: 'Freie Zeiteinteilung' },
  regale: { titel: 'Aushilfe Regale einräumen', kategorie: 'Verkauf', arbeitszeit: 'Nachmittags', mindestalter: '16', verfuegbarkeit: 'Mo–Fr nachmittags, nach Stundenplan',
    aufgaben: 'Waren einräumen\nRegale ordentlich halten\nKleine Aufgaben im Laden',
    mitbringen: 'Zuverlässigkeit ist uns am wichtigsten',
    bieten: 'Zeiten passend zu deinem Stundenplan' },
  zeitung: { titel: 'Zeitungen/Prospekte austragen', kategorie: 'Lieferung & Kurier', arbeitszeit: 'Flexibel', mindestalter: '13', verfuegbarkeit: '1x pro Woche, freie Zeiteinteilung',
    aufgaben: 'Zeitungen und Prospekte einmal pro Woche im festen Gebiet verteilen',
    mitbringen: 'Zuverlässigkeit und ein Fahrrad',
    bieten: 'Perfekt als erster Job – du teilst dir die Zeit selbst ein' },
  gassi: { titel: 'Gassigeher/in für unseren Hund', kategorie: 'Tierbetreuung', arbeitszeit: 'Nachmittags', mindestalter: '14', verfuegbarkeit: 'Mo–Fr nachmittags, ca. 45 Min',
    aufgaben: 'Unseren freundlichen Hund nachmittags ausführen',
    mitbringen: 'Erfahrung mit Hunden und Zuverlässigkeit',
    bieten: 'Kurze Wege, jeden Tag dieselbe Zeit' }
}

function wendeJobVorlageAn(name) {
  const v = JOB_VORLAGEN[name]
  if (!v) return
  document.getElementById('job-titel').value = v.titel
  document.getElementById('job-kategorie').value = v.kategorie
  document.getElementById('job-arbeitszeit').value = v.arbeitszeit
  document.getElementById('job-mindestalter').value = v.mindestalter
  zeigeAltersHinweis()
  document.getElementById('job-verfuegbarkeit').value = v.verfuegbarkeit
  for (const a of ABSCHNITTE) document.getElementById('job-f-' + a.schluessel).value = v[a.schluessel] || ''
  setzeBeschreibung()
  zeigeWizardSchritt(3, 'vor') // direkt zum Ort – der Rest ist vorausgefüllt
  toast('Vorlage eingefügt – nur noch Ort & Lohn ergänzen!')
}

// Die drei Antworten -> das eine (verborgene) Feld, das gespeichert wird.
function setzeBeschreibung() {
  const teile = {}
  for (const a of ABSCHNITTE) teile[a.schluessel] = document.getElementById('job-f-' + a.schluessel)?.value || ''
  const feld = document.getElementById('job-beschreibung')
  if (feld) feld.value = baueBeschreibung(teile)
}

// Umgekehrt beim Bearbeiten einer Anzeige.
function fuelleAbschnitte(text) {
  const teile = zerlegeBeschreibung(text)
  for (const a of ABSCHNITTE) document.getElementById('job-f-' + a.schluessel).value = teile[a.schluessel] || ''
  setzeBeschreibung()
}

/* ---------- SCHRITT-FÜR-SCHRITT-ASSISTENT (Job posten) ---------- */

const WIZARD_MAX = 6
let wizardSchritt = 1

function zeigeWizardSchritt(n, richtung = 'vor') {
  wizardSchritt = Math.max(1, Math.min(WIZARD_MAX, n))
  document.querySelectorAll('.wizard-step').forEach(s => {
    const aktiv = Number(s.dataset.step) === wizardSchritt
    s.classList.toggle('active', aktiv)
    s.classList.remove('rein-rechts', 'rein-links')
    if (aktiv) {
      void s.offsetWidth // Animation neu auslösen
      s.classList.add(richtung === 'vor' ? 'rein-rechts' : 'rein-links')
    }
  })
  document.getElementById('wizard-fill').style.width = (wizardSchritt / WIZARD_MAX * 100) + '%'
  document.getElementById('wizard-zaehler').textContent = `Schritt ${wizardSchritt} von ${WIZARD_MAX}`
  document.querySelectorAll('[data-wz-schritt]').forEach(k => {
    const n = Number(k.dataset.wzSchritt)
    k.classList.toggle('an', n === wizardSchritt)
    k.classList.toggle('fertig', n < wizardSchritt)
    if (n === wizardSchritt) k.setAttribute('aria-current', 'step'); else k.removeAttribute('aria-current')
  })
  document.getElementById('wizard-zurueck').style.visibility = wizardSchritt === 1 ? 'hidden' : 'visible'

  const letzter = wizardSchritt === WIZARD_MAX
  document.getElementById('wizard-weiter').style.display = letzter ? 'none' : 'inline-block'
  document.getElementById('wizard-posten').style.display = letzter ? 'inline-block' : 'none'
  zeigeVorschau()
  if (letzter) baueZusammenfassung()
  else {
    const feld = document.querySelector(`.wizard-step[data-step="${wizardSchritt}"] input, .wizard-step[data-step="${wizardSchritt}"] select, .wizard-step[data-step="${wizardSchritt}"] textarea`)
    setTimeout(() => feld?.focus(), 80)
  }
}

// Frei blättern – ohne Blockieren. Geprüft wird erst beim Veröffentlichen.
function wizardWeiter() {
  zeigeWizardSchritt(wizardSchritt + 1, 'vor')
}

function wizardZurueck() {
  zeigeWizardSchritt(wizardSchritt - 1, 'zurueck')
}

function baueZusammenfassung() {
  const d = sammleFormular()
  // Jede Zeile ist anklickbar und springt zum passenden Schritt
  const zeile = (label, wert, step) =>
    `<button type="button" class="wz-zeile" data-goto="${step}">
       <span>${label}</span><b>${wert ? escapeHtml(String(wert)) : '—'}</b>
       <span class="wz-edit">Ändern</span>
     </button>`
  const box = document.getElementById('wizard-zusammenfassung')
  box.innerHTML =
    zeile('Titel', d.titel, 1) +
    zeile('Kategorie', d.kategorie, 2) +
    zeile('Arbeitszeit', d.arbeitszeit, 2) +
    zeile('Ort', d.ort, 3) +
    zeile('Stundenlohn', d.stundenlohn ? lohnText(d.stundenlohn) + ' €/Std' : '', 3) +
    zeile('Mindestalter', 'ab ' + d.mindestalter + ' Jahren', 4) +
    zeile('Verfügbarkeit', d.verfuegbarkeit, 4) +
    ABSCHNITTE.map(a => zeile(a.titel, zerlegeBeschreibung(d.beschreibung)[a.schluessel], 5)).join('')
  box.querySelectorAll('[data-goto]').forEach(el =>
    el.addEventListener('click', () => zeigeWizardSchritt(Number(el.dataset.goto), 'zurueck')))
}

async function init() {
  profile = await requireAuth('firma')
  if (!profile) return

  document.getElementById('user-name').textContent = profile.name || 'Firma'
  document.getElementById('logout-btn').addEventListener('click', logout)
  document.getElementById('job-form').addEventListener('submit', speichereJob)
  // Live-Vorschau: jede Eingabe zeichnet die Karte neu.
  document.getElementById('job-form').addEventListener('input', zeigeVorschau)
  document.getElementById('job-form').addEventListener('change', zeigeVorschau)
  document.querySelectorAll('[data-wz-schritt]').forEach(k =>
    k.addEventListener('click', () => zeigeWizardSchritt(Number(k.dataset.wzSchritt), Number(k.dataset.wzSchritt) < wizardSchritt ? 'zurueck' : 'vor')))

  // Hinweis zum gewaehlten Mindestalter. Die wenigsten Arbeitgeber
  // wissen, was fuer 13-Jaehrige gilt - und im ganzen Ablauf stand es
  // bisher nirgends.
  const alterFeld = document.getElementById('job-mindestalter')
  alterFeld.addEventListener('change', zeigeAltersHinweis)
  zeigeAltersHinweis()
  document.getElementById('cancel-edit-btn').addEventListener('click', beendeBearbeitung)

  document.getElementById('profile-name').value = profile.name || ''
  // Nach der Freigabe ist der Name geprueft und in der Datenbank
  // eingefroren (supabase/firmenname-fest.sql).
  const nameFest = profile.firma_status === 'freigegeben'
  document.getElementById('profile-name').disabled = nameFest
  document.getElementById('name-fest-hinweis').hidden = !nameFest
  document.getElementById('profile-ort').value = profile.ort || ''
  document.getElementById('profile-benachrichtigung').value = profile.benachrichtigung || 'taeglich'
  document.getElementById('profile-ueber-uns').value = profile.ueber_mich || ''
  zeigeLogo()
  document.getElementById('firma-logo-btn')?.addEventListener('click',
    () => document.getElementById('firma-logo-datei').click())
  document.getElementById('firma-logo-datei')?.addEventListener('change', ladeLogoHoch)
  document.getElementById('profile-form').addEventListener('submit', speichereProfil)
  initGewerbe(profile)
  initKontoLoeschen()

  initSidebar((view) => {
    document.querySelectorAll('.dashboard-view').forEach(v => v.classList.remove('active'))
    document.getElementById('view-' + view).classList.add('active')
  })
  document.querySelector('[data-anz-neu]')?.addEventListener('click', () => {
    document.querySelector('.sidebar-item[data-view="posten"]')?.click()
  })

  const avatar = document.getElementById('sidebar-avatar')
  avatar.textContent = (profile.name || '?')[0].toUpperCase()
  document.getElementById('sidebar-name').textContent = profile.name || 'Firma'

  initGlocke({
    rolle: 'firma',
    profileId: profile.id,
    // Das ZIEL der Benachrichtigung benutzen, nicht immer "jobs" (9.9.2026).
    //
    // Hier stand `() => ... [data-view="jobs"]` - der Parameter wurde gar
    // nicht erst entgegengenommen. Solange die Bewerber in der
    // Anzeigenliste steckten, fiel das nicht auf. Seit dem 2.9. gibt es
    // eine eigene Ansicht "Bewerbungen", und seitdem fuehrte JEDE
    // Benachrichtigung an ihr vorbei - "Neue Bewerbung" ebenso wie "1
    // neue Nachricht". Das Schueler-Dashboard macht es seit jeher richtig.
    onNavigate: (ziel) => document.querySelector(`.sidebar-item[data-view="${ziel}"]`)?.click()
  })

  // Anzeigen-Vorlagen
  document.querySelectorAll('[data-jobvorlage]').forEach(btn => {
    btn.addEventListener('click', () => wendeJobVorlageAn(btn.dataset.jobvorlage))
  })

  // Schritt-für-Schritt-Assistent
  document.getElementById('wizard-weiter').addEventListener('click', wizardWeiter)
  document.getElementById('wizard-zurueck').addEventListener('click', wizardZurueck)
  zeigeWizardSchritt(1)
  zeigeVorschau()
  zeigeProfilStand()

  zeigeFirmaStatusBanner()

  // Bewerber-Status-Filter
  document.querySelectorAll('#bewerber-filter .pill').forEach(p => {
    p.addEventListener('click', () => {
      bewerberFilter = p.dataset.bf
      document.querySelectorAll('#bewerber-filter .pill').forEach(x => {
        x.classList.toggle('active', x.dataset.bf === bewerberFilter)
        x.setAttribute('aria-pressed', String(x.dataset.bf === bewerberFilter))
      })
      ladeEigeneJobs()
    })
  })

  await ladeEigeneJobs()
  // Aus einer E-Mail: direkt in die genannte Ansicht (siehe js/sidebar.js).
  oeffneAnsichtAusAdresse()
}

// Zeigt neuen/gesperrten Firmen, dass ihre Jobs (noch) nicht öffentlich sind.
function zeigeFirmaStatusBanner() {
  const banner = document.getElementById('firma-status-banner')
  if (!banner) return
  const status = profile.firma_status || 'neu'
  if (status === 'freigegeben') { banner.style.display = 'none'; return }

  banner.style.display = 'block'
  if (status === 'gesperrt') {
    banner.className = 'firma-status-banner firma-status-banner--gesperrt'
    banner.innerHTML = `<b>Dein Konto ist gesperrt.</b> Deine Anzeigen sind nicht sichtbar. Bei Fragen: <a href="mailto:sanadoda009@gmail.com">Kontakt</a>`
  } else {
    banner.className = 'firma-status-banner firma-status-banner--neu'
    banner.innerHTML = `<b>⏳ Dein Konto wird geprüft.</b> Du kannst schon Jobs anlegen – sobald wir dich freigeben, werden sie automatisch für Schüler sichtbar. Du bekommst dann eine E-Mail.`
  }
}

// Bewerber-Ampel: bewertet auf einen Blick, wie gut ein Bewerber passt.
// Was diese Bewerbung von anderen unterscheidet - Tatsachen statt Urteil.
//
// VORHER stand hier eine Ampel aus drei Punkten: verifiziert, Alter
// passt, Lebenslauf gefuellt. "Top-Match" bei drei, "Passt teils" bei
// zwei, sonst "Pruefen". Nachgerechnet am 8.9.2026 traegt davon fast
// nichts:
//
//   verifiziert  Die INSERT-Regel auf `bewerbungen` verlangt
//                `ist_verifiziert(auth.uid())`. JEDE Bewerbung kommt
//                also von einem verifizierten Schueler - in der
//                laufenden Datenbank sind es 0 Ausnahmen. Das Signal ist
//                konstant wahr und unterscheidet nichts.
//   Alter passt  Wird mit supabase/bewerben-nur-alt-genug.sql ebenfalls
//                konstant: Wer zu jung ist, kann sich dann gar nicht
//                mehr bewerben.
//
// Uebrig bliebe EIN veraenderliches Signal, praesentiert als Urteil aus
// dreien. Eine Firma, die sich auf "Top-Match" verlaesst, wird damit in
// die Irre gefuehrt.
//
// Deshalb jetzt: die Tatsachen, die wirklich variieren. Kein Punktestand,
// keine Bewertung eines Menschen durch die Plattform - die Entscheidung
// gehoert der Firma.
//
// Das FEHLENDE Anschreiben wird bewusst NICHT als Minus gezeigt: Es ist
// seit dem 2.9. ausdruecklich freiwillig, und die Anzeigenseite sagt das
// auch. Es dann hier gegen den Schueler zu werten, waere ein Wortbruch.
function bewerberSignale(bewerber, bewerbung) {
  const cvVoll = Array.isArray(bewerber.lebenslauf_bloecke)
    && bewerber.lebenslauf_bloecke.some(b => b.inhalt?.trim() || b.tags?.trim() || b.bild_url)
  const signale = [cvVoll
    ? { klasse: 'signal-ja', text: 'Lebenslauf ausgefüllt' }
    : { klasse: 'signal-offen', text: 'Lebenslauf noch leer' }]

  if ((bewerbung?.motivationsschreiben || '').trim()) {
    signale.push({ klasse: 'signal-ja', text: 'mit Anschreiben' })
  }
  return signale
}

function zeigeLogo() {
  const kasten = document.getElementById('firma-logo-preview')
  if (!kasten) return
  const url = sichereMediaUrl(profile.foto_url)
  kasten.style.backgroundImage = url ? `url('${url}')` : ''
  kasten.innerHTML = url ? '' : FIRMA_SYMBOL
  zeigeProfilStand()
  const btn = document.getElementById('firma-logo-btn')
  if (btn) btn.textContent = url ? 'Logo ändern' : 'Logo hochladen'
}

// Derselbe Weg wie beim Profilbild des Schuelers: Bucket `avatars`,
// hoechstens 3 MB, nur Bilder. Die Pruefung liegt in dokument-pfad.js,
// damit Browser und Regel dasselbe sagen.
async function ladeLogoHoch(e) {
  const roh = e.target.files[0]
  if (!roh) return
  const datei = await verkleinereBild(roh, 'logo')
  const pruefung = pruefeFuerBucket(datei, 'avatars')
  if (!pruefung.ok) {
    toast(pruefung.fehler, 'fehler')
    e.target.value = ''
    return
  }

  const btn = document.getElementById('firma-logo-btn')
  btn.disabled = true
  btn.textContent = 'Wird hochgeladen…'

  // `logo`, nicht `avatar`: Die Datei liegt zwar im selben Ablagefach,
  // heisst bei einer Firma aber anders - und der dritte Parameter ist
  // der MIME-Typ, nicht die Datei.
  const pfad = dokumentPfad(profile.id, 'logo', datei.type)
  if (!pfad) {
    toast('Dieses Bildformat können wir nicht speichern.', 'fehler')
    document.getElementById('firma-logo-btn').disabled = false
    zeigeLogo()
    e.target.value = ''
    return
  }
  const { error: hochErr } = await supabase.storage.from('avatars')
    .upload(pfad, datei, { upsert: true, contentType: datei.type })
  if (hochErr) {
    toast(verstaendlich(hochErr), 'fehler')
    btn.disabled = false
    zeigeLogo()
    e.target.value = ''
    return
  }

  const { data } = supabase.storage.from('avatars').getPublicUrl(pfad)
  const url = data?.publicUrl || null
  const { error } = await supabase.from('profiles').update({ foto_url: url }).eq('id', profile.id)
  btn.disabled = false
  e.target.value = ''
  if (error) {
    toast(verstaendlich(error), 'fehler')
    zeigeLogo()
    return
  }
  profile = { ...profile, foto_url: url }
  zeigeLogo()
  toast('Logo gespeichert')
}

async function speichereProfil(e) {
  e.preventDefault()
  const btn = e.target.querySelector('button[type=submit]')
  btn.disabled = true
  btn.textContent = 'Speichert...'

  const updates = {
    ort: document.getElementById('profile-ort').value,
    // Die Spalte heisst `ueber_mich`, weil sie urspruenglich fuer Schueler
    // angelegt wurde. Fuer eine Firma ist es "Wer ihr seid" - dieselbe
    // Spalte, kein Umbau noetig. Sie lag bis zum 2.9.2026 ungenutzt herum.
    ueber_mich: document.getElementById('profile-ueber-uns').value.trim() || null,
    benachrichtigung: document.getElementById('profile-benachrichtigung').value
  }
  // Freigegeben: Namen nicht mitschicken - die Datenbank wuerde ihn ohnehin
  // still auf den geprueften zuruecksetzen (supabase/firmenname-fest.sql).
  if (profile.firma_status !== 'freigegeben') {
    updates.name = document.getElementById('profile-name').value
  }

  const { error } = await supabase.from('profiles').update(updates).eq('id', profile.id)

  btn.disabled = false
  btn.textContent = 'Speichern'

  if (error) {
    toast(verstaendlich(error), 'fehler')
    return
  }

  profile = { ...profile, ...updates }
  document.getElementById('user-name').textContent = profile.name
  zeigeProfilStand()
  toast('Firmenprofil gespeichert!')
}

// Zeigt den Hinweis zum aktuell gewaehlten Mindestalter an.
function zeigeAltersHinweis() {
  const box = document.getElementById('alter-hinweis')
  if (!box) return
  const text = hinweisFuer(document.getElementById('job-mindestalter').value)
  box.textContent = text || ''
  box.hidden = !text
}

// Passen Alter, Arbeitszeit und Zeiten zusammen? (2.12.2026)
// Nur ein Hinweis: Sanad will ausdruecklich, dass man trotzdem
// veroeffentlichen kann - deshalb steht das NICHT in pruefeJobFormular.
function zeigeArbeitszeitWarnung() {
  const warnungen = arbeitszeitWarnungen(sammleFormular())
  const html = warnungen.length
    ? `<p class="aw-kopf">Bitte prüf das noch einmal</p>
       <ul>${warnungen.map(w => `<li>${escapeHtml(w)}</li>`).join('')}</ul>
       <p class="aw-fuss">Du kannst die Anzeige trotzdem veröffentlichen. Die Regeln im Überblick: <a href="jugendarbeitsschutz.html" target="_blank" rel="noopener">Jugendarbeitsschutz</a></p>`
    : ''
  for (const id of ['arbeitszeit-warnung', 'arbeitszeit-warnung-ende']) {
    const box = document.getElementById(id)
    if (!box) continue
    box.innerHTML = html
    box.hidden = !warnungen.length
  }
}

function sammleFormular() {
  setzeBeschreibung()
  return {
    titel: document.getElementById('job-titel').value,
    beschreibung: document.getElementById('job-beschreibung').value,
    kategorie: document.getElementById('job-kategorie').value || null,
    ort: document.getElementById('job-ort').value,
    stundenlohn: parseFloat(document.getElementById('job-lohn').value) || null,
    mindestalter: parseInt(document.getElementById('job-mindestalter').value) || 15,
    verfuegbarkeit: document.getElementById('job-verfuegbarkeit').value,
    arbeitszeit: document.getElementById('job-arbeitszeit').value || null
  }
}

// Freundliche Prüfung VOR dem Absenden (statt kryptischer DB-Constraint-Fehler)
function pruefeJobFormular(daten) {
  if (!daten.titel || daten.titel.trim().length < 5) {
    return 'Bitte gib einen aussagekräftigen Job-Titel an (mindestens 5 Zeichen).'
  }
  if (daten.stundenlohn != null && (daten.stundenlohn <= 0 || daten.stundenlohn > 100)) {
    return 'Der Stundenlohn muss zwischen 0 und 100 € liegen.'
  }
  if (!daten.ort || !daten.ort.trim()) {
    return 'Bitte gib einen Ort an – Schüler suchen nach Jobs in ihrer Nähe.'
  }
  // Unter 13 ist Arbeiten nicht erlaubt. Die Auswahlliste bietet es gar
  // nicht mehr an - hier trotzdem geprüft, weil eine Auswahlliste im
  // Browser kein Schutz ist. Verbindlich wird es erst mit der Regel in
  // der Datenbank, siehe supabase/mindestalter-grenze.sql.
  const alter = pruefeMindestalter(daten.mindestalter)
  if (!alter.ok) return alter.fehler
  return null
}

async function speichereJob(e) {
  e.preventDefault()
  // Enter/Submit vor dem letzten Schritt = einfach weiterblättern
  if (wizardSchritt !== WIZARD_MAX) { wizardWeiter(); return }

  const btn = document.getElementById('wizard-posten')

  const daten = sammleFormular()
  const fehler = pruefeJobFormular(daten)
  if (fehler) {
    toast(fehler, 'fehler')
    // direkt zum fehlenden Schritt springen, damit man es sofort ausfüllen kann
    if (!daten.titel || daten.titel.trim().length < 5) zeigeWizardSchritt(1, 'zurueck')
    else zeigeWizardSchritt(3, 'zurueck') // Ort fehlt oder Lohn außerhalb 0–100
    return
  }

  btn.disabled = true
  btn.textContent = editingJobId ? 'Wird gespeichert...' : 'Wird gepostet...'

  // Ort in Koordinaten umwandeln (für den Umkreis-Filter der Schüler).
  // Klemmt der Geo-Dienst, bleiben vorhandene Koordinaten erhalten -
  // sonst verschwaende eine bestehende Anzeige aus der Umkreissuche.
  const geo = await geocode(daten.ort)
  const ortUnbekannt = uebernehmeKoordinaten(daten, geo)

  // Den Firmennamen in die Anzeige kopieren. Die Spalte gab es schon, sie
  // wurde nur nie gefuellt - Schueler sahen deshalb nie, bei wem sie sich
  // bewerben, und Google bekam "Arbeitgeber auf SchuelerMatch" statt des
  // echten Namens. Bewusst kopiert statt verknuepft: Die Anzeige soll
  // zeigen, wer damals inseriert hat.
  if (profile.name) daten.firma_name = profile.name

  let error

  if (editingJobId) {
    // Wer eine Anzeige bearbeitet, sagt damit auch "noch aktuell" - die
    // 60 Tage beginnen neu (supabase/anzeigen-ablauf.sql setzt "jetzt").
    ;({ error } = await supabase.from('jobs').update({ ...daten, bestaetigt_am: new Date().toISOString() }).eq('id', editingJobId))
  } else {
    ;({ error } = await supabase.from('jobs').insert({ ...daten, firma_id: profile.id }))
  }

  btn.disabled = false

  if (error) {
    toast(verstaendlich(error), 'fehler')
    btn.textContent = editingJobId ? 'Änderungen speichern' : 'Job veröffentlichen'
    return
  }

  const warBearbeitung = Boolean(editingJobId)
  beendeBearbeitung()
  if (warBearbeitung) toast('Job aktualisiert')
  else {
    // Der Match-Moment statt eines Hinweises in der Ecke (js/feier.js).
    zeigeVeroeffentlicht({
      titel: daten.titel,
      inPruefung: profile.firma_status !== 'freigegeben',
      zuAnzeigen: () => document.querySelector('.sidebar-item[data-view="jobs"]')?.click(),
      nochEiner: () => document.querySelector('.sidebar-item[data-view="posten"]')?.click(),
    })
  }
  if (ortUnbekannt) {
    // Ohne Koordinaten taucht die Anzeige in der Umkreissuche der Schüler
    // nicht auf - das sollte die Firma wissen.
    // Bei einer Postleitzahl ist die Ursache eine andere - der Dienst
    // kennt deutsche PLZ fast nie (1 von 10 im Test am 8.9.2026).
    // "Pruef die Schreibweise" waere da ein sinnloser Rat.
    toast(geo.plz
      ? 'Postleitzahlen können wir leider nicht zuverlässig zuordnen. Schreib den Ortsnamen (z.B. München), sonst finden Schüler die Anzeige nicht über die Umkreissuche.'
      : 'Den Ort konnten wir nicht zuordnen. Prüf die Schreibweise, sonst finden Schüler die Anzeige nicht über die Umkreissuche.',
      'fehler')
  }
  document.querySelector('.sidebar-item[data-view="jobs"]')?.click() // zur Job-Übersicht
  await ladeEigeneJobs()
}

function starteBearbeitung(job) {
  document.querySelector('.sidebar-item[data-view="posten"]')?.click() // zum Assistenten
  editingJobId = job.id
  document.getElementById('job-titel').value = job.titel || ''
  fuelleAbschnitte(job.beschreibung)
  document.getElementById('job-beschreibung').value = job.beschreibung || ''
  document.getElementById('job-kategorie').value = job.kategorie || ''
  document.getElementById('job-ort').value = job.ort || ''
  document.getElementById('job-lohn').value = job.stundenlohn || ''
  document.getElementById('job-mindestalter').value = job.mindestalter || 15
  zeigeAltersHinweis()
  document.getElementById('job-verfuegbarkeit').value = job.verfuegbarkeit || ''
  document.getElementById('job-arbeitszeit').value = job.arbeitszeit || ''

  document.getElementById('wizard-posten').textContent = 'Änderungen speichern'
  document.getElementById('cancel-edit-btn').style.display = 'inline-block'
  zeigeWizardSchritt(1)
  document.querySelector('.post-job-box').scrollIntoView({ behavior: 'smooth' })
}

function beendeBearbeitung() {
  editingJobId = null
  document.getElementById('job-form').reset()
  document.getElementById('wizard-posten').textContent = 'Job veröffentlichen'
  document.getElementById('cancel-edit-btn').style.display = 'none'
  setzeBeschreibung()
  zeigeWizardSchritt(1)
}

// Eine Anzeige zu löschen nimmt mehr mit, als dasteht (4.9.2026).
//
// In der Datenbank hängt `bewerbungen.job_id -> jobs ON DELETE CASCADE`,
// und an der Bewerbung wiederum `nachrichten.bewerbung_id -> bewerbungen
// ON DELETE CASCADE`. Löscht eine Firma ihre Anzeige, verschwinden also
// alle Bewerbungen darauf und der komplette Chat dazu — Daten, die zu
// den SCHÜLERN gehören, gelöscht durch die Gegenseite, ohne Rückfrage
// und ohne Nachricht.
//
// Auf dem Knopf stand nur „Wirklich löschen?". Wer zweimal klickt, kann
// nicht ahnen, dass damit drei Bewerbungen und drei Chats weg sind.
//
// Der saubere Weg ist zusätzlich supabase/bewerbung-bleibt.sql (wartet
// auf Sanad): Dann bleibt die Bewerbung dem Schüler erhalten, mit dem
// Titel der Anzeige als Kopie. Bis dahin muss wenigstens dastehen, was
// passiert — und dass „Pausieren" meistens das ist, was gemeint war.
async function loescheJob(jobId, btn) {
  const mitBewerbungen = Number(btn?.dataset.bew || 0)

  // Zwei-Klick-Bestätigung statt nervigem Browser-Popup
  if (btn && btn.dataset.confirm !== '1') {
    btn.dataset.confirm = '1'
    btn.dataset.orig = btn.innerHTML
    btn.textContent = mitBewerbungen ? 'Trotzdem löschen?' : 'Wirklich löschen?'
    btn.classList.add('btn-confirm')
    if (mitBewerbungen) {
      // Seit bewerbung-bleibt.sql (eingespielt 20.10.2026) bleiben die
      // Bewerbungen den Schuelern erhalten, mit dem Titel als Kopie. Die
      // Warnung behauptete bis zum 22.11. noch, sie verschwaenden mit.
      toast(`An dieser Anzeige hängen ${mitBewerbungen} Bewerbung`
        + `${mitBewerbungen === 1 ? '' : 'en'}. Die Schüler sehen dann nur noch „Anzeige entfernt". `
        + 'Soll die Anzeige nur weg vom Schwarzen Brett, nimm „Pausieren".',
        'fehler')
    }
    clearTimeout(btn._t)
    btn._t = setTimeout(() => {
      btn.innerHTML = btn.dataset.orig
      btn.dataset.confirm = '0'
      btn.classList.remove('btn-confirm')
    }, mitBewerbungen ? 9000 : 4000)
    return
  }
  if (btn) clearTimeout(btn._t)
  const { error } = await supabase.from('jobs').delete().eq('id', jobId)
  if (error) {
    toast(verstaendlich(error), 'fehler')
    return
  }
  toast('Job gelöscht')
  await ladeEigeneJobs()
}

// Eine einzelne Bewerbung. Steht seit dem 2.9.2026 in der eigenen
// Ansicht "Bewerbungen" statt eingeschachtelt in der Anzeigenliste.
//
// Aufbau neu am 13.9.2026. Die Einträge waren noch für ihren alten Platz
// gebaut - klein, eingeschachtelt in einer schmalen Anzeigen-Karte, mit
// Knöpfen auf `flex:1`. In der breiten eigenen Ansicht wurden daraus
// Balken über die ganze Seite, allen voran ein schwarzer „Lebenslauf
// (PDF)", der jede Bewerbung erschlug. Und der Eintrag hatte die Farbe
// der Seite, also keine Kante: Bewerbungen liefen ineinander.
//
// Jetzt eine Karte mit zwei Seiten: links, WER sich beworben hat (und
// in welchem Stand), rechts, was man damit TUN kann. Der Status steht
// vorn, weil er als Erstes zählt; die Knöpfe sind so breit wie ihr Text.
// Neu gestaltet am 23.11.2026 im Stil von "Meine Anzeigen": Symbole
// statt Haekchen-Zeichen, Schule/Klasse sichtbar, das Anschreiben direkt
// lesbar (vorher nur im PDF), und der Hinweis nach der Zusage als eigene
// Zeile unter der Person statt eingeklemmt neben den Knoepfen.
// Haken fuer Tests und Klicks bleiben: .bewerber-item, .bew-person,
// .bew-marken (Status zuerst), .signal, data-pdf-id, data-status-id,
// .bew-entscheidung (wird beim Ablehnen durch die Gruende ersetzt),
// .bew-melden-sie-sich.
const BK_ICON = {
  mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>',
  tel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 01-2.2 2 19.8 19.8 0 01-8.6-3.1 19.5 19.5 0 01-6-6A19.8 19.8 0 012.1 4.2 2 2 0 014.1 2h3a2 2 0 012 1.7c.1 1 .4 1.9.7 2.8a2 2 0 01-.5 2.1L8 9.9a16 16 0 006 6l1.3-1.3a2 2 0 012.1-.4c.9.3 1.8.6 2.8.7a2 2 0 011.7 2z"/></svg>',
  kalender: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/></svg>',
  schule: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 10L12 5 2 10l10 5 10-5z"/><path d="M6 12v5c3 2 9 2 12 0v-5"/></svg>',
  datei: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/></svg>',
  haken: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>',
  kreuz: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  uhr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
}

function bewerberItemHtml(b, job) {
  const foto = anzeigeUrl(b.bewerber.foto_url)
  const signale = bewerberSignale(b.bewerber, b)
  const status = b.status || 'ausstehend'
  const meta = [
    b.bewerber.alter_jahre ? `${b.bewerber.alter_jahre} Jahre` : null,
    b.bewerber.ort ? escapeHtml(b.bewerber.ort) : null,
  ].filter(Boolean).join(' · ')
  const schule = [
    b.bewerber.schule ? escapeHtml(b.bewerber.schule) : null,
    b.bewerber.klasse ? `Klasse ${escapeHtml(b.bewerber.klasse)}` : null,
  ].filter(Boolean).join(' · ')
  const anschreiben = (b.motivationsschreiben || '').trim()
  const datum = b.erstellt_am
    ? new Date(b.erstellt_am).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' })
    : ''
  const email = escapeHtml(b.bewerber.email || '')
  const daten = `data-email="${email}" data-name="${escapeHtml(b.bewerber.name || '')}" data-jobtitel="${escapeHtml(job.titel || '')}"`
  const statusIcon = status === 'angenommen' ? BK_ICON.haken : status === 'abgelehnt' ? BK_ICON.kreuz : BK_ICON.uhr
  // Zurueckgezogen (2.12.2026, supabase/bewerbung-zurueckziehen.sql): Name
  // bleibt stehen - bei einer Zusage muss die Firma wissen, wer abgesagt
  // hat. Kontakt, Unterlagen und Anschreiben nicht mehr.
  if (status === 'zurueckgezogen') {
    const am = b.zurueckgezogen_am
      ? new Date(b.zurueckgezogen_am).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' })
      : ''
    return `
    <article class="bewerber-item bk-karte bk-karte--zurueckgezogen">
      <div class="bew-person">
        <div class="cv-photo-preview bew-foto" ${foto ? `style="background-image:url('${foto}')"` : ''}>${foto ? '' : escapeHtml((b.bewerber.name || '?')[0].toUpperCase())}</div>
        <div class="bew-angaben">
          <div class="bew-name">
            <strong>${escapeHtml(b.bewerber.name || 'Unbekannt')}</strong>
            ${meta ? `<span class="bew-meta">${meta}</span>` : ''}
          </div>
          <div class="bew-marken">
            <span class="status-badge status-zurueckgezogen">${BK_ICON.kreuz}${statusLabel(b.status)}</span>
          </div>
          <p class="bk-zurueckgezogen">${escapeHtml(b.bewerber.name || 'Der Schüler')} hat die Bewerbung${am ? ` am ${am}` : ''} zurückgezogen. Du musst nichts mehr tun.</p>
        </div>
      </div>
    </article>`
  }
  return `
    <article class="bewerber-item bk-karte bk-karte--${escapeHtml(status)}">
      <div class="bew-person">
        <div class="cv-photo-preview bew-foto" ${foto ? `style="background-image:url('${foto}')"` : ''}>${foto ? '' : escapeHtml((b.bewerber.name || '?')[0].toUpperCase())}</div>
        <div class="bew-angaben">
          <div class="bew-name">
            <strong>${escapeHtml(b.bewerber.name || 'Unbekannt')}</strong>
            ${meta ? `<span class="bew-meta">${meta}</span>` : ''}
          </div>
          ${schule ? `<p class="bk-schule">${BK_ICON.schule}<span>${schule}</span></p>` : ''}
          <div class="bew-marken">
            <span class="status-badge status-${escapeHtml(status)}">${statusIcon}${statusLabel(b.status)}</span>
            ${signale.map(sig => `<span class="signal ${sig.klasse}"><span class="signal-punkt"></span>${sig.text}</span>`).join('')}
          </div>
          <div class="bew-kontakt">
            ${email ? `<a href="mailto:${email}">${BK_ICON.mail}<span>${email}</span></a>` : ''}
            ${datum ? `<span>${BK_ICON.kalender}beworben am ${datum}</span>` : ''}
          </div>
        </div>
      </div>
      <div class="bew-aktionen">
        <div class="bew-unterlagen">
          <button type="button" class="btn btn-outline bew-knopf bk-knopf" data-pdf-id="${b.id}">${BK_ICON.datei}<span>Lebenslauf</span></button>
          ${b.zeugnis_url ? `<button type="button" class="btn btn-outline bew-knopf bk-knopf" data-zeugnis-id="${b.id}">${BK_ICON.datei}<span>Zeugnis</span></button>` : ''}
        </div>
        ${status === 'ausstehend' ? `
        <div class="bew-entscheidung">
          <button type="button" class="btn btn-outline bew-knopf bk-knopf bew-ablehnen" data-status-id="${b.id}" data-status-wert="abgelehnt" ${daten}>Ablehnen</button>
          <button type="button" class="btn btn-green bew-knopf bk-knopf" data-status-id="${b.id}" data-status-wert="angenommen" ${daten}>Annehmen</button>
        </div>` : ''}
      </div>
      ${anschreiben ? `
      <details class="bk-anschreiben">
        <summary>Anschreiben lesen</summary>
        <p>${escapeHtml(anschreiben)}</p>
      </details>` : ''}
      ${status === 'angenommen' ? `
      <div class="bew-melden-sie-sich">
        <p><b>Jetzt meldest du dich.</b> Der Schüler wartet auf deinen Anruf oder deine Mail.</p>
        <div class="bk-wege">
          ${b.telefon ? `<a href="tel:${escapeHtml(b.telefon.replace(/[^0-9+]/g, ''))}">${escapeHtml(b.telefon)}</a>` : ''}
          <a href="mailto:${email}">${email || 'E-Mail'}</a>
        </div>
      </div>` : ''}
    </article>`
}

// Was hier steht, muss zur eigenen Einstellung der Firma passen.
//
// DER BEFUND (4.9.2026): Im leeren Zustand stand fest verdrahtet „und du
// bekommst eine E-Mail". Ob eine Mail kommt, entscheidet aber
// `profiles.benachrichtigung`, und die Firma stellt das selbst ein:
//
//   sofort    -> Mail bei jeder Bewerbung (Trigger auf `bewerbungen`)
//   taeglich  -> einmal am Tag gesammelt (Edge Function `mail-digest`)  [Standard]
//   aus       -> gar keine Mail
//
// Bei „aus" war der Satz schlicht falsch: Die Firma wartete auf eine
// Mail, die nie kommt, während sich unten die Bewerbungen stapeln. Beim
// Standard „taeglich" war er zumindest irreführend.
function mailEinstellung() {
  return profile?.benachrichtigung || 'taeglich'
}

function mailVersprechen() {
  const wie = mailEinstellung()
  if (wie === 'sofort') {
    return 'Sobald sich jemand bewirbt, steht er hier – und du bekommst sofort eine E-Mail.'
  }
  if (wie === 'aus') {
    return 'Sobald sich jemand bewirbt, steht er hier. E-Mails hast du ausgeschaltet – '
      + 'schau also ab und zu selbst nach.'
  }
  return 'Sobald sich jemand bewirbt, steht er hier. Die E-Mail dazu kommt '
    + 'einmal am Tag gesammelt.'
}

// Die Bewerbungen, nach Anzeige geordnet.
function renderBewerbungen(jobs, bewerberByJob) {
  const ziel = document.getElementById('bewerbungen-liste')
  if (!ziel) return

  // Wie viele Bewerbungen hinter jedem Filter stehen - vorher sah man
  // das erst nach dem Klick.
  const alleBew = Object.values(bewerberByJob).flat()
  document.querySelectorAll('[data-bf-zahl]').forEach(el => {
    const wert = el.dataset.bfZahl
    el.textContent = wert
      ? alleBew.filter(b => (b.status || 'ausstehend') === wert).length
      : alleBew.length
  })

  const gruppen = jobs.map(job => {
    const alle = bewerberByJob[job.id] || []
    const gezeigt = bewerberFilter
      ? alle.filter(b => (b.status || 'ausstehend') === bewerberFilter)
      : alle
    return { job, alle, gezeigt }
  }).filter(g => g.gezeigt.length)

  if (!gruppen.length) {
    const nichts = !Object.values(bewerberByJob).some(l => l.length)
    const ohneAnzeige = !jobs.length
    ziel.innerHTML = `
      <div class="empty-state">
        <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M32 42v-4a8 8 0 00-8-8H12a8 8 0 00-8 8v4" stroke-linecap="round"/><circle cx="18" cy="14" r="8"/></svg>
        <p>${nichts ? 'Noch keine Bewerbungen.' : 'Keine Bewerbung mit diesem Stand.'}</p>
        <p class="fehler-hinweis">${ohneAnzeige
          ? 'Bewerbungen kommen, sobald deine erste Anzeige online ist.'
          : (nichts ? mailVersprechen() : 'Wähl oben „Alle", um wieder alle zu sehen.')}</p>
        ${ohneAnzeige
          ? '<button type="button" class="btn btn-green" id="bew-job-posten">Ersten Job posten</button>'
          : (nichts && mailEinstellung() === 'aus'
            ? '<button type="button" class="btn btn-outline" id="zu-mail-einstellung">E-Mails einschalten</button>'
            : '')}
      </div>`
    document.getElementById('bew-job-posten')?.addEventListener('click', () => {
      document.querySelector('.sidebar-item[data-view="posten"]')?.click()
    })
    document.getElementById('zu-mail-einstellung')?.addEventListener('click', () => {
      document.querySelector('.sidebar-item[data-view="profil"]')?.click()
      document.getElementById('profile-benachrichtigung')?.focus()
    })
    return
  }

  ziel.innerHTML = gruppen.map(({ job, alle, gezeigt }) => {
    const offen = alle.filter(b => (b.status || 'ausstehend') === 'ausstehend').length
    return `
    <section class="bew-gruppe">
      <div class="bew-gruppe-kopf">
        <h2>${escapeHtml(job.titel)}</h2>
        ${offen ? `<span class="bk-offen">${offen} ${offen === 1 ? 'wartet' : 'warten'} auf Antwort</span>` : ''}
        <span class="mono">${bewerberFilter
          ? `${gezeigt.length} von ${alle.length}`
          : `${alle.length} Bewerbung${alle.length === 1 ? '' : 'en'}`}</span>
      </div>
      ${gezeigt.map(b => bewerberItemHtml(b, job)).join('')}
    </section>`
  }).join('')
}

// Eine Anzeige in "Meine Anzeigen" (neu gestaltet am 23.11.2026).
// Vorher: eine schmale Karte mit Buchstaben-Logo, Emojis als Symbole und
// vier gleich lauten Knoepfen. Der Buchstabe war nur der Anfang des
// Titels, also ohne Aussage. Jetzt steht vorn, was eine Firma zuerst
// wissen will: Ist die Anzeige online, wie laeuft sie, was wartet.
// Die Haken fuer Tests und Klicks (.job-card, data-edit, data-duplicate,
// data-pause, data-delete, data-zu-bewerbungen, .job-ohne-ort) bleiben.
const ANZ_ICON = {
  signal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4.9 19.1a10 10 0 010-14.2M19.1 4.9a10 10 0 010 14.2M7.8 16.2a6 6 0 010-8.4M16.2 7.8a6 6 0 010 8.4"/><circle cx="12" cy="12" r="1.6"/></svg>',
  post: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5.1L2 12v6a2 2 0 002 2h16a2 2 0 002-2v-6l-3.5-6.9A2 2 0 0016.7 4H7.3a2 2 0 00-1.8 1.1z"/></svg>',
  auge: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  stift: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/></svg>',
  kopie: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
  start: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M7 4.5v15l12-7.5z"/></svg>',
  muell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6M10 11v6M14 11v6"/></svg>',
  pfeil: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  qr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3M21 14v.01M17 21h4v-4M14 21v-3"/></svg>',
}

function anzeigeStand(job) {
  if (profile.firma_status !== 'freigegeben') return { art: 'pruefung', text: 'In Prüfung' }
  if (!job.aktiv) return { art: 'pausiert', text: 'Pausiert' }
  // Seit 2.12.2026: nach 60 Tagen ohne Bestaetigung fuer Schueler unsichtbar.
  if (ablauf(job).abgelaufen) return { art: 'abgelaufen', text: 'Abgelaufen' }
  return { art: 'online', text: 'Online' }
}

// Hinweis kurz vor und nach dem Ablauf - mit dem Knopf, der es behebt.
function ablaufHinweis(job, stand) {
  if (stand.art !== 'online' && stand.art !== 'abgelaufen') return ''
  const a = ablauf(job)
  if (!a.abgelaufen && !a.bald) return ''
  const knopf = `<button type="button" class="btn btn-green anz-verlaengern" data-verlaengern="${job.id}">Noch aktuell – ${LAUFZEIT_TAGE} Tage verlängern</button>`
  if (a.abgelaufen) {
    return `
      <div class="anz-ablauf anz-ablauf--weg">
        <p><b>Für Schüler nicht mehr sichtbar.</b> Anzeigen laufen nach ${LAUFZEIT_TAGE} Tagen ab, damit sich niemand auf einen längst vergebenen Job bewirbt. Ist die Stelle noch frei?</p>
        ${knopf}
      </div>`
  }
  const wann = a.restTage <= 1 ? 'morgen' : `in ${a.restTage} Tagen`
  return `
      <div class="anz-ablauf anz-ablauf--bald">
        <p><b>Läuft ${wann} ab</b> (am ${ablaufDatumText(a.endet)}). Ist die Stelle noch frei? Dann verlängere sie mit einem Klick.</p>
        ${knopf}
      </div>`
}


function anzeigeKarte(job, bewerbungen, index) {
  const stand = anzeigeStand(job)
  const anzahl = bewerbungen.length
  const offen = bewerbungen.filter(b => (b.status || 'ausstehend') === 'ausstehend').length
  const titel = escapeHtml(job.titel || 'Ohne Titel')
  const datum = job.erstellt_am
    ? new Date(job.erstellt_am).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' })
    : ''
  // Ein Link auf die oeffentliche Seite nur, wenn die Anzeige dort auch
  // zu sehen ist - sonst fuehrt er ins Leere.
  const titelHtml = stand.art === 'online'
    ? `<a href="job.html?id=${encodeURIComponent(job.id)}" title="So sehen Schüler die Anzeige">${titel}</a>`
    : titel
  const fakten = [
    job.ort ? `${ICONS.pin}<span>${escapeHtml(job.ort)}</span>` : '',
    job.stundenlohn ? `${ICONS.money}<span>${lohnText(job.stundenlohn)} €/Std.</span>` : '',
    job.verfuegbarkeit ? `${ICONS.clock}<span>${escapeHtml(job.verfuegbarkeit)}</span>` : '',
    `${ICONS.age}<span>${job.mindestalter == null ? 'Alter auf Anfrage' : `ab ${job.mindestalter} Jahren`}</span>`,
  ].filter(Boolean).map(f => `<li>${f}</li>`).join('')

  return `
    <article class="job-card anz-karte anz-karte--${stand.art}" style="--i:${Math.min(index, 8)}">
      <div class="anz-haupt">
        <div class="anz-kopfzeile">
          <span class="anz-status anz-status--${stand.art}"><span class="anz-punkt" aria-hidden="true"></span>${stand.text}</span>
          ${job.kategorie ? `<span class="anz-kategorie">${escapeHtml(job.kategorie)}</span>` : ''}
          ${datum ? `<span class="anz-datum">Erstellt am ${datum}</span>` : ''}
        </div>
        <h3 class="anz-titel">${titelHtml}</h3>
        <ul class="anz-fakten">${fakten}</ul>
      </div>

      <dl class="anz-zahlen">
        <div class="anz-zahl"><dt>Aufrufe</dt><dd>${(Number(job.aufrufe) || 0).toLocaleString('de-DE')}</dd></div>
        <div class="anz-zahl"><dt>Bewerbungen</dt><dd>${anzahl}</dd></div>
        <div class="anz-zahl${offen ? ' anz-zahl--offen' : ''}"><dt>Unbeantwortet</dt><dd>${offen}</dd></div>
      </dl>

      ${(job.lat == null || job.lon == null) ? `
      <p class="job-ohne-ort">
        <b>Ohne Ortszuordnung.</b> Diese Anzeige erscheint nicht, wenn ein Schüler
        „im Umkreis von X km" sucht — und das ist die übliche Suche. Öffne
        „Bearbeiten", prüfe die Schreibweise des Orts und speichere erneut.
      </p>` : ''}
      ${ablaufHinweis(job, stand)}

      <div class="anz-fuss">
        <p class="job-bew-hinweis anz-bew">
          ${anzahl
            ? `<button type="button" class="job-bew-link anz-bew-knopf" data-zu-bewerbungen="${job.id}">${anzahl} Bewerbung${anzahl === 1 ? '' : 'en'} ansehen ${ANZ_ICON.pfeil}</button>`
            : '<span class="anz-bew-leer">Noch keine Bewerbungen</span>'}
        </p>
        <div class="anz-aktionen" role="group" aria-label="Aktionen für ${titel}">
          <button type="button" class="anz-aktion" data-edit="${job.id}">${ANZ_ICON.stift}<span>Bearbeiten</span></button>
          <button type="button" class="anz-aktion" data-duplicate="${job.id}">${ANZ_ICON.kopie}<span>Duplizieren</span></button>
          <a class="anz-aktion" data-aushang="${job.id}" href="aushang.html?id=${encodeURIComponent(job.id)}" target="_blank" rel="noopener" title="Ein Blatt mit QR-Code fürs Schaufenster">${ANZ_ICON.qr}<span>Aushang drucken</span></a>
          <button type="button" class="anz-aktion" data-pause="${job.id}" data-aktiv="${job.aktiv}">${job.aktiv ? ANZ_ICON.pause : ANZ_ICON.start}<span>${job.aktiv ? 'Pausieren' : 'Aktivieren'}</span></button>
          <button type="button" class="anz-aktion anz-aktion--loeschen" data-delete="${job.id}" data-bew="${anzahl}">${ANZ_ICON.muell}<span>Löschen</span></button>
        </div>
      </div>
    </article>`
}

async function ladeEigeneJobs() {
  const list = document.getElementById('meine-jobs')

  const { data: jobs, gestoert } = await hole(supabase
    .from('jobs')
    .select('*')
    .eq('firma_id', profile.id)
    .order('erstellt_am', { ascending: false }))

  // Wichtig für Firmen: "Störung" darf nie wie "deine Anzeigen sind weg"
  // aussehen – das wäre ein Grund, die Plattform nicht mehr zu nutzen.
  if (gestoert) {
    renderStats([], [])
    zeigeLadefehler(list, ladeEigeneJobs, 'Deine Anzeigen konnten gerade nicht geladen werden.')
    return
  }

  if (!jobs.length) {
    renderStats([], [])
    list.innerHTML = `
      <div class="empty-state">
        <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="6" y="14" width="36" height="26" rx="4"/><path d="M17 14v-3a4 4 0 014-4h6a4 4 0 014 4v3" stroke-linecap="round"/><path d="M6 24h36" /></svg>
        <p>Noch keine Anzeige veröffentlicht.</p>
        <p class="fehler-hinweis">Das Posten ist kostenlos und dauert wenige Minuten.</p>
        <div class="fehler-knoepfe">
          <button type="button" class="btn btn-green" id="leer-job-posten">Ersten Job posten</button>
        </div>
      </div>`
    document.getElementById('leer-job-posten')?.addEventListener('click', () => {
      document.querySelector('.sidebar-item[data-view="posten"]')?.click()
    })
    // Auch ohne Anzeige muss die Bewerbungsansicht etwas sagen. Vorher
    // sprang der Code hier heraus, ohne renderBewerbungen zu erreichen -
    // dort blieb dann die Platzhalterkarte stehen bzw. gar nichts, und
    // zwar dauerhaft. Eine Ansicht, die ewig lädt, sieht aus wie ein
    // Fehler der Seite.
    renderBewerbungen([], {})
    return
  }

  // '*' statt fester Spaltenliste: nimmt neue Spalten (z.B. lebenslauf_url) automatisch mit
  const { data: bewerbungen } = await supabase
    .from('bewerbungen')
    .select('*, bewerber:schueler_id(name, email, ort, alter_jahre, schule, klasse, foto_url, lebenslauf_bloecke, verifiziert, cv_design)')
    .in('job_id', jobs.map(j => j.id))
    .order('erstellt_am', { ascending: false })

  // Wer die Bewerbungen zu seinen Anzeigen oeffnet, hat sie gesehen.
  // Frueher hatte die Zeitleiste des Schuelers drei Schritte, aber nur
  // zwei Zustaende: "In Pruefung" wurde erst abgehakt, wenn die
  // Entscheidung schon gefallen war. Jetzt sieht er, dass seine
  // Bewerbung ueberhaupt angekommen ist - das ist der Punkt, an dem
  // man sonst anfaengt, an sich zu zweifeln.
  //
  // Leise: Solange supabase/bewerbung-stand.sql nicht eingespielt ist,
  // gibt es die Spalte nicht. Das darf hier nichts kaputt machen.
  const ungesehen = (bewerbungen || [])
    .filter(b => b.angesehen_am === null || b.angesehen_am === undefined)
    .map(b => b.id)
  if (ungesehen.length) {
    supabase.from('bewerbungen')
      .update({ angesehen_am: new Date().toISOString() })
      .in('id', ungesehen)
      .then(() => {}, () => {})
  }

  // Fotos der Bewerber liegen privat - erst signierte Adressen holen.
  initBilder(supabase)
  await bilderVorbereiten((bewerbungen || []).map(b => b.bewerber?.foto_url))

  renderStats(jobs, bewerbungen || [])
  const offen = (bewerbungen || []).filter(b => (b.status || 'ausstehend') === 'ausstehend').length
  document.getElementById('badge-bewerbungen').textContent = offen > 0 ? offen : ''

  const bewerberByJob = {}
  ;(bewerbungen || []).forEach(b => {
    if (!bewerberByJob[b.job_id]) bewerberByJob[b.job_id] = []
    bewerberByJob[b.job_id].push(b)
  })

  list.innerHTML = jobs.map((job, i) => anzeigeKarte(job, bewerberByJob[job.id] || [], i)).join('')

  // Die Bewerber stehen seit dem 2.9.2026 in EIGENER Ansicht. Vorher
  // steckten sie in der Anzeigenliste - die Ansicht hiess selbst "Meine
  // Jobs & Bewerber". Zwei Aufgaben in einer Ansicht, und mit mehreren
  // Anzeigen wurde daraus eine Wand.
  renderBewerbungen(jobs, bewerberByJob)

  const bewListe = document.getElementById('bewerbungen-liste')

  // Von der Anzeige zu ihren Bewerbungen springen.
  list.querySelectorAll('[data-zu-bewerbungen]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelector('.sidebar-item[data-view="bewerbungen"]')?.click()
    })
  })

  list.querySelectorAll('[data-edit]').forEach(btn => {
    btn.addEventListener('click', () => {
      const job = jobs.find(j => j.id === btn.dataset.edit)
      starteBearbeitung(job)
    })
  })
  list.querySelectorAll('[data-delete]').forEach(btn => {
    btn.addEventListener('click', () => loescheJob(btn.dataset.delete, btn))
  })
  list.querySelectorAll('[data-pause]').forEach(btn => {
    btn.addEventListener('click', async () => {
      btn.disabled = true
      const neuerWert = btn.dataset.aktiv !== 'true'
      const { error } = await supabase.from('jobs').update({ aktiv: neuerWert }).eq('id', btn.dataset.pause)
      if (error) {
        toast(verstaendlich(error), 'fehler')
        btn.disabled = false
        return
      }
      await ladeEigeneJobs()
    })
  })
  list.querySelectorAll('[data-verlaengern]').forEach(btn => {
    btn.addEventListener('click', async () => {
      btn.disabled = true
      const { error } = await supabase.from('jobs')
        .update({ bestaetigt_am: new Date().toISOString() }).eq('id', btn.dataset.verlaengern)
      if (error) {
        toast(verstaendlich(error), 'fehler')
        btn.disabled = false
        return
      }
      toast(`Verlängert – die Anzeige ist wieder ${LAUFZEIT_TAGE} Tage online.`)
      await ladeEigeneJobs()
    })
  })
  list.querySelectorAll('[data-duplicate]').forEach(btn => {
    btn.addEventListener('click', () => {
      const job = jobs.find(j => j.id === btn.dataset.duplicate)
      if (!job) return
      starteBearbeitung(job)
      editingJobId = null // Kopie: speichert als NEUEN Job
      document.querySelector('#job-form button[type=submit]').textContent = 'Als neuen Job posten'
      document.getElementById('cancel-edit-btn').style.display = 'inline-block'
      toast('Kopie im Formular – anpassen und posten!')
    })
  })
  bewListe.querySelectorAll('[data-pdf-id]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const b = (bewerbungen || []).find(x => x.id === btn.dataset.pdfId)
      if (!b) return
      btn.disabled = true
      const vorher = btn.innerHTML
      btn.textContent = 'Wird geladen...'
      // Bevorzugt: das bei der Bewerbung angehängte PDF (Snapshot bzw. eigene Datei)
      if (b.lebenslauf_url) {
        const { data, error } = await supabase.storage.from('zeugnisse').createSignedUrl(b.lebenslauf_url, 60)
        btn.disabled = false
        btn.innerHTML = vorher
        if (!error && data?.signedUrl) { window.open(data.signedUrl, '_blank'); return }
        // Anhang nicht lesbar -> auf Live-Erzeugung zurückfallen
      }
      btn.textContent = 'Wird erstellt...'
      ladeLebenslaufAlsPdf({ ...b.bewerber, bloecke: b.bewerber.lebenslauf_bloecke, motivationsschreiben: b.motivationsschreiben }).finally(() => {
        btn.disabled = false
        btn.innerHTML = vorher
      })
    })
  })
  bewListe.querySelectorAll('[data-zeugnis-id]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const b = (bewerbungen || []).find(x => x.id === btn.dataset.zeugnisId)
      if (!b) return
      btn.disabled = true
      const vorher = btn.innerHTML
      btn.textContent = 'Lädt...'
      const { data, error } = await supabase.storage.from('zeugnisse').createSignedUrl(b.zeugnis_url, 60)
      btn.disabled = false
      btn.innerHTML = vorher
      if (error) {
        toast(verstaendlich(error), 'fehler')
        return
      }
      window.open(data.signedUrl, '_blank')
    })
  })
  // Eine Entscheidung schreiben. Die drei Spalten aus
  // supabase/bewerbung-stand.sql sind noch nicht eingespielt - PostgREST
  // weist ein Update auf eine unbekannte Spalte KOMPLETT zurueck. Ohne
  // diesen Rueckfall waeren Annehmen und Ablehnen ab sofort kaputt.
  // Ob der Grund dabei wirklich mitgeschrieben wurde, gibt die Funktion
  // zurueck - und zwar seit dem 11.9.2026.
  //
  // Vorher fiel er im Rueckfall still unter den Tisch. Die Firma las
  // beim Absagen "Der Schueler liest den Grund - das hilft ihm bei der
  // naechsten Bewerbung", waehlte sorgfaeltig, und danach stand
  // "Bewerber abgelehnt". Gespeichert war nur der Status. Am 11.9. in
  // der Datenbank nachgesehen: `absage_grund` gibt es dort bis heute
  // nicht, der Rueckfall ist also nicht der Ausnahme-, sondern der
  // Normalfall. Wir haben eine Firma um Sorgfalt gebeten und das
  // Ergebnis weggeworfen.
  async function schreibeEntscheidung(id, wert, grund) {
    const voll = { status: wert, entschieden_am: new Date().toISOString() }
    if (wert === 'abgelehnt' && grund) voll.absage_grund = grund

    const { error } = await supabase.from('bewerbungen').update(voll).eq('id', id)
    if (!error) return { error: null, grundGespeichert: Boolean(grund) }

    // PGRST204: Spalte gibt es nicht. Dann wenigstens den Status setzen.
    if (error.code === 'PGRST204' || /column .* does not exist/i.test(error.message || '')) {
      const { error: nurStatus } = await supabase
        .from('bewerbungen').update({ status: wert }).eq('id', id)
      return { error: nurStatus, grundGespeichert: false }
    }
    return { error, grundGespeichert: false }
  }

  // Verdrahtet die Entscheidungsknoepfe. Wird auch auf die Grund-Auswahl
  // angewendet, die beim Ablehnen an ihre Stelle tritt - deshalb eine
  // eigene Funktion und keine Schleife an Ort und Stelle.
  function verdrahteStatus(wurzel) {
    wurzel.querySelectorAll('[data-status-id]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const wert = btn.dataset.statusWert

        // Ablehnen fragt zuerst nach dem Grund. Kein Popup - die Knopfreihe
        // wird durch die Gruende ersetzt, wie beim Loeschen mit zwei Klicks.
        //
        // Feste Gruende, kein Freitext: Eine Absage geht von einem
        // Erwachsenen an ein Kind. Ein offenes Feld waere derselbe Kanal
        // wie der Chat und braeuchte dieselbe Pruefung auf Kontaktdaten -
        // und es laesst den verletzenden Satz zu, den jemand im Aerger tippt.
        if (wert === 'abgelehnt' && !btn.dataset.grund) {
          const reihe = btn.parentElement
          reihe.innerHTML = `
            <p class="absage-frage">Warum sagst du ab? Der Schüler liest den Grund –
            das hilft ihm bei der nächsten Bewerbung.</p>
            ${ABSAGE_GRUENDE.map(g => `
              <button type="button" class="btn btn-outline absage-wahl"
                      data-status-id="${btn.dataset.statusId}" data-status-wert="abgelehnt"
                      data-grund="${g.schluessel}">${escapeHtml(g.fuerFirma)}</button>`).join('')}
            <button type="button" class="btn btn-outline absage-zurueck">Doch nicht</button>`
          reihe.classList.add('absage-gruende')
          reihe.querySelector('.absage-zurueck').addEventListener('click', () => ladeEigeneJobs())
          verdrahteStatus(reihe)
          return
        }

        btn.disabled = true
        const { error, grundGespeichert } = await schreibeEntscheidung(
          btn.dataset.statusId, wert, btn.dataset.grund)
        if (error) {
          toast(verstaendlich(error), 'fehler')
          btn.disabled = false
          return
        }
        // Der Schüler bekommt automatisch eine E-Mail (Edge Function
        // "mail-ereignis"). Den Grund trägt sie nicht - der steht beim
        // Schüler in „Bewerbungen". Deshalb hier auch keine Zusage, die
        // Mail werde ihn enthalten.
        toast(wert === 'angenommen'
          ? 'Bewerber angenommen ✓ – E-Mail geht automatisch raus'
          : grundGespeichert
            ? 'Bewerber abgelehnt – höfliche E-Mail geht raus, den Grund sieht er in seinen Bewerbungen.'
            : 'Bewerber abgelehnt – höfliche E-Mail geht raus. Deinen Grund konnten wir diesmal nicht speichern, der Schüler sieht ihn also nicht.')
        await ladeEigeneJobs()
      })
    })
  }
  verdrahteStatus(bewListe)
}

function statusLabel(status) {
  if (status === 'angenommen') return 'Angenommen'
  if (status === 'abgelehnt') return 'Abgelehnt'
  if (status === 'zurueckgezogen') return 'Zurückgezogen'
  return 'Offen'
}

// Die drei Zahlen ueber den Anzeigen (neu am 23.11.2026).
// "Aktive Jobs" zaehlte bis dahin ALLE Anzeigen, auch pausierte. Jetzt
// steht da, was wirklich online ist - und daneben, wie viele es insgesamt
// sind, damit keine Zahl ohne ihren Bezug dasteht.
function renderStats(jobs = [], bewerbungen = []) {
  const inPruefung = profile?.firma_status !== 'freigegeben'
  const online = inPruefung ? 0 : jobs.filter(j => j.aktiv && !ablauf(j).abgelaufen).length
  const offen = bewerbungen.filter(b => (b.status || 'ausstehend') === 'ausstehend').length
  const aufrufe = jobs.reduce((summe, j) => summe + (Number(j.aufrufe) || 0), 0)
  const kachel = (art, icon, zahl, name, zusatz) => `
    <div class="anz-stat anz-stat--${art}">
      <span class="anz-stat-icon" aria-hidden="true">${icon}</span>
      <b class="anz-stat-zahl">${zahl}</b>
      <span class="anz-stat-name">${name}</span>
      <span class="anz-stat-zusatz">${zusatz}</span>
    </div>`
  document.getElementById('stats-row').innerHTML =
    kachel('online', ANZ_ICON.signal, online, online === 1 ? 'Anzeige online' : 'Anzeigen online',
      inPruefung && jobs.length ? 'sichtbar nach der Freigabe' : `von ${jobs.length} insgesamt`)
    + kachel('bewerbungen', ANZ_ICON.post, bewerbungen.length, bewerbungen.length === 1 ? 'Bewerbung' : 'Bewerbungen',
      offen ? `${offen} ${offen === 1 ? 'wartet' : 'warten'} auf Antwort` : (bewerbungen.length ? 'alle beantwortet' : 'noch keine eingegangen'))
    + kachel('aufrufe', ANZ_ICON.auge, aufrufe.toLocaleString('de-DE'), 'Aufrufe', 'über alle Anzeigen')
}

function escapeHtml(str) {
  const div = document.createElement('div')
  div.textContent = str
  return div.innerHTML
}

init()

/* ---------- LIVE-VORSCHAU beim Posten (24.11.2026) ----------
   Firmen sahen bisher erst nach dem Veroeffentlichen, wie ihre Anzeige
   bei Schuelern aussieht. Jetzt steht daneben dieselbe Karte wie in der
   Jobboerse (jobKarteHtml aus js/job-karte.js) - keine Nachbildung, die
   irgendwann abweicht. */
function zeigeVorschau() {
  zeigeArbeitszeitWarnung()
  const karte = document.getElementById('pv-karte')
  if (!karte || !profile) return
  const d = sammleFormular()
  const job = {
    ...d,
    id: 'vorschau',
    titel: d.titel?.trim() || 'Dein Job-Titel',
    ort: d.ort?.trim() || 'Dein Ort',
    firma_name: profile.name || '',
    erstellt_am: new Date().toISOString(),
  }
  karte.innerHTML = jobKarteHtml(job, {})
  // Die Vorschau fuehrt nirgendwohin: Klick-Merkmale der Karte entfernen,
  // damit sie nicht klickbar aussieht (tests/job-karte.spec.js).
  karte.querySelectorAll('[data-detail]').forEach(el => {
    el.removeAttribute('data-detail')
    el.classList.remove('job-card--clickable')
  })
  const teile = zerlegeBeschreibung(d.beschreibung)
  const abschnitte = ABSCHNITTE.filter(a => teile[a.schluessel])
  document.getElementById('pv-details').innerHTML = abschnitte.length
    ? abschnitte.map(a => `<div class="pv-abschnitt"><h3>${escapeHtml(a.titel)}</h3><p>${escapeHtml(teile[a.schluessel])}</p></div>`).join('')
    : '<p class="pv-leer">Die Beschreibung entsteht in Schritt 5 aus drei kurzen Antworten.</p>'
}

/* ---------- FIRMENPROFIL: wie vollstaendig? (24.11.2026) ----------
   Ein Schueler (und seine Eltern) entscheidet an Name, Logo und ein paar
   Saetzen, ob er sich bewirbt. Die Liste sagt der Firma, was noch fehlt. */
const FIRMA_SYMBOL = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 21h18M5 21V7l7-4 7 4v14"/><path d="M9 21v-6h6v6M9 10h.01M15 10h.01"/></svg>'

function zeigeProfilStand() {
  const liste = document.getElementById('profil-stand-liste')
  if (!liste || !profile) return
  const punkte = [
    { text: 'Name geprüft', fertig: profile.firma_status === 'freigegeben', hinweis: 'Prüfen wir nach der Anmeldung' },
    { text: 'Standort', fertig: Boolean(profile.ort?.trim()) },
    { text: 'Logo', fertig: Boolean(profile.foto_url) },
    { text: '„Wer ihr seid“', fertig: Boolean(profile.ueber_mich?.trim()) },
  ]
  const fertig = punkte.filter(p => p.fertig).length
  document.getElementById('profil-stand-fill').style.width = Math.round(fertig / punkte.length * 100) + '%'
  document.getElementById('profil-stand-zahl').textContent = `${fertig} von ${punkte.length}`
  const haken = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>'
  const kreis = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="8"/></svg>'
  liste.innerHTML = punkte.map(p => `<li class="${p.fertig ? 'fertig' : ''}">${p.fertig ? haken : kreis}<span>${p.text}${!p.fertig && p.hinweis ? ` <small>${p.hinweis}</small>` : ''}</span></li>`).join('')
  const link = document.getElementById('profil-oeffentlich')
  if (link) {
    link.hidden = profile.firma_status !== 'freigegeben'
    link.href = `firma.html?id=${encodeURIComponent(profile.id)}`
  }
}
