import { supabase } from './supabase.js'
import { hole, zeigeLadefehler, verstaendlich } from './zustand.js'
import { requireAuth, logout } from './session.js'
import { dokumentPfad, pfadAusUrl, pruefeDatei, pruefeFuerBucket, verwaisterPfad } from './dokument-pfad.js'
import { verkleinereBild } from './bild-verkleinern.js'
import { ICONS } from './icons.js'
import { ladeLebenslaufAlsPdf, erzeugeLebenslaufPdf, lebenslaufAlsBlob } from './pdf.js'
import { initSidebar, oeffneAnsichtAusAdresse } from './sidebar.js'
import { toast } from './toast.js'
import { initGlocke } from './notifications.js'
import { geocode, distanzKm, uebernehmeKoordinaten } from './geo.js'
import { passtZurSuche } from './suche.js'
import { MIN_ALTER, pruefeGeburtsdatum, alterAusGeburtsdatum, geburtsdatumGrenzen } from './jugendschutz.js'
import { jobKarteHtml, lohnText, beschreibungHtml } from './job-karte.js'
import { absageTextFuerSchueler, kurzesDatum } from './absage.js'
import { oeffneMeldeDialog, meldeButtonHtml } from './melden.js'
import { fragenFuer, baueAnschreiben, pruefeAnschreiben } from './anschreiben.js'
import { sichereMediaUrl } from './sicher.js'
import { initBilder, bilderVorbereiten, anzeigeUrl, speicherVerweis, pfadAusVerweis } from './bilder.js'
import { initJobAlarm } from './job-alarm.js'
import { initKontoLoeschen } from './konto-loeschen.js'
import { waehleAehnliche, ladeKandidaten } from './aehnliche-jobs.js'

let profile
let bloecke = []
let aktuelleBewerbung = null // { jobId, btn, zeugnisDatei }
let alleJobs = []
let beworbenIds = new Set()
let gemerkteIds = new Set()
let nurGemerkte = false
let bewerbungsStatus = {}

async function init() {
  profile = await requireAuth('schueler')
  initBilder(supabase)
  if (profile) await bilderVorbereiten([profile.foto_url, ...(profile.lebenslauf_bloecke || []).map(b => b.bild_url)])
  if (!profile) return

  document.getElementById('user-name').textContent = profile.name || 'Schüler'
  document.getElementById('logout-btn').addEventListener('click', logout)

  initSidebar(zeigeView)
  document.querySelector('[data-mb-zu-jobs]')?.addEventListener('click', () =>
    document.querySelector('.sidebar-item[data-view="jobs"]')?.click())
  aktualisiereSidebarUser()
  zeigeAdminLink()

  // Profil
  document.getElementById('profile-name').value = profile.name || ''
  initGeburtsdatum()
  document.getElementById('profile-ort').value = profile.ort || ''
  document.getElementById('profile-form').addEventListener('submit', speichereProfil)

  // Lebenslauf
  document.getElementById('cv-schule').value = profile.schule || ''
  document.getElementById('cv-klasse').value = profile.klasse || ''
  document.getElementById('cv-schule').addEventListener('input', renderCvPreview)
  document.getElementById('cv-klasse').addEventListener('change', renderCvPreview)
  setzePhotoPreview(profile.foto_url)

  bloecke = Array.isArray(profile.lebenslauf_bloecke) && profile.lebenslauf_bloecke.length
    ? profile.lebenslauf_bloecke
    : [
        { id: cryptoId(), typ: 'text', titel: 'Über mich', inhalt: '' },
        { id: cryptoId(), typ: 'text', titel: 'Erfahrung', inhalt: '' }
      ]

  // Ungespeicherten Entwurf aus dem Browser wiederherstellen (falls vorhanden)
  const wiederhergestellt = ladeEntwurf()

  document.querySelectorAll('.block-add-btn').forEach(btn => {
    btn.addEventListener('click', () => neuerBlock(btn.dataset.add, btn.dataset.titel, btn.dataset.platzhalter))
  })

  document.querySelectorAll('.cv-template-chip').forEach(chip => {
    chip.addEventListener('click', () => wendeVorlageAn(chip.dataset.vorlage))
  })

  document.getElementById('cv-save-btn').addEventListener('click', speichereLebenslauf)
  document.getElementById('cv-foto-btn').addEventListener('click', () => document.getElementById('cv-foto').click())
  document.getElementById('cv-foto').addEventListener('change', ladeFotoHoch)
  document.getElementById('cv-download-btn').addEventListener('click', () => {
    ladeLebenslaufAlsPdf({
      ...profile,
      schule: document.getElementById('cv-schule').value,
      klasse: document.getElementById('cv-klasse').value,
      bloecke,
      cv_design: cvDesign
    })
  })
  initPdfDesignAuswahl()

  // Verifizierung
  document.getElementById('ausweis-btn').addEventListener('click', () => document.getElementById('ausweis-datei').click())
  document.getElementById('ausweis-datei').addEventListener('change', (e) => ladeVerifizierungsDokument(e, 'ausweis', 'schuelerausweis_url'))
  document.getElementById('bestaetigung-btn').addEventListener('click', () => document.getElementById('bestaetigung-datei').click())
  document.getElementById('bestaetigung-datei').addEventListener('change', (e) => ladeVerifizierungsDokument(e, 'bestaetigung', 'schulbestaetigung_url'))

  // Bewerbungs-Modal
  document.getElementById('bewerbung-close').addEventListener('click', schliesseModal)
  document.getElementById('bewerbung-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'bewerbung-overlay') schliesseModal()
  })
  document.getElementById('bewerbung-form').addEventListener('submit', sendeBewerbung)
  document.getElementById('coach-auf').addEventListener('click', () => {
    const inhalt = document.getElementById('coach-inhalt')
    const auf = inhalt.hidden
    inhalt.hidden = !auf
    document.getElementById('coach-auf').setAttribute('aria-expanded', String(auf))
    if (auf) document.querySelector('#coach-fragen textarea')?.focus()
  })
  document.getElementById('coach-uebernehmen').addEventListener('click', coachUebernehmen)
  document.getElementById('bewerbung-motivation').addEventListener('input', zeigeCoachRueckmeldung)
  initCvWahl()
  document.getElementById('bewerbung-zeugnis-btn').addEventListener('click', () => document.getElementById('bewerbung-zeugnis').click())
  document.getElementById('bewerbung-zeugnis').addEventListener('change', (e) => {
    aktuelleBewerbung.zeugnisDatei = e.target.files[0]
    document.getElementById('bewerbung-zeugnis-status').textContent = e.target.files[0]?.name || 'Kein Zeugnis ausgewählt'
  })

  document.getElementById('detail-close').addEventListener('click', () => {
    document.getElementById('job-detail-overlay').classList.remove('open')
  })
  document.getElementById('job-detail-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'job-detail-overlay') e.target.classList.remove('open')
  })

  renderVerifyStatus()
  await bilderVorbereiten(bloecke.map(b => b.bild_url))
  renderBlockEditor()
  renderCvPreview()

  document.getElementById('filter-suche').addEventListener('input', wendeJobFilterAn)
  document.getElementById('filter-ort').addEventListener('input', wendeJobFilterAn)
  document.getElementById('filter-gehalt').addEventListener('change', wendeJobFilterAn)
  document.getElementById('filter-kategorie').addEventListener('change', wendeJobFilterAn)
  document.getElementById('filter-arbeitszeit').addEventListener('change', wendeJobFilterAn)
  document.getElementById('sortierung').addEventListener('change', wendeJobFilterAn)

  // Umkreis-Slider nur zeigen, wenn Wohnort-Koordinaten bekannt sind
  if (profile.lat != null && profile.lon != null) {
    document.getElementById('radius-row').style.display = 'block'
    document.getElementById('radius-ort').textContent = profile.ort || 'deinem Ort'
    const slider = document.getElementById('filter-radius')
    slider.addEventListener('input', () => {
      const v = parseInt(slider.value)
      document.getElementById('radius-wert').textContent = v === 0 ? 'Egal' : v + ' km'
      wendeJobFilterAn()
    })
  }
  initFilterPanel()
  document.getElementById('merkliste-toggle').addEventListener('click', () => {
    nurGemerkte = !nurGemerkte
    const btn = document.getElementById('merkliste-toggle')
    btn.textContent = nurGemerkte ? '♥ Nur Gemerkte' : '♡ Nur Gemerkte'
    btn.setAttribute('aria-pressed', nurGemerkte)
    btn.classList.toggle('btn-green', nurGemerkte)
    btn.classList.toggle('btn-outline', !nurGemerkte)
    wendeJobFilterAn()
  })

  // Vor den Jobs rendern, nicht danach: Sonst erscheint die Box erst, wenn
  // die Job-Liste schon steht, und schiebt die ganze Seite nach unten
  // (gemessener Layout-Sprung von 0,14). Der zweite Aufruf in ladeJobs()
  // aktualisiert danach nur noch ein Haekchen - gleiche Hoehe, kein Sprung.
  renderOnboarding()

  // Die Glocke VOR dem Warten auf die Jobs starten: Sie braucht nur die
  // eigene Profil-ID und kann parallel laufen. Vorher stand sie dahinter
  // und verlaengerte die Kette um rund eine Sekunde.
  initGlocke({
    rolle: 'schueler',
    profileId: profile.id,
    onNavigate: (ziel) => document.querySelector(`.sidebar-item[data-view="${ziel}"]`)?.click()
  })

  await ladeJobs()
  // Aus einer E-Mail: direkt in die genannte Ansicht (siehe js/sidebar.js).
  oeffneAnsichtAusAdresse()
  await oeffneGeteilteAnzeige()

  // Nach den Jobs: Die Alarm-Karte sitzt unter der Liste, muss also
  // nicht auf den ersten Blick da sein. Laeuft die Abfrage schief -
  // etwa weil die Tabelle noch fehlt -, bleibt die Karte verborgen.
  initJobAlarm(profile, aktuelleFilter)
  initKontoLoeschen()
}

/* ---------- CV-VORLAGEN & FORMULIERUNGSHILFE ---------- */

const CV_VORLAGEN = {
  'erster-job': [
    { typ: 'text', titel: 'Über mich', inhalt: 'Ich bin motiviert, lerne schnell und suche meinen ersten Nebenjob, um eigenes Geld zu verdienen und Erfahrung zu sammeln.' },
    { typ: 'skills', titel: 'Fähigkeiten', tags: 'Zuverlässig, Pünktlich, Freundlich, Lernbereit' },
    { typ: 'text', titel: 'Erfahrung', inhalt: 'Noch keine Berufserfahrung – dafür packe ich zu Hause regelmäßig mit an (z.B. Einkaufen, Aufräumen, auf Geschwister aufpassen).' }
  ],
  'nachhilfe': [
    { typ: 'text', titel: 'Über mich', inhalt: 'Ich erkläre gerne und habe Geduld – besonders in Mathe und Deutsch helfe ich jüngeren Schülern gern weiter.' },
    { typ: 'skills', titel: 'Stärkste Fächer', tags: 'Mathe, Deutsch, Englisch' },
    { typ: 'text', titel: 'Erfahrung', inhalt: 'Ich habe schon meinen Geschwistern und Mitschülern bei Hausaufgaben geholfen und sie auf Prüfungen vorbereitet.' },
    { typ: 'skills', titel: 'Fähigkeiten', tags: 'Geduldig, Erklärt verständlich, Zuverlässig' }
  ],
  'praktisch': [
    { typ: 'text', titel: 'Über mich', inhalt: 'Ich arbeite gerne praktisch und mit den Händen – ob Garten, Haushalt oder Botengänge, auf mich ist Verlass.' },
    { typ: 'skills', titel: 'Fähigkeiten', tags: 'Körperlich fit, Sorgfältig, Selbstständig, Pünktlich' },
    { typ: 'text', titel: 'Erfahrung', inhalt: 'Regelmäßige Gartenarbeit bei Nachbarn, Einkäufe für die Familie und kleinere Reparaturen zu Hause.' }
  ],
  'komplett': [
    { typ: 'text', titel: 'Über mich', inhalt: '', platzhalter: '2–3 Sätze: Wer bist du, was macht dich aus, warum suchst du einen Nebenjob?' },
    { typ: 'text', titel: 'Ausbildung & Praktika', inhalt: '', platzhalter: 'Schule, Klasse, ggf. Schülerpraktikum mit Zeitraum' },
    { typ: 'skillbar', titel: 'Fähigkeiten', skills: [{ name: 'Zuverlässigkeit', wert: 90 }, { name: 'Teamarbeit', wert: 70 }] },
    { typ: 'sprachen', titel: 'Sprachen', sprachen: [{ name: 'Deutsch', niveau: 'Muttersprache' }, { name: 'Englisch', niveau: 'B1' }] },
    { typ: 'text', titel: 'Ehrenamt & Engagement', inhalt: '', platzhalter: 'Verein, AG, Klassensprecher, Nachbarschaftshilfe …' },
    { typ: 'skills', titel: 'Interessen', tags: '' },
    { typ: 'text', titel: 'Verfügbarkeit', inhalt: '', platzhalter: 'z.B. Mo–Fr ab 15 Uhr, Wochenende flexibel, Ferien ganztags' },
    { typ: 'text', titel: 'Mobilität', inhalt: '', platzhalter: 'z.B. Fahrrad, Bus & Bahn, Mofa-Führerschein' }
  ]
}

const FORMULIERUNGS_BEISPIELE = [
  'Ich bin ein offener und freundlicher Mensch, der gerne Neues lernt.',
  'Auf mich kann man sich verlassen – wenn ich etwas zusage, halte ich es.',
  'In meiner Freizeit mache ich Sport im Verein, dadurch bin ich teamfähig und diszipliniert.',
  'Ich übernehme gerne Verantwortung und arbeite sorgfältig.',
  'Ich bleibe auch bei stressigen Aufgaben ruhig und behalte den Überblick.',
  'Mit Kunden und älteren Menschen gehe ich respektvoll und geduldig um.',
  'Neue Aufgaben muss man mir nur einmal zeigen – dann klappt es.',
  'Ich bin körperlich fit und packe gerne mit an.',
  'Pünktlichkeit ist für mich selbstverständlich – ich plane immer Puffer ein.',
  'Ich frage lieber einmal mehr nach, bevor ich etwas falsch mache.',
  'Als Klassensprecher habe ich gelernt, Verantwortung für andere zu übernehmen.',
  'Durch mein Hobby kenne ich mich gut mit Technik und Computern aus.'
]

function wendeVorlageAn(name) {
  const vorlage = CV_VORLAGEN[name]
  if (!vorlage) return
  bloecke = vorlage.map(b => ({ ...b, id: cryptoId() }))
  renderBlockEditor()
  renderCvPreview()
}

function zeigeView(view) {
  // Lebenslauf hat jetzt eine eigene, konzentrierte Seite
  if (view === 'lebenslauf') { location.href = 'lebenslauf.html'; return }
  document.querySelectorAll('.dashboard-view').forEach(v => v.classList.remove('active'))
  document.getElementById('view-' + view).classList.add('active')
  if (view === 'lebenslauf') renderCvPreview()
  if (view === 'abzeichen') renderAbzeichen()
  if (view === 'bewerbungen') renderMeineBewerbungen()
}

