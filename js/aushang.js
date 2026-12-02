// Aushang mit QR-Code zum Ausdrucken (2.12.2026)
//
// Eine Firma oeffnet aus "Meine Anzeigen" heraus aushang.html?id=<job>,
// druckt das Blatt (oder speichert es als PDF) und haengt es auf. Ein
// Schueler scannt den QR-Code und ist direkt auf job.html?id=<job>.
//
// So kommen Schueler aus genau dem Ort auf die Seite, an dem es den Job
// gibt - ohne Werbekosten. Der QR-Code entsteht im Browser (js/qr.js),
// es geht keine Adresse an einen fremden Dienst.
import { supabase } from './supabase.js'
import { hole } from './zustand.js'
import { lohnText, kurzBeschreibung } from './job-karte.js'
import { qrSvg } from './qr.js'

const blatt = document.getElementById('aushang')
const rahmen = document.getElementById('aushang-rahmen')
const knopf = document.getElementById('aushang-drucken')
const hinweis = document.getElementById('aushang-hinweis')

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

// Nicht endlos: Ein Aushang ist kein Ort fuer einen Roman.
function kuerze(text, max) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  const schnitt = t.slice(0, max)
  return schnitt.slice(0, Math.max(schnitt.lastIndexOf(' '), max - 20)).replace(/[,;:.\s–-]+$/, '') + ' …'
}

function zeigeFehler(titel, text) {
  blatt.innerHTML = `<div class="aushang-fehler"><h2>${esc(titel)}</h2><p>${esc(text)}</p>
    <p><a class="btn btn-outline" href="dashboard-firma.html?ansicht=jobs">Zu meinen Anzeigen</a></p></div>`
  blatt.classList.add('aushang-blatt--leer')
}

// Auf schmalen Bildschirmen das A4-Blatt verkleinert zeigen, statt es
// seitlich abzuschneiden. Gedruckt wird immer in voller Groesse.
function passeAn() {
  const breite = rahmen.clientWidth
  const a4 = blatt.offsetWidth || 794
  blatt.style.zoom = breite && breite < a4 ? String(breite / a4) : ''
}

export function aushangHtml(job, firmaName, adresse) {
  const fakten = [
    ['Lohn', job.stundenlohn ? `${lohnText(job.stundenlohn)} € pro Stunde` : 'nach Absprache'],
    ['Alter', job.mindestalter == null ? 'auf Anfrage' : `ab ${job.mindestalter} Jahren`],
    ['Wann', job.verfuegbarkeit || job.arbeitszeit || 'nach Absprache'],
    ['Wo', job.ort || 'vor Ort'],
  ]
  const text = kuerze(kurzBeschreibung(job.beschreibung), 220)
  return `
    <div class="aushang-balken" aria-hidden="true"></div>
    <header class="aushang-kopf">
      <img src="assets/logo.png" alt="SchülerMatch" width="480" height="91" class="aushang-logo">
      <span class="aushang-marke">Minijob für Schüler</span>
    </header>
    <p class="aushang-ruf">Wir suchen dich!</p>
    <h2 class="aushang-titel">${esc(kuerze(job.titel || 'Aushilfe gesucht', 70))}</h2>
    ${firmaName ? `<p class="aushang-firma">${esc(firmaName)}</p>` : ''}
    <dl class="aushang-fakten">
      ${fakten.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(kuerze(v, 48))}</dd></div>`).join('')}
    </dl>
    ${text ? `<p class="aushang-text">${esc(text)}</p>` : ''}
    <ol class="aushang-schritte">
      <li><b>Scannen</b><span>mit der Handykamera, ohne App</span></li>
      <li><b>Ansehen</b><span>Lohn, Zeiten und wer wir sind</span></li>
      <li><b>Bewerben</b><span>kostenlos, in zwei Minuten</span></li>
    </ol>
    <div class="aushang-qr-feld">
      <div class="aushang-qr">${qrSvg(adresse, { titel: 'QR-Code zur Anzeige auf SchülerMatch' })}</div>
      <div class="aushang-qr-text">
        <p class="aushang-scan">Scan mich</p>
        <p>Handykamera drauf halten, Anzeige öffnen und in zwei Minuten bewerben.</p>
        <p class="aushang-adresse">${esc(adresse.replace(/^https?:\/\//, '').replace(/\/job\.html.*$/, ''))}</p>
      </div>
    </div>
    <p class="aushang-fuss">
      Kostenlos für Schüler · Arbeitgeber von SchülerMatch geprüft · Bewerbung ohne Papierkram
    </p>`
}

async function lade() {
  const id = new URLSearchParams(location.search).get('id')
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    zeigeFehler('Keine Anzeige ausgewählt', 'Öffne den Aushang über „Meine Anzeigen“ in deinem Firmen-Dashboard – dort hat jede Anzeige den Knopf „Aushang drucken“.')
    return
  }

  const { data: job, gestoert } = await hole(supabase.from('jobs').select('*').eq('id', id).maybeSingle())
  if (gestoert) {
    zeigeFehler('Gerade keine Verbindung', 'Die Anzeige konnte nicht geladen werden. Lade die Seite in einem Moment neu.')
    return
  }
  if (!job) {
    zeigeFehler('Anzeige nicht gefunden', 'Diese Anzeige gibt es nicht mehr – oder sie gehört nicht zu deinem Konto.')
    return
  }

  // Firmenname: oeffentlich, sobald die Firma freigegeben ist; vorher
  // sieht nur die Firma selbst ihr Profil.
  const oeffentlich = (await supabase.from('firmen_oeffentlich').select('name').eq('id', job.firma_id).maybeSingle()).data
  const firma = oeffentlich
    || (await supabase.from('profiles').select('name').eq('id', job.firma_id).maybeSingle()).data

  const adresse = `${location.origin}/job.html?id=${encodeURIComponent(job.id)}`
  blatt.classList.remove('aushang-blatt--leer')
  blatt.innerHTML = aushangHtml(job, firma?.name, adresse)
  document.title = `Aushang: ${job.titel || 'Anzeige'} – SchülerMatch`

  // Der Code fuehrt nur dann zur Anzeige, wenn Schueler sie sehen koennen.
  const warum = !oeffentlich
    ? 'Dein Firmenkonto wird noch geprüft. Sobald es freigeschaltet ist, führt der QR-Code zu deiner Anzeige – drucken kannst du den Aushang schon jetzt.'
    : !job.aktiv
      ? 'Diese Anzeige ist gerade pausiert. Der QR-Code führt erst wieder zu ihr, wenn du sie aktivierst – drucken kannst du den Aushang schon jetzt.'
      : ''
  if (warum) {
    hinweis.hidden = false
    hinweis.textContent = warum
  }

  knopf.disabled = false
  passeAn()
}

knopf.addEventListener('click', () => window.print())
window.addEventListener('resize', passeAn)
lade()