// Den Chat gibt es seit dem 22.11.2026 nicht mehr (Sanads Entscheidung,
// supabase/chat-abschaffen.sql): Ein Kanal, in dem ein Erwachsener einem
// Kind frei schreibt, kann zu Skandalen fuehren. Wie bei den grossen
// Jobboersen meldet sich nach einer Zusage die Firma - per Telefon (wenn
// beim Bewerben angegeben) oder E-Mail.

/* ---------- ANSCHREIBEN-COACH ----------
   Vorher warf ein Knopf einen von drei fertigen Beispieltexten ins Feld.
   Bei fuenf Bewerbern bekam der Arbeitgeber fuenfmal denselben Text -
   ein Anschreiben, das nichts ueber den Absender verraet, ist wertlos.
   Und `fuer-firmen.html` verspricht "Bewerbungen mit Substanz".
   Jetzt: drei kurze Fragen, der Text entsteht aus den eigenen Antworten.
   Das Geruest ist von uns, der Inhalt von ihm.
   Fragen und Zusammenbau stehen in js/anschreiben.js. */

// Merkt sich den zuletzt erzeugten Text, damit ein selbst geschriebener
// nie ohne Nachfrage ueberschrieben wird.
let letzterCoachText = ''
let coachUeberschreiben = false

function baueCoachFragen(job) {
  const box = document.getElementById('coach-fragen')
  if (!box) return
  box.innerHTML = fragenFuer(job).map((f, i) => `
    <div class="coach-frage">
      <label for="coach-${f.id}"><span class="coach-nr">${i + 1}</span>${escapeHtml(f.frage)}</label>
      <textarea id="coach-${f.id}" data-coach="${f.id}" rows="2" placeholder="Deine Antwort"></textarea>
      <p class="coach-hinweis">${escapeHtml(f.hinweis)}</p>
    </div>`).join('')
}

function coachAntworten() {
  const antworten = {}
  document.querySelectorAll('#coach-fragen [data-coach]').forEach(el => {
    antworten[el.dataset.coach] = el.value
  })
  return antworten
}

function coachUebernehmen() {
  const feld = document.getElementById('bewerbung-motivation')
  const text = baueAnschreiben({
    antworten: coachAntworten(),
    job: aktuelleBewerbung.job || {},
    name: profile.name || ''
  })

  if (!text) {
    toast('Beantworte erst mindestens eine Frage - daraus entsteht der Text.', 'info')
    return
  }

  // Einen selbst geschriebenen Text nie ohne Nachfrage ueberschreiben.
  if (feld.value.trim() && feld.value.trim() !== letzterCoachText.trim() && !coachUeberschreiben) {
    coachUeberschreiben = true
    toast('Du hast schon etwas geschrieben. Nochmal klicken, um es zu ersetzen.', 'info')
    return
  }
  coachUeberschreiben = false

  letzterCoachText = text
  feld.value = text
  zeigeCoachRueckmeldung()
  feld.focus()
  feld.setSelectionRange(feld.value.length, feld.value.length)
}

function zeigeCoachRueckmeldung() {
  const box = document.getElementById('coach-rueckmeldung')
  if (!box) return
  const punkte = pruefeAnschreiben(
    document.getElementById('bewerbung-motivation').value,
    aktuelleBewerbung.job || {}
  )
  box.innerHTML = punkte.map(p =>
    `<p class="coach-punkt coach-punkt--${p.art}">${escapeHtml(p.text)}</p>`).join('')
}


/* ---------- PDF-DESIGN-AUSWAHL ---------- */

let cvDesign = { layout: 'klassisch', farbe: 'gruen' }

function initPdfDesignAuswahl() {
  const row = document.getElementById('pdf-design-row')
  if (!row) return
  const key = 'cv-design-' + profile.id
  if (profile.cv_design?.layout) cvDesign = profile.cv_design // DB-Wert (geräteübergreifend)
  try {
    const gespeichert = JSON.parse(localStorage.getItem(key) || 'null')
    if (gespeichert?.layout) cvDesign = gespeichert // lokaler Cache gewinnt
  } catch { /* defekter Eintrag -> Standard */ }

  const zeigeAuswahl = () => {
    row.querySelectorAll('[data-pdf-layout]').forEach(b =>
      b.classList.toggle('active', b.dataset.pdfLayout === cvDesign.layout))
    row.querySelectorAll('[data-pdf-farbe]').forEach(b =>
      b.classList.toggle('active', b.dataset.pdfFarbe === cvDesign.farbe))
  }
  zeigeAuswahl()

  row.querySelectorAll('[data-pdf-layout]').forEach(b => b.addEventListener('click', () => {
    cvDesign = { ...cvDesign, layout: b.dataset.pdfLayout }
    localStorage.setItem(key, JSON.stringify(cvDesign))
    zeigeAuswahl()
  }))
  row.querySelectorAll('[data-pdf-farbe]').forEach(b => b.addEventListener('click', () => {
    cvDesign = { ...cvDesign, farbe: b.dataset.pdfFarbe }
    localStorage.setItem(key, JSON.stringify(cvDesign))
    zeigeAuswahl()
  }))
}

/* ---------- ONBOARDING-CHECKLISTE ---------- */

function renderOnboarding() {
  const box = document.getElementById('onboarding-box')
  if (!box) return
  const wegKey = 'onboarding-weg-' + profile.id
  if (localStorage.getItem(wegKey)) { box.innerHTML = ''; return }

  const schritte = [
    { name: 'Profil ausfüllen', hinweis: 'Ort & Alter angeben', fertig: Boolean(profile.ort && profile.alter_jahre), view: 'profil' },
    { name: 'Profilfoto hochladen', hinweis: 'Gesicht zeigen schafft Vertrauen', fertig: Boolean(profile.foto_url), view: 'profil' },
    { name: 'Lebenslauf erstellen', hinweis: 'Mit Vorlage in 2 Minuten', fertig: lebenslaufVollstaendig(), view: 'lebenslauf' },
    { name: 'Verifizieren lassen', hinweis: 'Schülerausweis hochladen', fertig: Boolean(profile.verifiziert || profile.schuelerausweis_url || profile.schulbestaetigung_url), view: 'verifizierung' },
    { name: 'Erste Bewerbung senden', hinweis: 'Unten wartet dein Match', fertig: beworbenIds.size >= 1, view: 'jobs' }
  ]
  const erledigt = schritte.filter(s => s.fertig).length
  if (erledigt === schritte.length) { box.innerHTML = ''; localStorage.setItem(wegKey, '1'); return }

  box.innerHTML = `
    <div class="onboard-card">
      <div class="onboard-kopf">
        <b>🚀 Deine ersten Schritte (${erledigt}/${schritte.length})</b>
        <button type="button" class="onboard-weg" title="Ausblenden">✕</button>
      </div>
      <div class="onboard-balken"><div class="onboard-balken-voll" style="width:${Math.round(erledigt / schritte.length * 100)}%"></div></div>
      <div class="onboard-schritte">
        ${schritte.map(s => `
          <button type="button" class="onboard-schritt ${s.fertig ? 'fertig' : ''}" data-onboard-view="${s.view}" ${s.fertig ? 'disabled' : ''}>
            <span class="onboard-check">${s.fertig ? '✓' : ''}</span>
            <span><b>${s.name}</b><small>${s.hinweis}</small></span>
          </button>`).join('')}
      </div>
    </div>`

  box.querySelector('.onboard-weg').addEventListener('click', () => {
    localStorage.setItem(wegKey, '1')
    box.innerHTML = ''
  })
  box.querySelectorAll('[data-onboard-view]').forEach(btn => {
    btn.addEventListener('click', () => {
      const view = btn.dataset.onboardView
      if (view === 'jobs') document.getElementById('jobs-grid')?.scrollIntoView({ behavior: 'smooth' })
      else document.querySelector(`.sidebar-item[data-view="${view}"]`)?.click()
    })
  })
}

/* ---------- MEINE BEWERBUNGEN ---------- */
//
// Neu gestaltet am 23.11.2026 (Sanad: "zu schlicht, unuebersichtlich").
// Was gleich geblieben ist und bleiben muss:
//   - dieselbe Abfrage (eigene Bewerbungen, Job eingebettet) - die Rechte
//     regelt weiter die Datenbank
//   - die Zustaende kommen NUR aus den echten Spalten: status
//     (ausstehend/angenommen/abgelehnt) und angesehen_am. Einen Status
//     "Vorstellungsgespraech" gibt es in der Datenbank nicht, also auch
//     hier nicht.
//   - Zeitleiste, Zusage- und Absage-Kasten mit ihren Texten
// Neu: Firmenlogo (aus der oeffentlichen Sicht firmen_oeffentlich), Filter,
// Sortierung, Status-Abzeichen, "Was du geschickt hast" zum Aufklappen.

const MB_ICON = {
  stapel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/></svg>',
  uhr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  stern: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3.5 2.6 5.3 5.9.9-4.2 4.1 1 5.8L12 16.9l-5.3 2.7 1-5.8-4.2-4.1 5.9-.9z"/></svg>',
  gesendet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 3 10 14"/><path d="M21 3 14.5 21l-4.5-7-7-4.5z"/></svg>',
  angesehen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  zusage: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.6 2.6L16 9.6"/></svg>',
  absage: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg>',
  kalender: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  pfeil: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  ende: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12h8"/></svg>',
}

const MB_STAND = {
  gesendet:  { label: 'Gesendet',  icon: MB_ICON.gesendet },
  angesehen: { label: 'Angesehen', icon: MB_ICON.angesehen },
  zusage:    { label: 'Zusage',    icon: MB_ICON.zusage },
  absage:    { label: 'Absage',    icon: MB_ICON.absage },
  beendet:   { label: 'Beendet',   icon: MB_ICON.ende },
  zurueckgezogen: { label: 'Zurückgezogen', icon: MB_ICON.ende },
}

const MB_FILTER = [
  { key: 'alle',    label: 'Alle',    passt: () => true },
  { key: 'offen',   label: 'Offen',   passt: b => istOffen(b) },
  { key: 'zusagen', label: 'Zusagen', passt: b => b.status === 'angenommen' },
  { key: 'absagen', label: 'Absagen', passt: b => b.status === 'abgelehnt' },
]

let meineBewerbungen = []
let mbFirmen = new Map()
let mbFilter = 'alle'
let mbSortierung = 'neu'
// Neueste freie Anzeigen fuer "Aehnliche Jobs" bei Absage/beendet (2.12.2026).
let mbKandidaten = []

function istEntschieden(b) {
  return b.status === 'angenommen' || b.status === 'abgelehnt'
}

// Gibt es die Anzeige noch? (2.12.2026)
//   'geloescht' - job_id ist leer: Die Firma hat die Anzeige geloescht
//                 (bewerbung-bleibt.sql setzt sie dann auf NULL). Die Firma
//                 sieht die Bewerbung nicht mehr - es kommt keine Antwort.
//   'weg'       - job_id steht noch, aber die Anzeige ist nicht mehr zu
//                 lesen: pausiert oder nach 60 Tagen abgelaufen
//                 (anzeigen-ablauf.sql). Die Firma KANN noch antworten.
//   'da'        - alles normal.
// Vorher stand bei beidem ewig "Antwort steht aus".
function anzeigeZustand(b) {
  if (!b.job_id) return 'geloescht'
  if (!b.job || b.job.aktiv === false) return 'weg'
  return 'da'
}

function istOffen(b) {
  return !istEntschieden(b) && b.status !== 'zurueckgezogen' && anzeigeZustand(b) === 'da'
}

// Zurueckziehen (2.12.2026, supabase/bewerbung-zurueckziehen.sql): solange
// die Firma nicht abgesagt hat und die Anzeige nicht geloescht ist.
function kannZurueckziehen(b) {
  const status = b.status || 'ausstehend'
  return Boolean(b.job_id) && (status === 'ausstehend' || status === 'angenommen')
}

// Der eine Zustand, den das Abzeichen zeigt - nur aus echten Spalten.
function bewerbungsStand(b) {
  if (b.status === 'zurueckgezogen') return 'zurueckgezogen'
  if (b.status === 'angenommen') return 'zusage'
  if (b.status === 'abgelehnt') return 'absage'
  if (anzeigeZustand(b) !== 'da') return 'beendet'
  return b.angesehen_am ? 'angesehen' : 'gesendet'
}

function langesDatum(iso) {
  return iso ? new Date(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }) : ''
}

function mbSkelett() {
  return `
    <div class="bew-stats mb-stats" aria-hidden="true">
      <div class="skeleton-card mb-skelett-zahl"></div><div class="skeleton-card mb-skelett-zahl"></div><div class="skeleton-card mb-skelett-zahl"></div>
    </div>
    <div class="skeleton-card mb-skelett-karte" aria-hidden="true"></div>
    <div class="skeleton-card mb-skelett-karte" aria-hidden="true"></div>`
}

async function renderMeineBewerbungen() {
  const container = document.getElementById('bewerbungen-container')
  container.innerHTML = mbSkelett()
  container.setAttribute('aria-busy', 'true')

  const { data } = await supabase.from('bewerbungen')
    // `*` statt einer Spaltenliste: Fehlt eine neuere Spalte, kommt einfach
    // weniger zurueck, statt dass die ganze Abfrage scheitert.
    .select('*, job:job_id(id, titel, ort, stundenlohn, kategorie, arbeitszeit, firma_name, firma_id, aktiv)')
    .eq('schueler_id', profile.id)
    .order('erstellt_am', { ascending: false })

  meineBewerbungen = data || []
  container.removeAttribute('aria-busy')

  if (!meineBewerbungen.length) {
    container.innerHTML = `
      <div class="mb-leer">
        <div class="mb-leer-bild" aria-hidden="true">${MB_ICON.stapel}</div>
        <h3>Noch keine Bewerbungen</h3>
        <p>Such dir einen Job aus, der zu dir passt – bewerben dauert keine Minute.
           Hier siehst du danach, wann die Firma deine Bewerbung angesehen hat und wie sie entschieden hat.</p>
        <button type="button" class="btn btn-green" id="bew-zu-jobs">Jobs ansehen</button>
      </div>`
    document.getElementById('bew-zu-jobs')?.addEventListener('click', (e) => {
      e.preventDefault()
      document.querySelector('.sidebar-item[data-view="jobs"]')?.click()
    })
    return
  }

  // Firmenlogos aus der oeffentlichen Sicht - schlaegt das fehl, steht der
  // Anfangsbuchstabe da. Die Liste selbst haengt nicht daran.
  mbFirmen = new Map()
  const firmaIds = [...new Set(meineBewerbungen.map(b => b.job?.firma_id).filter(Boolean))]
  if (firmaIds.length) {
    try {
      const { data: firmen } = await supabase.from('firmen_oeffentlich').select('*').in('id', firmaIds)
      for (const f of firmen || []) mbFirmen.set(f.id, f)
    } catch { /* ohne Logos weiter */ }
  }

  // Nur laden, wenn es eine Absage oder eine beendete Anzeige gibt -
  // nur dort stehen die Vorschlaege.
  mbKandidaten = meineBewerbungen.some(b => ['absage', 'beendet'].includes(bewerbungsStand(b)))
    ? await ladeKandidaten()
    : []

  zeichneMeineBewerbungen()
}

function zeichneMeineBewerbungen() {
  const container = document.getElementById('bewerbungen-container')
  const liste = meineBewerbungen
  const offen = liste.filter(istOffen)
  const angesehenOffen = offen.filter(b => b.angesehen_am).length
  const zusagen = liste.filter(b => b.status === 'angenommen').length
  const quote = Math.round(zusagen / liste.length * 100)
  const letzte = liste.reduce((a, b) => (!a || (b.erstellt_am || '') > a ? b.erstellt_am : a), '')

  const filter = MB_FILTER.find(f => f.key === mbFilter) || MB_FILTER[0]
  const gezeigt = liste.filter(filter.passt).sort((a, b) => {
    const d = String(a.erstellt_am || '').localeCompare(String(b.erstellt_am || ''))
    return mbSortierung === 'alt' ? d : -d
  })

  container.innerHTML = `
    <div class="bew-stats mb-stats">
      <div class="mb-stat mb-stat--gesamt">
        <span class="mb-stat-icon">${MB_ICON.stapel}</span>
        <b class="mb-stat-zahl">${liste.length}</b>
        <span class="mb-stat-name">Gesamt</span>
        <small class="mb-stat-zusatz">${letzte ? 'zuletzt am ' + escapeHtml(kurzesDatum(letzte)) : ''}</small>
      </div>
      <div class="mb-stat mb-stat--offen">
        <span class="mb-stat-icon">${MB_ICON.uhr}</span>
        <b class="mb-stat-zahl">${offen.length}</b>
        <span class="mb-stat-name">In Prüfung</span>
        <small class="mb-stat-zusatz">${offen.length ? `${angesehenOffen} davon angesehen` : 'alle beantwortet'}</small>
      </div>
      <div class="mb-stat mb-stat--zusage">
        <span class="mb-stat-icon">${MB_ICON.stern}</span>
        <b class="mb-stat-zahl">${zusagen}</b>
        <span class="mb-stat-name">Zusagen</span>
        <span class="mb-stat-balken" role="img" aria-label="${quote} Prozent deiner Bewerbungen mit Zusage"><span style="width:${quote}%"></span></span>
      </div>
    </div>

    <div class="mb-werkzeuge">
      <div class="mb-filter" role="group" aria-label="Bewerbungen filtern">
        ${MB_FILTER.map(f => {
          const n = liste.filter(f.passt).length
          return `<button type="button" class="mb-filter-knopf" data-mb-filter="${f.key}" aria-pressed="${f.key === mbFilter}">${f.label}<span class="mb-filter-zahl">${n}</span></button>`
        }).join('')}
      </div>
      <label class="mb-sortierung">
        <span class="sr-only">Sortierung</span>
        <select id="mb-sortierung">
          <option value="neu" ${mbSortierung === 'neu' ? 'selected' : ''}>Neueste zuerst</option>
          <option value="alt" ${mbSortierung === 'alt' ? 'selected' : ''}>Älteste zuerst</option>
        </select>
      </label>
    </div>

    <div class="bew-liste mb-liste">
      ${gezeigt.length
        ? gezeigt.map((b, i) => bewerbungKarte(b, i)).join('')
        : `<div class="mb-leer mb-leer--filter">
             <p>Keine Bewerbungen in „${escapeHtml(filter.label)}“.</p>
             <button type="button" class="btn btn-outline" data-mb-filter="alle">Alle zeigen</button>
           </div>`}
    </div>`

  container.querySelectorAll('[data-mb-filter]').forEach(k => k.addEventListener('click', () => {
    mbFilter = k.dataset.mbFilter
    zeichneMeineBewerbungen()
    container.querySelector(`.mb-filter-knopf[data-mb-filter="${mbFilter}"]`)?.focus()
  }))
  // Ein Vorschlag oeffnet die Anzeige gleich hier im Fenster, wenn sie in
  // der geladenen Jobliste steht - sonst ueber die Adresse (?job=).
  container.querySelectorAll('[data-aehnlich]').forEach(a => a.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    if (!alleJobs.some(j => j.id === a.dataset.aehnlich)) return
    e.preventDefault()
    oeffneDetail(a.dataset.aehnlich)
  }))
  container.querySelectorAll('[data-zurueckziehen]').forEach(btn =>
    btn.addEventListener('click', () => zurueckziehen(btn)))
  container.querySelector('#mb-sortierung')?.addEventListener('change', (e) => {
    mbSortierung = e.target.value
    zeichneMeineBewerbungen()
    container.querySelector('#mb-sortierung')?.focus()
  })
}

// Bewerbung zurueckziehen (2.12.2026). Zwei Klicks direkt am Knopf, kein
// Popup: Der erste zeigt, was passiert, erst der zweite zieht zurueck.
async function zurueckziehen(btn) {
  const id = btn.dataset.zurueckziehen
  const hinweis = document.getElementById(`zurueck-hinweis-${id}`)
  if (btn.dataset.confirm !== '1') {
    btn.dataset.confirm = '1'
    btn.textContent = 'Ja, wirklich zurückziehen'
    btn.classList.add('mb-zurueck-knopf--sicher')
    if (hinweis) hinweis.hidden = false
    clearTimeout(btn._zurueck)
    btn._zurueck = setTimeout(() => {
      btn.dataset.confirm = '0'
      btn.textContent = 'Bewerbung zurückziehen'
      btn.classList.remove('mb-zurueck-knopf--sicher')
      if (hinweis) hinweis.hidden = true
    }, 8000)
    return
  }
  clearTimeout(btn._zurueck)
  btn.disabled = true
  const { error } = await supabase.rpc('bewerbung_zurueckziehen', { p_id: id })
  if (error) {
    btn.disabled = false
    toast(dbMeldung(error), 'fehler')
    return
  }
  const b = meineBewerbungen.find(x => x.id === id)
  if (b) {
    b.status = 'zurueckgezogen'
    b.zurueckgezogen_am = new Date().toISOString()
    b.telefon = null
    if (b.job_id) bewerbungsStatus[b.job_id] = 'zurueckgezogen'
  }
  toast('Bewerbung zurückgezogen')
  zeichneMeineBewerbungen()
}

// "Aehnliche Jobs" unter einer Absage oder beendeten Anzeige (2.12.2026).
// Vorher fuehrte nur ein Knopf zur ganzen Jobliste - wer gerade eine
// Absage bekommen hat, soll gleich sehen, wo es weitergeht.
function aehnlicheFuerBewerbung(b) {
  const job = b.job || {}
  const vorschlaege = waehleAehnliche(
    { id: job.id, ort: job.ort || profile.ort, kategorie: job.kategorie, arbeitszeit: job.arbeitszeit },
    mbKandidaten,
    { ohne: meineBewerbungen.map(x => x.job_id), alter: profile.alter_jahre ?? null })
  if (!vorschlaege.length) return ''
  return `
    <div class="mb-aehnlich">
      <p class="mb-aehnlich-kopf">Ähnliche Jobs, die gerade frei sind</p>
      <ul>${vorschlaege.map(j => `
        <li><a href="dashboard-schueler.html?job=${encodeURIComponent(j.id)}" data-aehnlich="${escapeHtml(j.id)}">
          <b>${escapeHtml(j.titel || 'Job')}</b>
          <span>${[j.ort, j.stundenlohn ? lohnText(j.stundenlohn) + ' €/Std' : '', j.firma_name].filter(Boolean).map(escapeHtml).join(' · ')}</span>
        </a></li>`).join('')}
      </ul>
    </div>`
}

function bewerbungKarte(b, index = 0) {
  const status = b.status || 'ausstehend'
  const job = b.job || {}
  const stand = bewerbungsStand(b)
  const firma = mbFirmen.get(job.firma_id)

  // Der Titel der Anzeige, auch wenn es die Anzeige nicht mehr gibt:
  // Seit bewerbung-bleibt.sql steht er als Kopie in `job_titel`.
  const titel = job.titel || b.job_titel || ''
  const zustand = anzeigeZustand(b)
  const geloescht = zustand === 'geloescht'
  const nichtOnline = zustand === 'weg'
  const zurAnzeige = job.id && job.aktiv !== false ? `job.html?id=${encodeURIComponent(job.id)}` : ''
  const firmenName = job.firma_name || firma?.name || ''
  const logo = sichereMediaUrl(firma?.foto_url)

  // Zeitleiste. Der mittlere Schritt haengt an `angesehen_am`: Sobald die
  // Firma die Bewerbungen zu ihrer Anzeige oeffnet, wird er gesetzt. Fehlt
  // die Spalte (aeltere Datenbank), faellt er auf "entschieden" zurueck.
  const entschieden = istEntschieden(b)
  const spalteDa = b.angesehen_am !== undefined
  const gesehen = spalteDa ? Boolean(b.angesehen_am) : entschieden

  const schritt2 = gesehen
    ? `<div class="bew-schritt done"><span class="punkt">✓</span>Angesehen${
        b.angesehen_am ? `<em>${kurzesDatum(b.angesehen_am)}</em>` : ''}</div>`
    : '<div class="bew-schritt aktiv"><span class="punkt">◐</span>Wartet auf die Firma</div>'

  const zurueck = status === 'zurueckgezogen'
  const schritt3 = zurueck
    ? `<div class="bew-schritt done neutral"><span class="punkt">–</span>Zurückgezogen${
        b.zurueckgezogen_am ? `<em>${kurzesDatum(b.zurueckgezogen_am)}</em>` : ''}</div>`
    : status === 'angenommen'
    ? `<div class="bew-schritt done gruen"><span class="punkt">★</span>Zusage!${
        b.entschieden_am ? `<em>${kurzesDatum(b.entschieden_am)}</em>` : ''}</div>`
    : status === 'abgelehnt'
      ? `<div class="bew-schritt done neutral"><span class="punkt">•</span>Diesmal nicht geklappt${
          b.entschieden_am ? `<em>${kurzesDatum(b.entschieden_am)}</em>` : ''}</div>`
      : stand === 'beendet'
        ? '<div class="bew-schritt done neutral"><span class="punkt">–</span>Anzeige beendet</div>'
        : '<div class="bew-schritt"><span class="punkt">○</span>Antwort steht aus</div>'

  const absage = status === 'abgelehnt' ? absageTextFuerSchueler(b.absage_grund) : null
  const anschreiben = (b.motivationsschreiben || '').trim()

  const fakten = [
    job.ort ? `<li>${ICONS.pin}<span>${escapeHtml(job.ort)}</span></li>` : '',
    job.stundenlohn ? `<li>${ICONS.money}<span>${lohnText(job.stundenlohn)} €/Std</span></li>` : '',
    job.kategorie ? `<li>${ICONS.tag}<span>${escapeHtml(job.kategorie)}</span></li>` : '',
    b.erstellt_am ? `<li>${MB_ICON.kalender}<span>Beworben am ${escapeHtml(langesDatum(b.erstellt_am))}</span></li>` : '',
  ].join('')

  return `
    <article class="bew-card mb-karte mb-karte--${stand} ${status === 'angenommen' ? 'bew-card--zusage' : ''}" style="--i:${Math.min(index, 8)}">
      <div class="mb-karte-kopf">
        <div class="mb-logo" ${logo ? `style="background-image:url('${logo}')"` : ''} aria-hidden="true">${
          logo ? '' : escapeHtml(((firmenName || titel || '?').trim()[0] || '?').toUpperCase())}</div>
        <div class="mb-titelblock">
          <h3 class="mb-titel">${zurAnzeige
            ? `<a href="${zurAnzeige}">${escapeHtml(titel || 'Anzeige')}</a>`
            : escapeHtml(titel || 'Anzeige nicht mehr verfügbar')}</h3>
          <p class="mb-firma">${firmenName ? 'bei ' + escapeHtml(firmenName) : ''}${
            firma?.gewerbe_geprueft ? ' <span class="firma-marke">✓ Gewerbe nachgewiesen</span>' : ''}${
            geloescht ? '<span class="bew-geloescht">Anzeige wurde entfernt</span>' : ''}${
            nichtOnline ? '<span class="bew-geloescht">Anzeige nicht mehr online</span>' : ''}</p>
        </div>
        <span class="mb-status mb-status--${stand}">${MB_STAND[stand].icon}${MB_STAND[stand].label}</span>
      </div>

      ${fakten ? `<ul class="mb-fakten">${fakten}</ul>` : ''}

      <div class="bew-timeline" aria-label="Stand der Bewerbung">
        <div class="bew-schritt done"><span class="punkt">✓</span>Eingereicht</div>
        <div class="bew-linie ${gesehen ? 'done' : ''}"></div>
        ${schritt2}
        <div class="bew-linie ${entschieden || zurueck ? 'done' : ''}"></div>
        ${schritt3}
      </div>

      ${status === 'angenommen' ? `
        <div class="bew-zusage-weiter">
          <p><b>Die Firma meldet sich bei dir</b> – ${b.telefon
            ? `per Telefon unter <span class="mono">${escapeHtml(b.telefon)}</span> oder per E-Mail.`
            : 'per E-Mail an die Adresse deines Kontos.'}</p>
          <p>Sag deinen Eltern Bescheid, bevor du zusagst oder zu einem Treffen gehst.
          Kommt dir etwas komisch vor – etwa eine Bitte um Geld oder ein Treffen allein –,
          <a href="eltern.html">lies hier nach</a> oder melde die Anzeige.</p>
        </div>` : ''}
      ${zurueck ? `
        <div class="bew-beendet bew-zurueckgezogen">
          <p><b>Du hast diese Bewerbung${b.zurueckgezogen_am ? ` am ${escapeHtml(langesDatum(b.zurueckgezogen_am))}` : ''} zurückgezogen.</b>
          Die Firma sieht das und meldet sich nicht mehr. Deine Rückrufnummer haben wir dabei gelöscht.</p>
          <a class="btn btn-outline bew-beendet-weiter" href="dashboard-schueler.html?ansicht=jobs">Andere Jobs ansehen</a>
        </div>` : ''}
      ${stand === 'beendet' ? `
        <div class="bew-beendet">
          <p>${geloescht
            ? '<b>Die Firma hat diese Anzeige gelöscht.</b> Auf diese Bewerbung kommt keine Antwort mehr – das liegt nicht an dir.'
            : '<b>Die Anzeige ist nicht mehr online</b> – meistens ist die Stelle dann vergeben. Antwortet die Firma doch noch, siehst du es hier und bekommst eine E-Mail.'}</p>
          ${aehnlicheFuerBewerbung(b)}
          <a class="btn btn-outline bew-beendet-weiter" href="dashboard-schueler.html?ansicht=jobs">Andere Jobs ansehen</a>
        </div>` : ''}
      ${absage ? `
        <div class="bew-absage">
          <p class="bew-absage-grund">${escapeHtml(absage.satz)}</p>
          <p class="bew-trost">${escapeHtml(absage.trost)}</p>
          ${aehnlicheFuerBewerbung(b)}
        </div>` : ''}

      <div class="mb-fuss">
        <details class="mb-details">
          <summary>Was du geschickt hast</summary>
          <dl>
            <dt>Lebenslauf</dt><dd>${b.lebenslauf_url ? 'als PDF angehängt' : '—'}</dd>
            ${b.zeugnis_url ? '<dt>Zeugnis</dt><dd>angehängt</dd>' : ''}
            <dt>Rückrufnummer</dt><dd>${b.telefon ? `<span class="mono">${escapeHtml(b.telefon)}</span>` : zurueck ? 'gelöscht' : 'keine – die Firma schreibt dir eine E-Mail'}</dd>
            <dt>Anschreiben</dt><dd>${anschreiben ? `<span class="mb-anschreiben">${escapeHtml(anschreiben)}</span>` : 'ohne Anschreiben beworben'}</dd>
          </dl>
        </details>
        ${zurAnzeige ? `<a class="mb-zur-anzeige" href="${zurAnzeige}">Zur Anzeige ${MB_ICON.pfeil}</a>` : ''}
      </div>
      ${kannZurueckziehen(b) ? `
        <div class="mb-zurueck">
          <button type="button" class="mb-zurueck-knopf" data-zurueckziehen="${escapeHtml(b.id)}">Bewerbung zurückziehen</button>
          <p class="mb-zurueck-hinweis" id="zurueck-hinweis-${escapeHtml(b.id)}" hidden>${status === 'angenommen'
            ? 'Die Firma hat dir schon zugesagt – sie bekommt eine E-Mail, dass du doch nicht kommst.'
            : 'Die Firma sieht dann, dass du nicht mehr interessiert bist.'}
            Auf diese Anzeige kannst du dich danach nicht noch einmal bewerben.</p>
        </div>` : ''}
    </article>`
}

// Admin-Link nur für Administratoren einblenden – inkl. Anzahl offener Prüfungen
async function zeigeAdminLink() {
  if (!profile.ist_admin) return
  const link = document.getElementById('admin-link')
  if (!link) return
  link.style.display = ''

  const { count } = await supabase
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('role', 'schueler')
    .eq('verifiziert', false)
    .not('schuelerausweis_url', 'is', null)
  const badge = document.getElementById('badge-admin')
  if (badge && count) badge.textContent = count
}

function aktualisiereSidebarUser() {
  const avatar = document.getElementById('sidebar-avatar')
  if (anzeigeUrl(profile.foto_url)) { avatar.style.backgroundImage = `url("${anzeigeUrl(profile.foto_url)}")`; avatar.textContent = '' }
  else avatar.textContent = (profile.name || '?')[0].toUpperCase()
  document.getElementById('sidebar-name').textContent = profile.name || 'Schüler'
  document.getElementById('sidebar-status').textContent = profile.verifiziert ? '✓ verifiziert' : 'nicht verifiziert'
}

function renderAbzeichen() {
  const hatFoto = Boolean(profile.foto_url)
  const cvVoll = lebenslaufVollstaendig()
  const beworben = beworbenIds.size
  const gemerkt = gemerkteIds.size
  const angenommen = Object.values(bewerbungsStatus).some(s => s === 'angenommen')

  const liste = [
    { icon: '🎓', name: 'Willkommen', beschr: 'Account erstellt', erreicht: true },
    { icon: '📸', name: 'Gesicht zeigen', beschr: 'Profilbild hochgeladen', erreicht: hatFoto },
    { icon: '✅', name: 'Verifiziert', beschr: 'Als Schüler bestätigt', erreicht: Boolean(profile.verifiziert) },
    { icon: '📄', name: 'Bereit', beschr: 'Lebenslauf ausgefüllt', erreicht: cvVoll },
    { icon: '🚀', name: 'Erste Bewerbung', beschr: 'Auf 1 Job beworben', erreicht: beworben >= 1 },
    { icon: '🔥', name: 'Fleißig', beschr: 'Auf 3 Jobs beworben', erreicht: beworben >= 3 },
    { icon: '⭐', name: 'Sammler', beschr: '3 Jobs gemerkt', erreicht: gemerkt >= 3 },
    { icon: '🏆', name: 'Angenommen!', beschr: 'Eine Zusage erhalten', erreicht: angenommen }
  ]

  document.getElementById('abzeichen-grid').innerHTML = liste.map(a => `
    <div class="abzeichen ${a.erreicht ? 'erreicht' : ''}">
      <span class="icon">${a.icon}</span>
      <b>${a.name}</b>
      <span>${a.beschr}</span>
    </div>
  `).join('')
}

function cryptoId() {
  return 'b' + Math.random().toString(36).slice(2, 10)
}

/* ---------- BLOCK-EDITOR ---------- */

function neuerBlock(typ, titel, platzhalter) {
  const basis = { id: cryptoId(), typ, titel: titel || '' }
  if (platzhalter) basis.platzhalter = platzhalter
  if (typ === 'text') basis.inhalt = ''
  if (typ === 'skills') basis.tags = ''
  if (typ === 'bild') basis.bild_url = ''
  if (typ === 'sprachen') basis.sprachen = [{ name: '', niveau: 'B1' }]
  if (typ === 'skillbar') basis.skills = [{ name: '', wert: 60 }]
  bloecke.push(basis)
  renderBlockEditor()
  renderCvPreview()
}

const CEFR_NIVEAUS = ['Muttersprache', 'C2', 'C1', 'B2', 'B1', 'A2', 'A1']
function cefrProzent(niveau) {
  const map = { 'Muttersprache': 100, 'C2': 100, 'C1': 85, 'B2': 70, 'B1': 55, 'A2': 40, 'A1': 25 }
  return map[niveau] || 50
}

function verschiebeBlock(id, richtung) {
  const idx = bloecke.findIndex(b => b.id === id)
  const neuerIndex = idx + richtung
  if (neuerIndex < 0 || neuerIndex >= bloecke.length) return
  ;[bloecke[idx], bloecke[neuerIndex]] = [bloecke[neuerIndex], bloecke[idx]]
  renderBlockEditor()
  renderCvPreview()
}

function loescheBlock(id) {
  bloecke = bloecke.filter(b => b.id !== id)
  renderBlockEditor()
  renderCvPreview()
}

function typLabel(typ) {
  if (typ === 'text') return 'Text'
  if (typ === 'skills') return 'Tags'
  if (typ === 'skillbar') return 'Skill-Regler'
  if (typ === 'sprachen') return 'Sprachen'
  if (typ === 'bild') return 'Bild'
  return typ
}

function renderBlockEditor() {
  const list = document.getElementById('block-list')

  list.innerHTML = bloecke.map(b => `
    <div class="block-item" data-block-id="${b.id}">
      <div class="block-item-head">
        <span class="block-type-label">${typLabel(b.typ)}</span>
        <input type="text" class="block-titel-input" aria-label="Überschrift des Abschnitts" placeholder="Titel (optional)" value="${escapeHtml(b.titel || '')}">
        <div class="block-item-controls">
          <button type="button" data-move-up title="Nach oben">↑</button>
          <button type="button" data-move-down title="Nach unten">↓</button>
          <button type="button" data-delete title="Löschen">✕</button>
        </div>
      </div>
      ${b.typ === 'text' ? `<textarea class="block-inhalt-input" aria-label="Text des Abschnitts" placeholder="${escapeHtml(b.platzhalter || 'Dein Text...')}">${escapeHtml(b.inhalt || '')}</textarea><button type="button" class="tipp-btn" title="Beispielsatz einfügen">💡 Formulierungshilfe</button>` : ''}
      ${b.typ === 'skills' ? `<input type="text" class="block-tags-input" placeholder="Komma-getrennt, z.B. Sport, Musik, Technik, Lesen" value="${escapeHtml(b.tags || '')}">` : ''}
      ${b.typ === 'bild' ? `
        <input type="file" class="block-bild-input" accept="image/*" style="display:none;">
        <div style="display:flex; gap:8px;">
          <button type="button" class="btn btn-outline block-bild-btn" style="padding:8px 14px; font-size:0.82rem;">${b.bild_url ? 'Bild ändern' : 'Bild auswählen'}</button>
          ${b.bild_url ? `<button type="button" class="btn btn-outline block-bild-remove" style="padding:8px 14px; font-size:0.82rem; color:var(--coral);">Entfernen</button>` : ''}
        </div>
        ${anzeigeUrl(b.bild_url) ? `<img src="${anzeigeUrl(b.bild_url)}" class="block-image-preview">` : ''}
      ` : ''}
      ${b.typ === 'sprachen' ? `
        ${(b.sprachen || []).map((s, i) => `
          <div class="zeilen-editor">
            <input type="text" class="sprache-name" aria-label="Sprache" data-i="${i}" placeholder="z.B. Deutsch" value="${escapeHtml(s.name || '')}">
            <select class="sprache-niveau" aria-label="Sprachniveau" data-i="${i}">
              ${CEFR_NIVEAUS.map(n => `<option ${s.niveau === n ? 'selected' : ''}>${n}</option>`).join('')}
            </select>
            <button type="button" class="zeile-weg" data-i="${i}" title="Entfernen">✕</button>
          </div>
        `).join('')}
        <button type="button" class="tipp-btn sprache-add">+ Sprache hinzufügen</button>
      ` : ''}
      ${b.typ === 'skillbar' ? `
        ${(b.skills || []).map((s, i) => `
          <div class="zeilen-editor">
            <input type="text" class="skill-name" aria-label="Fähigkeit" data-i="${i}" placeholder="z.B. Teamfähigkeit" value="${escapeHtml(s.name || '')}">
            <input type="range" class="skill-wert" aria-label="Ausprägung in Prozent" data-i="${i}" min="0" max="100" step="10" value="${s.wert ?? 60}">
            <span class="skill-wert-label mono">${s.wert ?? 60}%</span>
            <button type="button" class="zeile-weg" data-i="${i}" title="Entfernen">✕</button>
          </div>
        `).join('')}
        <button type="button" class="tipp-btn skill-add">+ Fähigkeit hinzufügen</button>
      ` : ''}
    </div>
  `).join('')

  list.querySelectorAll('.block-item').forEach(el => {
    const id = el.dataset.blockId
    const block = bloecke.find(b => b.id === id)

    el.querySelector('.block-titel-input').addEventListener('input', e => { block.titel = e.target.value; renderCvPreview() })
    el.querySelector('.block-inhalt-input')?.addEventListener('input', e => { block.inhalt = e.target.value; renderCvPreview() })
    el.querySelector('.block-tags-input')?.addEventListener('input', e => { block.tags = e.target.value; renderCvPreview() })
    el.querySelector('[data-move-up]').addEventListener('click', () => verschiebeBlock(id, -1))
    el.querySelector('[data-move-down]').addEventListener('click', () => verschiebeBlock(id, 1))
    el.querySelector('[data-delete]').addEventListener('click', () => loescheBlock(id))

    const bildBtn = el.querySelector('.block-bild-btn')
    const bildInput = el.querySelector('.block-bild-input')
    if (bildBtn) {
      bildBtn.addEventListener('click', () => bildInput.click())
      bildInput.addEventListener('change', (e) => ladeBlockBildHoch(id, e.target.files[0]))
    }
    el.querySelector('.block-bild-remove')?.addEventListener('click', () => {
      block.bild_url = ''
      renderBlockEditor()
      renderCvPreview()
    })
    el.querySelector('.tipp-btn:not(.sprache-add):not(.skill-add)')?.addEventListener('click', () => {
      const beispiel = FORMULIERUNGS_BEISPIELE[Math.floor(Math.random() * FORMULIERUNGS_BEISPIELE.length)]
      const feld = el.querySelector('.block-inhalt-input')
      block.inhalt = (block.inhalt ? block.inhalt.trim() + ' ' : '') + beispiel
      feld.value = block.inhalt
      renderCvPreview()
    })

    // Sprachen-Editor
    el.querySelectorAll('.sprache-name').forEach(inp => inp.addEventListener('input', e => { block.sprachen[e.target.dataset.i].name = e.target.value; renderCvPreview() }))
    el.querySelectorAll('.sprache-niveau').forEach(sel => sel.addEventListener('change', e => { block.sprachen[e.target.dataset.i].niveau = e.target.value; renderCvPreview() }))
    el.querySelector('.sprache-add')?.addEventListener('click', () => { block.sprachen.push({ name: '', niveau: 'B1' }); renderBlockEditor(); renderCvPreview() })

    // Skill-Regler-Editor
    el.querySelectorAll('.skill-name').forEach(inp => inp.addEventListener('input', e => { block.skills[e.target.dataset.i].name = e.target.value; renderCvPreview() }))
    el.querySelectorAll('.skill-wert').forEach(rng => rng.addEventListener('input', e => {
      block.skills[e.target.dataset.i].wert = parseInt(e.target.value)
      e.target.nextElementSibling.textContent = e.target.value + '%'
      renderCvPreview()
    }))
    el.querySelector('.skill-add')?.addEventListener('click', () => { block.skills.push({ name: '', wert: 60 }); renderBlockEditor(); renderCvPreview() })

    // Zeile entfernen (Sprachen & Skills)
    el.querySelectorAll('.zeile-weg').forEach(btn => btn.addEventListener('click', e => {
      const i = parseInt(e.target.dataset.i)
      if (block.typ === 'sprachen') block.sprachen.splice(i, 1)
      if (block.typ === 'skillbar') block.skills.splice(i, 1)
      renderBlockEditor(); renderCvPreview()
    }))
  })
}

async function ladeBlockBildHoch(blockId, file) {
  if (!file) return
  const block = bloecke.find(b => b.id === blockId)

  file = await verkleinereBild(file, 'foto')
  const pruefung = pruefeFuerBucket(file, 'lebenslauf-bilder')
  if (!pruefung.ok) { toast(pruefung.fehler, 'fehler'); return }

  // Pfad aus dem MIME-Typ, nicht aus dem Dateinamen - sonst bleibt beim
  // Wechsel von .jpg auf .png die alte Datei liegen. Die Ablage ist seit
  // 24.11.2026 privat (js/bilder.js); alte Werte waren noch Adressen.
  const path = dokumentPfad(profile.id, blockId, file.type)
  const alterPfad = verwaisterPfad(
    pfadAusVerweis(block?.bild_url, 'lebenslauf-bilder') ?? pfadAusUrl(block?.bild_url, 'lebenslauf-bilder'), path)

  const { error: uploadError } = await supabase.storage.from('lebenslauf-bilder').upload(path, file, { upsert: true })
  if (uploadError) {
    toast(verstaendlich(uploadError, 'Das Hochladen'), 'fehler')
    return
  }

  if (alterPfad) await supabase.storage.from('lebenslauf-bilder').remove([alterPfad])

  block.bild_url = speicherVerweis('lebenslauf-bilder', path)
  await bilderVorbereiten([profile.foto_url, ...bloecke.map(b => b.bild_url)]) // alle: abgelaufene Adressen auffrischen
  renderBlockEditor()
  renderCvPreview()
}

function renderCvPreview() {
  const name = profile.name || 'Dein Name'
  const schule = document.getElementById('cv-schule').value
  const klasse = document.getElementById('cv-klasse').value
  const fotoUrl = profile.foto_url

  const blockHtml = bloecke.map(b => {
    if (b.typ === 'text') {
      return `<div class="cv-preview-section"><h4>${ICONS.text}${escapeHtml(b.titel || 'Abschnitt')}</h4>${b.inhalt ? `<p>${escapeHtml(b.inhalt)}</p>` : '<p class="cv-preview-empty">Noch keine Angaben</p>'}</div>`
    }
    if (b.typ === 'skills') {
      const tags = (b.tags || '').split(',').map(t => t.trim()).filter(Boolean)
      return `<div class="cv-preview-section"><h4>${ICONS.tag}${escapeHtml(b.titel || 'Fähigkeiten')}</h4>${tags.length ? `<div class="cv-tags">${tags.map(t => `<span class="cv-tag">${escapeHtml(t)}</span>`).join('')}</div>` : '<p class="cv-preview-empty">Noch keine Angaben</p>'}</div>`
    }
    if (b.typ === 'bild') {
      return `<div class="cv-preview-section"><h4>${ICONS.image}${escapeHtml(b.titel || 'Bild')}</h4>${anzeigeUrl(b.bild_url) ? `<img src="${anzeigeUrl(b.bild_url)}" class="cv-preview-image">` : '<p class="cv-preview-empty">Noch kein Bild hochgeladen</p>'}</div>`
    }
    if (b.typ === 'sprachen') {
      const sprachen = (b.sprachen || []).filter(s => s.name?.trim())
      return `<div class="cv-preview-section"><h4>${ICONS.tag}${escapeHtml(b.titel || 'Sprachen')}</h4>${sprachen.length ? `<div class="cv-sprachen">${sprachen.map(s => `<span class="cv-sprache-badge">${escapeHtml(s.name)}<b>${escapeHtml(s.niveau)}</b></span>`).join('')}</div>` : '<p class="cv-preview-empty">Noch keine Angaben</p>'}</div>`
    }
    if (b.typ === 'skillbar') {
      const skills = (b.skills || []).filter(s => s.name?.trim())
      return `<div class="cv-preview-section"><h4>${ICONS.tag}${escapeHtml(b.titel || 'Fähigkeiten')}</h4>${skills.length ? skills.map(s => `<div class="cv-skillbar"><div class="cv-skillbar-top"><span>${escapeHtml(s.name)}</span></div><div class="cv-skillbar-track"><div style="width:${s.wert}%"></div></div></div>`).join('') : '<p class="cv-preview-empty">Noch keine Angaben</p>'}</div>`
    }
    return ''
  }).join('')

  document.getElementById('cv-preview').innerHTML = `
    <div class="cv-preview-header">
      <div class="cv-preview-photo" style="${anzeigeUrl(fotoUrl) ? `background-image:url('${anzeigeUrl(fotoUrl)}')` : ''}">${anzeigeUrl(fotoUrl) ? '' : escapeHtml(name[0]?.toUpperCase() || '?')}</div>
      <div>
        <div class="cv-preview-name">${escapeHtml(name)}</div>
        <div class="cv-preview-school">${escapeHtml(schule || 'Schule noch nicht angegeben')}${klasse ? ' · ' + escapeHtml(klasse) : ''}</div>
      </div>
    </div>
    ${blockHtml}
  `

  aktualisiereFortschritt()
  autoSave()
}

function autoSaveKey() { return `cv-draft-${profile.id}` }

function autoSave() {
  try {
    const entwurf = {
      schule: document.getElementById('cv-schule').value,
      klasse: document.getElementById('cv-klasse').value,
      bloecke,
      zeit: Date.now()
    }
    localStorage.setItem(autoSaveKey(), JSON.stringify(entwurf))
    const hint = document.getElementById('autosave-hint')
    if (hint) hint.textContent = '✓ Automatisch zwischengespeichert'
  } catch {}
}

function ladeEntwurf() {
  try {
    const roh = localStorage.getItem(autoSaveKey())
    if (!roh) return false
    const e = JSON.parse(roh)
    if (Array.isArray(e.bloecke) && e.bloecke.length) bloecke = e.bloecke
    if (e.schule) document.getElementById('cv-schule').value = e.schule
    if (e.klasse) document.getElementById('cv-klasse').value = e.klasse
    return true
  } catch { return false }
}

function aktualisiereFortschritt() {
  const schule = document.getElementById('cv-schule').value.trim()
  const hatAbschnitt = blockHatInhalt()

  const items = [
    { label: 'Profilbild', done: Boolean(profile.foto_url) },
    { label: 'Schule', done: Boolean(schule) },
    { label: 'Min. 1 Abschnitt', done: hatAbschnitt },
    { label: 'Verifizierung', done: Boolean(profile.verifiziert) }
  ]

  document.getElementById('cv-progress').innerHTML = items.map(i => `
    <span class="cv-progress-item ${i.done ? 'done' : ''}">${i.done ? '✓' : '○'} ${i.label}</span>
  `).join('')

  const prozent = Math.round(items.filter(i => i.done).length / items.length * 100)
  document.getElementById('cv-progress-fill').style.width = prozent + '%'
  document.getElementById('cv-progress-label').textContent = prozent + '% vollständig'
}

async function persistiereLebenslauf() {
  const updates = {
    schule: document.getElementById('cv-schule').value,
    klasse: document.getElementById('cv-klasse').value,
    lebenslauf_bloecke: bloecke
  }
  const { error } = await supabase.from('profiles').update(updates).eq('id', profile.id)
  if (!error) profile = { ...profile, ...updates }
  return !error
}

async function speichereLebenslauf() {
  const btn = document.getElementById('cv-save-btn')
  btn.disabled = true
  btn.textContent = 'Speichert...'

  const ok = await persistiereLebenslauf()

  btn.disabled = false
  btn.textContent = 'Lebenslauf speichern'

  if (!ok) {
    toast('Fehler beim Speichern.', 'fehler')
    return
  }

  try { localStorage.removeItem(autoSaveKey()) } catch {}
  const hint = document.getElementById('autosave-hint')
  if (hint) hint.textContent = '✓ Gespeichert'
  toast('Lebenslauf gespeichert!')
}

function blockHatInhalt() {
  return bloecke.some(b =>
    (b.typ === 'text' && b.inhalt?.trim()) ||
    (b.typ === 'skills' && b.tags?.trim()) ||
    (b.typ === 'bild' && b.bild_url) ||
    (b.typ === 'sprachen' && (b.sprachen || []).some(s => s.name?.trim())) ||
    (b.typ === 'skillbar' && (b.skills || []).some(s => s.name?.trim()))
  )
}

function lebenslaufVollstaendig() {
  return Boolean(profile.schule && blockHatInhalt())
}

/* ---------- VERIFIZIERUNG ---------- */

function renderVerifyStatus() {
  let badgeHtml
  if (profile.verifiziert) {
    badgeHtml = `<div class="verify-badge verify-badge--ok">✓ Als Schüler verifiziert</div>`
  } else if (profile.schuelerausweis_url || profile.schulbestaetigung_url) {
    badgeHtml = `<div class="verify-badge verify-badge--pending">⏳ Verifizierung ausstehend – wir prüfen deine Unterlagen</div>`
  } else {
    badgeHtml = `<div class="verify-badge verify-badge--missing">⚠ Noch nicht verifiziert – erforderlich um dich zu bewerben</div>`
  }
  document.getElementById('verify-banner').innerHTML = badgeHtml
  document.getElementById('verify-banner-2').innerHTML = badgeHtml

  // Verifiziert heißt: nichts mehr hochladen. Bis zum 13.9.2026 stand das
  // Upload-Angebot trotzdem da, samt „Wir prüfen deine Unterlagen …". Ein
  // dann hochgeladener Ausweis eines Minderjährigen wird von niemandem
  // mehr geprüft – im Betreiber-Bereich zählt er nur unter „Ausweis liegt
  // noch da" – und bleibt in der Ablage.
  //
  // Liegt von früher noch ein Dokument da, bleibt die Zeile mit
  // „Dokument löschen" stehen: Dann kann der Schüler es selbst wegräumen.
  const verifiziert = Boolean(profile.verifiziert)
  document.querySelectorAll('[data-nur-unverifiziert]').forEach(el => { el.hidden = verifiziert })
  const fertig = document.getElementById('verify-fertig')
  if (fertig) {
    fertig.hidden = !verifiziert
    fertig.textContent = (profile.schuelerausweis_url || profile.schulbestaetigung_url)
      ? 'Dein Konto ist freigeschaltet, du musst nichts mehr hochladen. Unten liegt noch ein '
        + 'Dokument von dir – wir brauchen es nicht mehr, du kannst es löschen.'
      : 'Dein Konto ist freigeschaltet, du musst nichts mehr hochladen.'
  }

  setzeDokStatus('ausweis-status', profile.schuelerausweis_url, 'schuelerausweis_url')
  setzeDokStatus('bestaetigung-status', profile.schulbestaetigung_url, 'schulbestaetigung_url')
}

function setzeDokStatus(elId, pfad, spalte) {
  const el = document.getElementById(elId)
  if (!pfad) { el.innerHTML = ''; return }
  el.innerHTML = `Hochgeladen ✓ · <button type="button" class="dok-loeschen" data-pfad="${escapeHtml(pfad)}" data-spalte="${spalte}" style="background:none;border:none;color:var(--coral);cursor:pointer;font-family:'IBM Plex Mono',monospace;font-size:0.72rem;padding:0;text-decoration:underline;">Dokument löschen</button>`
  el.querySelector('.dok-loeschen').addEventListener('click', loescheDokument)
}

// Löscht das hochgeladene Verifizierungs-Dokument aus dem Storage + leert den DB-Pfad.
// Der Verifizierungs-Status (verifiziert) bleibt erhalten.
async function loescheDokument(e) {
  const btn = e.currentTarget
  const pfad = btn.dataset.pfad
  const spalte = btn.dataset.spalte
  // Zwei-Klick-Bestätigung statt Popup (Status bleibt ohnehin erhalten)
  if (btn.dataset.confirm !== '1') {
    btn.dataset.confirm = '1'
    btn.textContent = 'Wirklich löschen?'
    toast('Nochmal klicken – dein Verifizierungs-Status bleibt erhalten', 'info')
    clearTimeout(btn._t)
    btn._t = setTimeout(() => { btn.dataset.confirm = '0'; btn.textContent = 'Dokument löschen' }, 4000)
    return
  }
  clearTimeout(btn._t)

  btn.disabled = true
  btn.textContent = 'Wird gelöscht...'

  // 1) Datei aus dem privaten Storage entfernen
  const { error: storageError } = await supabase.storage.from('verifizierung').remove([pfad])
  if (storageError) {
    toast(verstaendlich(storageError, 'Das Löschen'), 'fehler')
    btn.disabled = false; btn.textContent = 'Dokument löschen'; btn.dataset.confirm = '0'
    return
  }

  // 2) Pfad in der Datenbank leeren, damit kein toter Verweis bleibt
  const { error: dbError } = await supabase.from('profiles').update({ [spalte]: null }).eq('id', profile.id)
  if (dbError) {
    toast('Die Datei ist gelöscht, aber der Eintrag dazu nicht. Lade die Seite neu – bleibt es dabei, schreib uns.', 'fehler')
    return
  }

  profile[spalte] = null
  renderVerifyStatus()
  toast('Dokument gelöscht')
}

async function ladeVerifizierungsDokument(e, dateiname, spalte) {
  let file = e.target.files[0]
  if (!file) return

  // Die Knöpfe sind für Verifizierte ausgeblendet (renderVerifyStatus).
  // Das hier fängt den Rest ab: Ein Ausweis, den niemand mehr prüft,
  // soll gar nicht erst in die Ablage.
  if (profile.verifiziert) {
    e.target.value = ''
    toast('Du bist schon verifiziert – du musst nichts mehr hochladen.', 'info')
    return
  }

  // Groesse und Dateiart pruefen, bevor etwas losgeschickt wird. Der
  // Bucket lehnt beides ohnehin ab - aber mit einer englischen Meldung.
  file = await verkleinereBild(file, 'dokument')
  const pruefung = pruefeDatei(file)
  if (!pruefung.ok) {
    toast(pruefung.fehler, 'fehler')
    e.target.value = ''
    return
  }

  const btnId = dateiname === 'ausweis' ? 'ausweis-btn' : 'bestaetigung-btn'
  const btnText = dateiname === 'ausweis' ? 'Schülerausweis hochladen' : 'Schulbestätigung hochladen'
  const btn = document.getElementById(btnId)

  btn.disabled = true
  btn.textContent = 'Wird hochgeladen...'

  // Der Speicherort haengt am MIME-Typ, NICHT am Dateinamen. Sonst
  // ergaeben „ausweis.jpg" und „ausweis.pdf" zwei Pfade, in der
  // Datenbank staende nur einer - und der Ausweis eines Minderjaehrigen
  // bliebe fuer immer im Storage liegen. Siehe js/dokument-pfad.js.
  const path = dokumentPfad(profile.id, dateiname, file.type)
  // Falls vorher schon etwas da war und der Pfad sich aendert: die alte
  // Datei muss nach dem Hochladen weg.
  const alterPfad = verwaisterPfad(profile[spalte], path)

  const { error: uploadError } = await supabase.storage.from('verifizierung').upload(path, file, { upsert: true })

  btn.disabled = false
  btn.textContent = btnText

  if (uploadError) {
    toast(verstaendlich(uploadError, 'Das Hochladen'), 'fehler')
    return
  }

  if (alterPfad) {
    const { error: restError } = await supabase.storage.from('verifizierung').remove([alterPfad])
    // Das neue Dokument liegt schon - deshalb kein Abbruch. Aber der
    // Schueler muss erfahren, dass die alte Datei noch da ist.
    if (restError)
      toast('Hinweis: Die vorherige Datei konnte nicht entfernt werden. Bitte melde dich bei uns.', 'fehler')
  }

  const { error: updateError } = await supabase.from('profiles').update({ [spalte]: path }).eq('id', profile.id)

  if (updateError) {
    toast(verstaendlich(updateError, 'Das Speichern'), 'fehler')
    return
  }

  profile[spalte] = path
  renderVerifyStatus()
  toast('Danke! Wir prüfen deine Unterlagen und schalten dich bald frei.')
}

function setzePhotoPreview(url) {
  const box = document.getElementById('cv-photo-preview')
  const sicher = anzeigeUrl(url)
  if (sicher) {
    box.style.backgroundImage = `url("${sicher}")`
    box.textContent = ''
  } else {
    box.style.backgroundImage = ''
    box.textContent = (profile.name || '?')[0].toUpperCase()
  }
}

async function ladeFotoHoch(e) {
  let file = e.target.files[0]
  if (!file) return

  file = await verkleinereBild(file, 'foto')
  const pruefung = pruefeFuerBucket(file, 'profilfotos')
  if (!pruefung.ok) {
    toast(pruefung.fehler, 'fehler')
    e.target.value = ''
    return
  }

  const btn = document.getElementById('cv-foto-btn')
  btn.disabled = true
  btn.textContent = 'Wird hochgeladen...'

  // Seit 24.11.2026 in der PRIVATEN Ablage `profilfotos` (vorher die
  // oeffentliche `avatars`, siehe js/bilder.js). Pfad aus dem MIME-Typ,
  // damit `upsert` wirklich ueberschreibt und nichts liegen bleibt.
  const path = dokumentPfad(profile.id, 'avatar', file.type)
  const alterPfad = verwaisterPfad(pfadAusVerweis(profile.foto_url, 'profilfotos'), path)
  // Ein Foto aus der Zeit vor der Umstellung liegt noch OEFFENTLICH in
  // `avatars` - das kommt beim ersten neuen Upload weg.
  const altOeffentlich = pfadAusUrl(profile.foto_url, 'avatars')

  const { error: uploadError } = await supabase.storage
    .from('profilfotos')
    .upload(path, file, { upsert: true })

  if (uploadError) {
    toast(verstaendlich(uploadError, 'Das Hochladen'), 'fehler')
    btn.disabled = false
    btn.textContent = 'Foto hochladen'
    return
  }

  if (alterPfad) await supabase.storage.from('profilfotos').remove([alterPfad])
  if (altOeffentlich) await supabase.storage.from('avatars').remove([altOeffentlich])

  const foto_url = speicherVerweis('profilfotos', path)
  const { error: updateError } = await supabase.from('profiles').update({ foto_url }).eq('id', profile.id)

  btn.disabled = false
  btn.textContent = 'Foto hochladen'

  if (updateError) {
    toast(verstaendlich(updateError, 'Das Speichern'), 'fehler')
    return
  }

  profile.foto_url = foto_url
  await bilderVorbereiten([foto_url, ...bloecke.map(b => b.bild_url)]) // alle: abgelaufene Adressen auffrischen
  setzePhotoPreview(foto_url)
  aktualisiereSidebarUser()
  renderCvPreview()
}

/* ---------- PROFIL ---------- */

// GEBURTSDATUM (2.12.2026, supabase/geburtsdatum.sql)
// Ersetzt die Alters-Auswahl. Das Datum liegt in einer eigenen Tabelle,
// die nur der Schueler selbst und der Betreiber lesen. Nach der
// Verifizierung ist es fest - die Datenbank lehnt eine Aenderung ab, und
// das Feld sagt das vorher, statt eine Aenderung anzunehmen, die nie ankommt.
let geburtsdatum = null

async function initGeburtsdatum() {
  const feld = document.getElementById('profile-geburtsdatum')
  if (!feld) return
  const { min, max } = geburtsdatumGrenzen()
  feld.min = min
  feld.max = max
  feld.addEventListener('input', zeigeAlterAnzeige)
  try {
    const { data } = await supabase.from('geburtsdaten')
      .select('geburtsdatum').eq('profil_id', profile.id).maybeSingle()
    geburtsdatum = data?.geburtsdatum || null
  } catch { geburtsdatum = null }
  feld.value = geburtsdatum || ''
  zeigeGeburtsdatumStand()
}

function zeigeGeburtsdatumStand() {
  const feld = document.getElementById('profile-geburtsdatum')
  if (!feld) return
  const fest = profile.verifiziert === true && Boolean(geburtsdatum)
  feld.disabled = fest
  document.getElementById('alter-fest-hinweis').hidden = !fest
  const fehlt = document.getElementById('geburtsdatum-fehlt')
  fehlt.hidden = Boolean(geburtsdatum)
  // Verifiziert, aber noch ohne Datum: Die Datenbank nimmt nur ein Datum,
  // das zum geprueften Alter passt - das soll vorher dastehen.
  fehlt.textContent = profile.verifiziert === true && profile.alter_jahre
    ? `Trag bitte einmal dein Geburtsdatum ein – dann zählt dein Alter an deinem Geburtstag von selbst hoch. Es muss zu deinem geprüften Alter (${profile.alter_jahre} Jahre) passen.`
    : 'Trag bitte einmal dein Geburtsdatum ein – dann zählt dein Alter an deinem Geburtstag von selbst hoch.'
  zeigeAlterAnzeige()
}

function zeigeAlterAnzeige() {
  const feld = document.getElementById('profile-geburtsdatum')
  const anzeige = document.getElementById('profile-alter-anzeige')
  if (!feld || !anzeige) return
  const alter = feld.value ? alterAusGeburtsdatum(feld.value) : profile.alter_jahre
  anzeige.textContent = alter != null && alter >= 0 ? `Du bist ${alter} Jahre alt. Firmen sehen nur dein Alter, nie das Datum.` : ''
}

// Die Datenbank-Funktion antwortet mit eigenen, deutschen Saetzen
// (raise exception ... errcode in supabase/geburtsdatum.sql). Die gehoeren
// so zum Nutzer - NUR diese Codes, alles andere (englische Rohtexte von
// Postgres oder dem Netz) geht wie ueberall durch verstaendlich().
function dbMeldung(error) {
  const eigenerSatz = ['22023', '42501', 'P0001'].includes(error?.code) ? error?.message : ''
  return eigenerSatz || verstaendlich(error)
}

// Neues Datum eintragen, falls geaendert. Gibt false zurueck, wenn
// gespeichert werden soll, aber nicht durfte - dann bricht das Speichern ab.
async function speichereGeburtsdatum() {
  const feld = document.getElementById('profile-geburtsdatum')
  if (!feld || feld.disabled || !feld.value || feld.value === geburtsdatum) return true
  const pruefung = pruefeGeburtsdatum(feld.value)
  if (!pruefung.ok) {
    toast(pruefung.fehler, 'fehler')
    feld.focus()
    return false
  }
  const { data, error } = await supabase.rpc('geburtsdatum_setzen', { p_datum: feld.value })
  if (error) {
    toast(dbMeldung(error), 'fehler')
    return false
  }
  geburtsdatum = feld.value
  if (Number.isInteger(data)) profile.alter_jahre = data
  zeigeGeburtsdatumStand()
  return true
}

async function speichereProfil(e) {
  e.preventDefault()
  const btn = e.target.querySelector('button[type=submit]')
  btn.disabled = true
  btn.textContent = 'Speichert...'

  // Erst das Geburtsdatum: Lehnt die Datenbank es ab, wird gar nichts
  // gespeichert - sonst stuende "gespeichert" neben einem alten Datum.
  if (!(await speichereGeburtsdatum())) {
    btn.disabled = false
    btn.textContent = 'Speichern'
    return
  }

  // Das Alter wird NIE mehr mitgeschickt (2.12.2026): Es kommt aus dem
  // Geburtsdatum, und die Datenbank rechnet es selbst.
  const updates = {
    name: document.getElementById('profile-name').value,
    ort: document.getElementById('profile-ort').value
  }

  // Wohnort in Koordinaten umwandeln (für den Umkreis-Filter).
  // Bei einer Stoerung des Geo-Dienstes bleiben vorhandene Koordinaten
  // stehen, statt geloescht zu werden - siehe js/geo.js.
  const geo = await geocode(updates.ort)
  const ortUnbekannt = uebernehmeKoordinaten(updates, geo)

  const { error } = await supabase.from('profiles').update(updates).eq('id', profile.id)

  btn.disabled = false
  btn.textContent = 'Speichern'

  if (error) {
    toast(verstaendlich(error), 'fehler')
    return
  }

  if (ortUnbekannt) {
    // Bei einer Postleitzahl liegt es nicht an der Schreibweise - der
    // Dienst kennt deutsche PLZ fast nie (1 von 10 im Test am 8.9.2026).
    toast(geo.plz
      ? 'Profil gespeichert. Postleitzahlen können wir aber nicht zuverlässig zuordnen – schreib den Ortsnamen (z.B. München), sonst zeigen wir dir keine Entfernungen an.'
      : 'Profil gespeichert. Den Ort konnten wir aber nicht finden – prüf die Schreibweise, sonst zeigen wir dir keine Entfernungen an.',
      'fehler')
  }

  profile = { ...profile, ...updates }
  document.getElementById('user-name').textContent = profile.name
  aktualisiereSidebarUser()
  await ladeJobs()
}

/* ---------- JOBS & BEWERBUNG ---------- */

async function ladeJobs() {
  const grid = document.getElementById('jobs-grid')

  let query = supabase.from('jobs').select('*').eq('aktiv', true)

  // Ohne Altersangabe wurde der Filter frueher einfach weggelassen – ein
  // Schueler ohne Alter bekam dadurch JEDE Anzeige zu sehen, auch eine
  // "ab 18". Gemessen am 1.9.2026 an einem echten Konto: 1 von 4
  // Schuelerprofilen hat kein Alter.
  //
  // Ohne Angabe laesst sich nicht sagen, was erlaubt ist. Also gilt die
  // Untergrenze der Plattform: nur, was jeder ab 13 machen darf. Und der
  // Schueler erfaehrt, warum die Liste kurz ist.
  const alterFehlt = !profile.alter_jahre
  query = query.lte('mindestalter', profile.alter_jahre || MIN_ALTER)

  const hinweis = document.getElementById('alter-fehlt-hinweis')
  if (hinweis) {
    hinweis.hidden = !alterFehlt
    if (alterFehlt) {
      hinweis.textContent = `In deinem Profil fehlt dein Alter. Solange es fehlt, `
        + `zeigen wir dir nur Jobs ab ${MIN_ALTER} Jahren – was darüber hinaus `
        + `erlaubt ist, können wir ohne dein Alter nicht sagen.`
    }
  }

  const { data: jobs, gestoert } = await hole(query.order('erstellt_am', { ascending: false }))

  // Eine Störung ist etwas anderes als "es gibt nichts für dich".
  if (gestoert) {
    renderStats(0, 0)
    renderOnboarding()
    zeigeLadefehler(grid, ladeJobs, 'Deine Jobs konnten gerade nicht geladen werden.')
    return
  }

  if (!jobs.length) {
    renderStats(0, 0)
    renderOnboarding()
    // Die Liste ist nach dem Alter gefiltert – deshalb der Weg zur
    // vollständigen Börse statt einer Sackgasse.
    grid.innerHTML = `
      <div class="empty-state">
        <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="6" y="14" width="36" height="26" rx="4"/><path d="M17 14v-3a4 4 0 014-4h6a4 4 0 014 4v3" stroke-linecap="round"/><path d="M6 24h36" /></svg>
        <p>Für dein Alter ist gerade nichts dabei.</p>
        <p class="fehler-hinweis">Neue Anzeigen kommen laufend dazu. In der offenen Jobbörse siehst du auch Jobs mit höherem Mindestalter.</p>
        <div class="fehler-knoepfe">
          <a class="btn btn-outline" href="jobs.html">Alle Jobs ansehen</a>
        </div>
      </div>`
    return
  }

  const [{ data: bewerbungen }, { data: gemerkte }] = await Promise.all([
    supabase.from('bewerbungen').select('job_id, status').eq('schueler_id', profile.id),
    supabase.from('gemerkte_jobs').select('job_id').eq('schueler_id', profile.id)
  ])
  beworbenIds = new Set((bewerbungen || []).map(b => b.job_id))
  bewerbungsStatus = {}
  ;(bewerbungen || []).forEach(b => { bewerbungsStatus[b.job_id] = b.status || 'ausstehend' })
  gemerkteIds = new Set((gemerkte || []).map(g => g.job_id))

  // Sidebar-Badge: Anzahl Bewerbungen in Prüfung
  const offeneBew = (bewerbungen || []).filter(b => b.status !== 'angenommen' && b.status !== 'abgelehnt').length
  const bewBadge = document.getElementById('badge-bewerbungen-s')
  if (bewBadge) bewBadge.textContent = offeneBew > 0 ? offeneBew : ''

  renderStats(jobs.length, beworbenIds.size)
  renderOnboarding()

  alleJobs = jobs
  wendeJobFilterAn()
}

// Aktueller Filterstand fuer den Job-Alarm. Bewusst dieselben Felder wie
// in wendeJobFilterAn(): Was der Schueler gerade sieht, soll auch das
// sein, worauf der Alarm hoert.
function aktuelleFilter() {
  const wert = id => (document.getElementById(id)?.value ?? '').trim()
  const radiusEl = document.getElementById('filter-radius')
  const radius = radiusEl ? parseInt(radiusEl.value, 10) : 0
  return {
    ort: wert('filter-ort') || profile.ort || '',
    umkreis: radius > 0 ? radius : 25,
    kategorie: wert('filter-kategorie'),
    arbeitszeit: wert('filter-arbeitszeit'),
    minLohn: parseFloat(wert('filter-gehalt')) || null,
  }
}

function wendeJobFilterAn() {
  const suche = document.getElementById('filter-suche').value.trim().toLowerCase()
  const ort = document.getElementById('filter-ort').value.trim().toLowerCase()
  const gehalt = parseFloat(document.getElementById('filter-gehalt').value) || null
  const kategorie = document.getElementById('filter-kategorie').value
  const arbeitszeit = document.getElementById('filter-arbeitszeit').value
  const sortierung = document.getElementById('sortierung').value
  const radiusEl = document.getElementById('filter-radius')
  const radius = radiusEl ? parseInt(radiusEl.value) : 0
  const habeKoord = profile.lat != null && profile.lon != null

  let gefiltert = alleJobs.filter(job => {
    if (!passtZurSuche(job, suche)) return false
    if (ort && !(job.ort || '').toLowerCase().includes(ort)) return false
    if (gehalt && !(job.stundenlohn >= gehalt)) return false
    if (kategorie && job.kategorie !== kategorie) return false
    if (arbeitszeit && job.arbeitszeit !== arbeitszeit) return false
    if (nurGemerkte && !gemerkteIds.has(job.id)) return false
    if (radius > 0 && habeKoord) {
      const d = distanzKm(profile.lat, profile.lon, job.lat, job.lon)
      if (d == null || d > radius) return false
    }
    return true
  })

  if (sortierung === 'lohn') {
    gefiltert = [...gefiltert].sort((a, b) => (b.stundenlohn || 0) - (a.stundenlohn || 0))
  }

  renderJobs(gefiltert)
  zeigeAktiveFilter()
}

/* ---------- AKTIVE FILTER + FILTER-PANEL ---------- */

// Gesetzte Filter als entfernbare Chips ueber den Ergebnissen (ohne Freitext).
function aktiveFilterListe() {
  const wert = id => document.getElementById(id)?.value || ''
  const liste = []
  if (wert('filter-ort').trim()) liste.push({ id: 'filter-ort', text: 'Ort: ' + wert('filter-ort').trim() })
  if (wert('filter-kategorie')) liste.push({ id: 'filter-kategorie', text: wert('filter-kategorie') })
  if (wert('filter-gehalt')) liste.push({ id: 'filter-gehalt', text: 'ab ' + wert('filter-gehalt') + ' €/Std' })
  if (wert('filter-arbeitszeit')) liste.push({ id: 'filter-arbeitszeit', text: wert('filter-arbeitszeit') })
  const r = parseInt(wert('filter-radius')) || 0
  if (r > 0) liste.push({ id: 'filter-radius', text: 'max. ' + r + ' km' })
  if (nurGemerkte) liste.push({ id: 'merkliste', text: '♥ Nur Gemerkte' })
  return liste
}

function zeigeAktiveFilter() {
  const aktiv = aktiveFilterListe()
  const zaehler = document.getElementById('filter-anzahl')
  if (zaehler) zaehler.textContent = aktiv.length ? String(aktiv.length) : ''

  const box = document.getElementById('aktive-filter')
  if (!box) return
  box.innerHTML = aktiv.map(f =>
    `<span class="filter-chip">${escapeHtml(f.text)}
       <button type="button" data-weg="${f.id}" aria-label="Filter ${escapeHtml(f.text)} entfernen">×</button>
     </span>`).join('')

  box.querySelectorAll('[data-weg]').forEach(btn => {
    btn.addEventListener('click', () => {
      const ziel = btn.dataset.weg
      if (ziel === 'merkliste') {
        nurGemerkte = false
        const mb = document.getElementById('merkliste-toggle')
        mb.textContent = '♡ Nur Gemerkte'
        mb.setAttribute('aria-pressed', 'false')
      } else if (ziel === 'filter-radius') {
        document.getElementById('filter-radius').value = 0
        document.getElementById('radius-wert').textContent = 'Egal'
      } else {
        document.getElementById(ziel).value = ''
      }
      wendeJobFilterAn()
    })
  })
}

function alleFilterZuruecksetzen() {
  ;['filter-suche', 'filter-ort', 'filter-kategorie', 'filter-gehalt', 'filter-arbeitszeit'].forEach(id => {
    const el = document.getElementById(id)
    if (el) el.value = ''
  })
  const r = document.getElementById('filter-radius')
  if (r) { r.value = 0; document.getElementById('radius-wert').textContent = 'Egal' }
  if (nurGemerkte) {
    nurGemerkte = false
    const mb = document.getElementById('merkliste-toggle')
    mb.textContent = '♡ Nur Gemerkte'
    mb.setAttribute('aria-pressed', 'false')
  }
  const sort = document.getElementById('sortierung')
  if (sort) sort.value = 'neueste'
  schliesseFilterPanel()
  wendeJobFilterAn()
}

function schliesseFilterPanel() {
  document.getElementById('filter-panel')?.classList.remove('offen')
  document.getElementById('filter-hintergrund')?.classList.remove('offen')
  document.getElementById('filter-oeffnen')?.setAttribute('aria-expanded', 'false')
  document.body.style.overflow = ''
}

function initFilterPanel() {
  const panel = document.getElementById('filter-panel')
  const hintergrund = document.getElementById('filter-hintergrund')
  const oeffnen = document.getElementById('filter-oeffnen')
  if (!panel || !oeffnen) return

  const setzeOffen = offen => {
    panel.classList.toggle('offen', offen)
    hintergrund?.classList.toggle('offen', offen)
    oeffnen.setAttribute('aria-expanded', String(offen))
    document.body.style.overflow = offen ? 'hidden' : ''
  }
  oeffnen.addEventListener('click', () => setzeOffen(!panel.classList.contains('offen')))
  document.getElementById('filter-schliessen')?.addEventListener('click', () => setzeOffen(false))
  hintergrund?.addEventListener('click', () => setzeOffen(false))
  document.addEventListener('keydown', e => { if (e.key === 'Escape') setzeOffen(false) })

  document.getElementById('filter-reset-alle')?.addEventListener('click', alleFilterZuruecksetzen)
}

async function toggleMerken(jobId, btn) {
  const istGemerkt = gemerkteIds.has(jobId)
  btn.disabled = true

  // Frueher lief die Erfolgsmeldung auch dann, wenn das Speichern
  // fehlschlug - und sagte dabei das GEGENTEIL: Wer einen Job merken
  // wollte und scheiterte, las "Job entfernt". Der Fehler selbst wurde
  // gar nicht erwaehnt.
  let fehler = null
  try {
    const { error } = istGemerkt
      ? await supabase.from('gemerkte_jobs')
          .delete().eq('schueler_id', profile.id).eq('job_id', jobId)
      : await supabase.from('gemerkte_jobs')
          .insert({ schueler_id: profile.id, job_id: jobId })
    fehler = error
  } catch (e) {
    fehler = e
  }

  btn.disabled = false

  if (fehler) {
    toast(verstaendlich(fehler, istGemerkt ? 'Das Entfernen' : 'Das Merken'), 'fehler')
    return
  }

  if (istGemerkt) gemerkteIds.delete(jobId)
  else gemerkteIds.add(jobId)

  btn.classList.toggle('gemerkt', !istGemerkt)
  toast(istGemerkt ? 'Job entfernt' : 'Job gemerkt ❤')
  if (nurGemerkte) wendeJobFilterAn()
}

function renderJobs(jobs) {
  const grid = document.getElementById('jobs-grid')
  const zaehler = document.getElementById('jobs-count')
  if (zaehler) zaehler.textContent = `${jobs.length} Job${jobs.length === 1 ? '' : 's'} gefunden`

  if (!jobs.length) {
    grid.innerHTML = `
      <div class="empty-state">
        <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="6" y="14" width="36" height="26" rx="4"/><path d="M17 14v-3a4 4 0 014-4h6a4 4 0 014 4v3" stroke-linecap="round"/><path d="M6 24h36" /></svg>
        <p>${nurGemerkte ? 'Du hast noch keine Jobs gemerkt. Klick auf das Herz bei einem Job!' : 'Keine Jobs passen zu diesem Filter.'}</p>
        <button type="button" class="btn btn-outline" id="filter-reset-leer" style="margin-top:14px;">${nurGemerkte ? 'Wieder alle Jobs zeigen' : 'Filter zurücksetzen'}</button>
      </div>`
    document.getElementById('filter-reset-leer')?.addEventListener('click', alleFilterZuruecksetzen)
    return
  }

  grid.innerHTML = jobs.map(job => {
    const dist = (profile.lat != null && job.lat != null) ? distanzKm(profile.lat, profile.lon, job.lat, job.lon) : null
    return jobKarteHtml(job, {
      titelAlsKnopf: true,
      merkbar: true,
      gemerkt: gemerkteIds.has(job.id),
      distanz: dist,
      fussHtml: beworbenIds.has(job.id)
        ? `<div class="job-status job-status--${bewerbungsStatus[job.id] || 'ausstehend'}">${schuelerStatusLabel(bewerbungsStatus[job.id])}</div>`
        : `<button class="btn btn-green btn-full" style="margin-top:14px;" data-job-id="${job.id}" data-job-titel="${escapeHtml(job.titel)}">Jetzt bewerben</button>`,
    })
  }).join('')

  grid.querySelectorAll('button[data-job-id]').forEach(btn => {
    btn.addEventListener('click', () => oeffneBewerbungsModal(btn.dataset.jobId, btn.dataset.jobTitel, btn))
  })
  grid.querySelectorAll('button[data-merken]').forEach(btn => {
    btn.addEventListener('click', () => toggleMerken(btn.dataset.merken, btn))
  })
  grid.querySelectorAll('[data-detail]').forEach(karte => {
    karte.addEventListener('click', (e) => {
      if (e.target.closest('button')) return // Buttons (Merken/Bewerben) nicht abfangen
      oeffneDetail(karte.dataset.detail)
    })
  })
  // Tastatur-Zugang zur Karte: der Jobtitel ist ein echter Knopf.
  // (Kein role="button" auf der Karte selbst - sie enthaelt bereits
  //  Knoepfe zum Merken/Bewerben, das liest sich in Screenreadern falsch.)
  grid.querySelectorAll('button[data-detail-btn]').forEach(btn => {
    btn.addEventListener('click', () => oeffneDetail(btn.dataset.detailBtn))
  })
}

// Ein geteilter Link fuehrt jetzt auch fuer Angemeldete irgendwohin
// (9.9.2026).
//
// DER BEFUND: job.html hat einen "Link kopieren"-Knopf - Teilen ist also
// ausdruecklich vorgesehen. Nur pruefte die Seite nie, ob der Empfaenger
// angemeldet ist: Sie zeigte zweimal "Kostenlos registrieren &
// bewerben". Wer laengst ein Konto hat, landete in einem
// Registrierungsformular. Und `dashboard-schueler.html` kannte gar
// keinen Parameter - es gab also keinen Weg vom geteilten Link zur
// Bewerbung.
//
// jobs.html konnte das laengst (`?job=`); hier fehlte es.
async function oeffneGeteilteAnzeige() {
  const id = new URLSearchParams(location.search).get('job')
  if (!id) return

  // Die Adresse wieder saubermachen: Ein Neuladen soll das Fenster nicht
  // ein zweites Mal aufziehen, und der Link im Verlauf soll stimmen.
  history.replaceState(null, '', location.pathname)

  if (alleJobs.some(j => j.id === id)) { oeffneDetail(id); return }

  // Nicht in der eigenen Liste - dann gehoert gesagt, WARUM. "Nichts
  // passiert" waere hier die schlechteste Antwort: Der Schueler hat
  // gerade auf einen Link geklickt, den ihm jemand geschickt hat.
  const { data: job } = await supabase
    .from('jobs').select('titel, mindestalter, aktiv').eq('id', id).maybeSingle()

  if (!job || job.aktiv === false) {
    toast('Diese Anzeige gibt es nicht mehr – sie wurde zurückgezogen oder pausiert.', 'fehler')
    return
  }
  const meins = profile.alter_jahre
  if (job.mindestalter != null && meins != null && meins < job.mindestalter) {
    toast(`„${job.titel}" ist ab ${job.mindestalter} Jahren ausgeschrieben – dafür bist du `
      + `mit ${meins} noch zu jung. Das ist keine Entscheidung der Firma, sondern `
      + 'das Jugendarbeitsschutzgesetz.', 'fehler')
    return
  }
  toast(`„${job.titel}" passt gerade nicht zu deinen Filtern – setz sie oben zurück.`, 'info')
}

function oeffneDetail(jobId) {
  const job = alleJobs.find(j => j.id === jobId)
  if (!job) return

  supabase.rpc('job_aufruf_zaehlen', { p_job: jobId }).then(() => {}, () => {}) // ohne .then() geht nichts raus

  document.getElementById('detail-titel').textContent = job.titel
  document.getElementById('detail-body').innerHTML = `
    <p class="company-name" style="margin-top:4px;">${ICONS.pin} ${escapeHtml(job.ort || '')}${job.kategorie ? ` <span class="kategorie-chip">${escapeHtml(job.kategorie)}</span>` : ''}${job.arbeitszeit ? ` <span class="arbeitszeit-chip">🕐 ${escapeHtml(job.arbeitszeit)}</span>` : ''}</p>
    <div class="job-meta" style="margin:14px 0;">
      <span>${ICONS.age} ${job.mindestalter == null ? 'Alter auf Anfrage' : `ab ${job.mindestalter} Jahren`}</span>
      ${job.stundenlohn ? `<span class="lohn-highlight">${lohnText(job.stundenlohn)} €/Std</span>` : ''}
      ${job.verfuegbarkeit ? `<span>${ICONS.clock} ${escapeHtml(job.verfuegbarkeit)}</span>` : ''}
    </div>
    <div class="job-beschreibung-fenster">${beschreibungHtml(job.beschreibung)}</div>
    <div style="margin-top:12px; text-align:right;">${meldeButtonHtml('data-melde-job')}</div>
  `

  document.querySelector('#detail-body [data-melde-job]')?.addEventListener('click', () => {
    oeffneMeldeDialog({ typ: 'job', jobId: job.id, titel: job.titel, zitat: [job.titel, job.firma_name].filter(Boolean).join(' · '), meineId: profile.id })
  })

  const btn = document.getElementById('detail-bewerben-btn')
  const beworben = beworbenIds.has(job.id)
  btn.textContent = beworben ? schuelerStatusLabel(bewerbungsStatus[job.id]) : 'Jetzt bewerben'
  btn.disabled = beworben
  btn.className = beworben ? `job-status job-status--${bewerbungsStatus[job.id] || 'ausstehend'}` : 'btn btn-green btn-full'
  btn.style.marginTop = '20px'
  btn.style.width = '100%'
  btn.onclick = beworben ? null : () => {
    document.getElementById('job-detail-overlay').classList.remove('open')
    const kartenBtn = document.querySelector(`button[data-job-id="${job.id}"]`)
    oeffneBewerbungsModal(job.id, job.titel, kartenBtn)
  }

  document.getElementById('job-detail-overlay').classList.add('open')
  renderDetailBewertungen(job)
}

function sterneHtml(n) {
  let h = ''
  for (let i = 1; i <= 5; i++) h += `<span class="${i <= n ? '' : 'leer'}">★</span>`
  return `<span class="sterne-anzeige">${h}</span>`
}

function bewertungKarte(b) {
  const datum = b.erstellt_am ? new Date(b.erstellt_am).toLocaleDateString('de-DE', { year: 'numeric', month: 'short' }) : ''
  return `<div class="bewertung-card">
    <div class="kopf"><span class="name">${escapeHtml(b.schueler_name || 'Schüler:in')}</span><span class="verifiziert">✓ war hier</span></div>
    ${sterneHtml(b.sterne)}
    ${b.kommentar ? `<p>${escapeHtml(b.kommentar)}</p>` : ''}
    ${datum ? `<span class="datum">${datum}</span>` : ''}
  </div>`
}

// Zeigt Firmen-Bewertungen im Job-Detail. Angenommene Schüler bekommen ein Abgabe-Formular.
async function renderDetailBewertungen(job) {
  const body = document.getElementById('detail-body')
  let wrap = document.getElementById('detail-bewertungen')
  if (!wrap) {
    wrap = document.createElement('div')
    wrap.id = 'detail-bewertungen'
    wrap.style.marginTop = '8px'
    body.appendChild(wrap)
  }
  if (!job.firma_id) { wrap.innerHTML = ''; return }

  const { data } = await supabase.from('bewertungen')
    .select('sterne, kommentar, schueler_name, schueler_id, erstellt_am')
    .eq('firma_id', job.firma_id)
    .order('erstellt_am', { ascending: false })
  const liste = data || []
  const meine = liste.find(b => b.schueler_id === profile.id)
  const darfBewerten = bewerbungsStatus[job.id] === 'angenommen'

  let html = ''
  if (liste.length) {
    const schnitt = liste.reduce((s, b) => s + b.sterne, 0) / liste.length
    html += `<h3 style="margin-top:22px; font-size:1.05rem;">Bewertungen von ${escapeHtml(job.firma_name || 'dieser Firma')}</h3>`
    html += `<div class="bewertung-summary">${sterneHtml(Math.round(schnitt))}<span class="schnitt">${schnitt.toFixed(1)}</span><span class="anzahl">aus ${liste.length} ${liste.length === 1 ? 'Bewertung' : 'Bewertungen'}</span></div>`
    html += `<div class="bewertung-liste">${liste.slice(0, 5).map(bewertungKarte).join('')}</div>`
  }

  if (darfBewerten) {
    const start = meine ? meine.sterne : 0
    const sterne = [1, 2, 3, 4, 5].map(i => `<span data-wert="${i}" class="${i <= start ? 'aktiv' : ''}">★</span>`).join('')
    html += `<div class="bewerten-box">
      <h4>${meine ? 'Deine Bewertung bearbeiten' : `Wie war es bei ${escapeHtml(job.firma_name || 'dieser Firma')}?`}</h4>
      <p class="hinweis">Du siehst dieses Formular, weil du hier angenommen wurdest. Nur eine Bewertung pro Firma.</p>
      <div class="sterne-wahl" id="sterne-wahl">${sterne}</div>
      <textarea id="bewertung-text" maxlength="600" placeholder="Was sollten andere Schüler wissen? (optional)">${meine ? escapeHtml(meine.kommentar || '') : ''}</textarea>
      <div style="display:flex; gap:10px; margin-top:12px; align-items:center; flex-wrap:wrap;">
        <button type="button" class="btn btn-green" id="bewertung-senden">${meine ? 'Aktualisieren' : 'Bewertung abschicken'}</button>
        ${meine ? '<button type="button" class="btn btn-outline" id="bewertung-loeschen">Löschen</button>' : ''}
        <span id="bewertung-status" style="font-size:0.82rem; color:var(--ink-soft);"></span>
      </div>
    </div>`
  }

  wrap.innerHTML = html
  if (darfBewerten) verdrahteBewertenBox(job, meine)
}

function verdrahteBewertenBox(job, meine) {
  let gewaehlt = meine ? meine.sterne : 0
  const wahl = document.getElementById('sterne-wahl')
  wahl.querySelectorAll('span').forEach(s => {
    s.addEventListener('click', () => {
      gewaehlt = Number(s.dataset.wert)
      wahl.querySelectorAll('span').forEach(x => x.classList.toggle('aktiv', Number(x.dataset.wert) <= gewaehlt))
    })
  })

  document.getElementById('bewertung-senden').addEventListener('click', async () => {
    const status = document.getElementById('bewertung-status')
    if (!gewaehlt) { status.textContent = 'Bitte Sterne wählen.'; return }
    const kommentar = document.getElementById('bewertung-text').value.trim()
    status.textContent = 'Speichere …'
    const { error } = await supabase.from('bewertungen').upsert({
      firma_id: job.firma_id,
      schueler_id: profile.id,
      schueler_name: (profile.name || '').split(' ')[0] || 'Schüler:in',
      sterne: gewaehlt,
      kommentar: kommentar || null
    }, { onConflict: 'firma_id,schueler_id' })
    if (error) { status.textContent = verstaendlich(error); return }
    toast('Danke für deine Bewertung! ⭐')
    renderDetailBewertungen(job)
  })

  const del = document.getElementById('bewertung-loeschen')
  if (del) del.addEventListener('click', async () => {
    const { error } = await supabase.from('bewertungen').delete()
      .eq('firma_id', job.firma_id).eq('schueler_id', profile.id)
    if (error) { document.getElementById('bewertung-status').textContent = verstaendlich(error); return }
    toast('Bewertung gelöscht')
    renderDetailBewertungen(job)
  })
}

async function oeffneBewerbungsModal(jobId, jobTitel, btn) {
  if (!profile.verifiziert) {
    toast('Bitte verifiziere dich zuerst als Schüler, dann kannst du dich bewerben.', 'info')
    document.querySelector('.sidebar-item[data-view="verifizierung"]').click()
    return
  }

  // Lebenslauf-Stand vor der Prüfung sichern, damit Firmen immer den aktuellen Stand sehen
  await persistiereLebenslauf()

  if (!lebenslaufVollstaendig()) {
    toast('Fülle zuerst deinen Lebenslauf aus (Schule + mind. ein Abschnitt).', 'info')
    document.querySelector('.sidebar-item[data-view="lebenslauf"]').click()
    return
  }

  // Das ganze Job-Objekt mitnehmen: Der Anschreiben-Coach stellt je nach
  // Kategorie eine andere Frage und nennt die Verfuegbarkeit aus der
  // Anzeige. Mit nur der Id waere das nicht moeglich.
  const job = alleJobs.find(j => j.id === jobId) || { id: jobId, titel: jobTitel }
  aktuelleBewerbung = { jobId, job, btn, zeugnisDatei: null }

  document.getElementById('bewerbung-job-titel').textContent = jobTitel
  document.getElementById('bewerbung-motivation').value = ''
  document.getElementById('bewerbung-telefon').value = ''
  document.getElementById('bewerbung-zeugnis-status').textContent = 'Kein Zeugnis ausgewählt'

  // Coach zuruecksetzen - sonst stuenden die Antworten zum vorigen Job
  // noch da und bauten ein Anschreiben fuer die falsche Stelle.
  letzterCoachText = ''
  coachUeberschreiben = false
  baueCoachFragen(job)
  document.getElementById('coach-inhalt').hidden = true
  document.getElementById('coach-auf').setAttribute('aria-expanded', 'false')
  document.getElementById('coach-rueckmeldung').innerHTML = ''

  setzeCvWahlZurueck()
  document.getElementById('bewerbung-overlay').classList.add('open')
}

function schliesseModal() {
  document.getElementById('bewerbung-overlay').classList.remove('open')
  aktuelleBewerbung = null
}

/* ---------- LEBENSLAUF-WAHL IM BEWERBUNGS-MODAL ---------- */

let cvEigenDatei = null

function cvExportDaten() {
  return { ...profile, bloecke, cv_design: cvDesign }
}

function initCvWahl() {
  const autoRadio = document.getElementById('cv-wahl-auto')
  const uploadRadio = document.getElementById('cv-wahl-upload')
  const zeigeWahl = () => {
    document.getElementById('cv-wahl-info').style.display = autoRadio.checked && !autoRadio.disabled ? 'flex' : 'none'
    document.getElementById('cv-upload-zeile').style.display = uploadRadio.checked ? 'block' : 'none'
  }
  autoRadio.addEventListener('change', zeigeWahl)
  uploadRadio.addEventListener('change', zeigeWahl)

  document.getElementById('cv-eigen-btn').addEventListener('click', () => document.getElementById('cv-eigen-datei').click())
  document.getElementById('cv-eigen-datei').addEventListener('change', (e) => {
    const f = e.target.files[0]
    if (!f) return
    if (f.type !== 'application/pdf') { toast('Bitte eine PDF-Datei wählen.', 'fehler'); e.target.value = ''; return }
    if (f.size > 5 * 1024 * 1024) { toast('Die Datei ist zu groß (max. 5 MB).', 'fehler'); e.target.value = ''; return }
    cvEigenDatei = f
    document.getElementById('cv-eigen-status').textContent = f.name
  })

  document.getElementById('cv-vorschau-link').addEventListener('click', async (e) => {
    e.preventDefault()
    try {
      const doc = await erzeugeLebenslaufPdf(cvExportDaten())
      window.open(doc.output('bloburl'), '_blank')
    } catch (err) { toast(verstaendlich(err, 'Die Vorschau'), 'fehler') }
  })
}

// Beim Öffnen des Modals: Wahl zurücksetzen + Mini-Vorschau zeichnen
function setzeCvWahlZurueck() {
  const hatCv = blockHatInhalt()
  const autoRadio = document.getElementById('cv-wahl-auto')
  const uploadRadio = document.getElementById('cv-wahl-upload')
  cvEigenDatei = null
  document.getElementById('cv-eigen-status').textContent = 'Keine Datei'
  document.getElementById('cv-eigen-datei').value = ''

  autoRadio.disabled = !hatCv
  document.getElementById('cv-wahl-auto-label').classList.toggle('deaktiviert', !hatCv)
  document.getElementById('cv-wahl-leer').style.display = hatCv ? 'none' : 'block'
  if (hatCv) autoRadio.checked = true
  else uploadRadio.checked = true

  document.getElementById('cv-wahl-info').style.display = hatCv ? 'flex' : 'none'
  document.getElementById('cv-upload-zeile').style.display = hatCv ? 'none' : 'block'

  if (hatCv) zeichneCvMini()
}

// Miniatur: Seite 1 des echten PDFs, klein gerendert (pdf.js wird erst bei Bedarf geladen)
async function zeichneCvMini() {
  try {
    if (!window.pdfjsLib) {
      await new Promise((ok, nein) => {
        const s = document.createElement('script')
        s.src = 'js/vendor/pdfjs-3.11.174-pdf.min.js'
        s.onload = ok; s.onerror = nein
        document.head.appendChild(s)
      })
    }
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'js/vendor/pdfjs-3.11.174-pdf.worker.min.js'
    const doc = await erzeugeLebenslaufPdf(cvExportDaten())
    const pdf = await window.pdfjsLib.getDocument({ data: doc.output('arraybuffer'), isEvalSupported: false }).promise
    const page = await pdf.getPage(1)
    const vp = page.getViewport({ scale: 0.32 })
    const canvas = document.getElementById('cv-mini')
    canvas.width = vp.width; canvas.height = vp.height
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise
  } catch { /* Miniatur ist nice-to-have – Fehler nicht blockierend */ }
}

async function sendeBewerbung(e) {
  e.preventDefault()
  const btn = e.target.querySelector('button[type=submit]')
  btn.disabled = true
  btn.textContent = 'Wird gesendet...'

  const { jobId } = aktuelleBewerbung
  const zeugnisDatei = await verkleinereBild(aktuelleBewerbung.zeugnisDatei, 'dokument')
  let zeugnis_url = null

  // Freiwillige Rueckrufnummer. Dieselbe Regel wie in der Datenbank
  // (bewerbungen_telefon_check) - sonst lehnt sie erst nach dem Hochladen ab.
  const telefon = document.getElementById('bewerbung-telefon').value.trim().replace(/\s+/g, ' ') || null
  if (telefon && !/^[0-9 +()/-]{6,25}$/.test(telefon)) {
    toast('Die Telefonnummer sieht nicht richtig aus – nur Ziffern, Leerzeichen und + ( ) / - . Oder lass das Feld leer.', 'fehler')
    btn.disabled = false
    btn.textContent = 'Bewerbung absenden'
    return
  }

  if (zeugnisDatei) {
    const pruefung = pruefeFuerBucket(zeugnisDatei, 'zeugnisse')
    if (!pruefung.ok) {
      toast(pruefung.fehler, 'fehler')
      btn.disabled = false
      btn.textContent = 'Bewerbung absenden'
      return
    }
    // Pfad aus dem MIME-Typ, nicht aus dem Dateinamen - sonst bleibt bei
    // einer zweiten Bewerbung mit anderem Dateiformat das alte Zeugnis
    // unerreichbar liegen. Siehe js/dokument-pfad.js.
    const path = dokumentPfad(profile.id, `${jobId}/zeugnis`, zeugnisDatei.type)
    const { error: uploadError } = await supabase.storage.from('zeugnisse').upload(path, zeugnisDatei, { upsert: true })
    if (uploadError) {
      toast(verstaendlich(uploadError, 'Das Hochladen des Zeugnisses'), 'fehler')
      btn.disabled = false
      btn.textContent = 'Bewerbung absenden'
      return
    }
    zeugnis_url = path
  }

  // Lebenslauf anhängen: automatisch erzeugtes PDF oder eigene Datei
  const wahl = document.querySelector('input[name="cv-wahl"]:checked')?.value || 'auto'
  let lebenslaufPfad = null
  try {
    if (wahl === 'auto' && blockHatInhalt()) {
      btn.textContent = 'Erzeuge Lebenslauf-PDF…'
      const blob = await lebenslaufAlsBlob(cvExportDaten())
      lebenslaufPfad = `${profile.id}/${jobId}/lebenslauf.pdf`
      const { error: cvErr } = await supabase.storage.from('zeugnisse')
        .upload(lebenslaufPfad, blob, { upsert: true, contentType: 'application/pdf' })
      if (cvErr) { lebenslaufPfad = null } // Bewerbung trotzdem absenden – Firma kann live generieren
    } else if (wahl === 'upload') {
      if (!cvEigenDatei) {
        toast('Bitte wähle dein Lebenslauf-PDF aus – oder nimm die automatische Variante.', 'fehler')
        btn.disabled = false
        btn.textContent = 'Bewerbung absenden'
        return
      }
      btn.textContent = 'Lade Lebenslauf hoch…'
      lebenslaufPfad = `${profile.id}/${jobId}/lebenslauf.pdf`
      const { error: upErr } = await supabase.storage.from('zeugnisse')
        .upload(lebenslaufPfad, cvEigenDatei, { upsert: true, contentType: 'application/pdf' })
      if (upErr) {
        toast(verstaendlich(upErr, 'Das Hochladen des Lebenslaufs'), 'fehler')
        btn.disabled = false
        btn.textContent = 'Bewerbung absenden'
        return
      }
    }
  } catch (e) {
    lebenslaufPfad = null // Auto-PDF fehlgeschlagen -> nicht blockieren
  }

  btn.textContent = 'Wird gesendet…'
  const { error } = await supabase.from('bewerbungen').insert({
    job_id: jobId,
    schueler_id: profile.id,
    // Leer heisst leer - nicht eine leere Zeichenkette, die im
    // Firmen-Dashboard als "Anschreiben vorhanden" durchgeht.
    motivationsschreiben: document.getElementById('bewerbung-motivation').value.trim() || null,
    zeugnis_url,
    // Nur mitschicken, wenn angegeben: So bleibt das Absenden auch dann
    // moeglich, wenn die Spalte (noch) fehlt.
    ...(telefon ? { telefon } : {}),
    // Gleich mit anlegen statt nachtraeglich per UPDATE (2.9.2026).
    //
    // Vorher stand der Pfad in einem UPDATE hinter dem INSERT - mit dem
    // Kommentar, das schlage "leise fehl, falls die Spalte fehlt". Die
    // Spalte gibt es aber. Was fehlschlug, war etwas anderes: Ein Schueler
    // hat auf `bewerbungen` GAR KEINE UPDATE-Regel. Das UPDATE traf also
    // null Zeilen, ohne Fehler.
    //
    // Nachgemessen in der echten Datenbank: 0 von 3 Bewerbungen hatten
    // einen lebenslauf_url. Die Firma fiel deshalb IMMER auf die
    // Live-Erzeugung zurueck - und sah damit den HEUTIGEN Lebenslauf,
    // nicht den, mit dem sich jemand beworben hat. Wer seinen Lebenslauf
    // danach aendert, aenderte rueckwirkend, was die Firma sieht.
    //
    // Der Pfad steht hier laengst fest (das PDF ist oben schon hochgeladen),
    // also gehoert er in den INSERT. Dafuer gibt es eine Regel.
    lebenslauf_url: lebenslaufPfad
  })

  btn.disabled = false
  btn.textContent = 'Bewerbung absenden'

  if (error) {
    toast(verstaendlich(error), 'fehler')
    return
  }

  const jobBtn = aktuelleBewerbung.btn
  jobBtn.textContent = 'Bereits beworben'
  jobBtn.disabled = true
  jobBtn.classList.remove('btn-green')
  jobBtn.classList.add('btn-outline')

  schliesseModal()
  toast('Bewerbung abgeschickt! 🚀')
  await ladeJobs()
}

function schuelerStatusLabel(status) {
  if (status === 'angenommen') return '🎉 Angenommen – die Firma meldet sich!'
  if (status === 'abgelehnt') return 'Diesmal nicht geklappt – dranbleiben!'
  if (status === 'zurueckgezogen') return 'Bewerbung zurückgezogen'
  return '⏳ Beworben – Antwort ausstehend'
}

function renderStats(matchCount, beworbenCount) {
  document.getElementById('stats-row').innerHTML = `
    <div class="stat-box"><b>${matchCount}</b><span>Passende Jobs</span></div>
    <div class="stat-box"><b>${beworbenCount}</b><span>Deine Bewerbungen</span></div>
  `
  const neu = alleJobs.filter(j => j.erstellt_am && (Date.now() - new Date(j.erstellt_am).getTime()) < 72 * 3600 * 1000).length
  document.getElementById('badge-jobs').textContent = neu > 0 ? neu : ''
}

function escapeHtml(str) {
  const div = document.createElement('div')
  div.textContent = str
  return div.innerHTML
}

init()
