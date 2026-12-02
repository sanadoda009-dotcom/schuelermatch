// Minijob-Rechner (2.12.2026) - minijob-rechner.html
//
// "Wie viel darf ich noch verdienen?" Stundenlohn und Stunden rein,
// dazu Weihnachts- oder Urlaubsgeld - und man sieht sofort, ob es ein
// Minijob bleibt.
//
// DIE REGEL (Minijob-Zentrale): Gerechnet wird aufs Jahr. Der Verdienst
// der Monate, in denen man dort arbeitet, plus feste Einmalzahlungen wie
// Weihnachtsgeld darf hoechstens Monate x Monatsgrenze betragen. Ein
// einzelner Monat darf also auch mal drueber liegen, solange der
// Durchschnitt passt.
//
// Die Betraege stehen hier an EINER Stelle. Wenn sie sich zum 1. Januar
// aendern, nur hier nachtragen (und auf den Ratgeberseiten).

export const JAHRE = {
  2026: { grenze: 603, mindestlohn: 13.90 },
  2027: { grenze: 633, mindestlohn: 14.60 },
}
export const STAND = 'Dezember 2026'
export const QUELLE = 'https://www.minijob-zentrale.de'
export const RV_ANTEIL = 0.036          // eigener Rentenbeitrag im Minijob, wenn man sich nicht befreien laesst
export const WOCHEN_PRO_MONAT = 13 / 3  // 4,33 - so rechnet auch die Minijob-Zentrale

const rund = n => Math.round(n * 100) / 100

// "13,50" und "13.50" verstehen. Leer oder unsinnig -> null.
export function zahl(wert) {
  if (typeof wert === 'number') return Number.isFinite(wert) ? wert : null
  const t = String(wert ?? '').trim().replace(/\s|€/g, '')
  if (!t) return null
  // "1.234,56" -> 1234.56; "13,5" -> 13.5; "13.5" -> 13.5
  const normal = /,/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t
  const n = Number(normal)
  return Number.isFinite(n) ? n : null
}

export function standardJahr(heute = new Date()) {
  const j = heute.getFullYear()
  return JAHRE[j] ? j : (j > 2027 ? 2027 : 2026)
}

export function berechne({ lohn, stunden, einheit = 'monat', einmal = 0, monate = 12, jahr = 2026, volljaehrig = false } = {}) {
  const regel = JAHRE[jahr] || JAHRE[2026]
  lohn = zahl(lohn); stunden = zahl(stunden)
  einmal = Math.max(0, zahl(einmal) ?? 0)
  monate = Math.min(12, Math.max(1, Math.round(zahl(monate) ?? 12)))
  if (!lohn || lohn <= 0 || !stunden || stunden <= 0) return { gueltig: false }

  const stundenMonat = einheit === 'woche' ? stunden * WOCHEN_PRO_MONAT : stunden
  const monat = rund(lohn * stundenMonat)
  const jahrSumme = rund(monat * monate + einmal)
  const grenzeJahr = regel.grenze * monate
  const spielraum = rund(grenzeJahr - jahrSumme)
  const maxStunden = Math.max(0, Math.floor(((grenzeJahr - einmal) / monate / lohn) * 10) / 10)

  return {
    gueltig: true,
    jahr, monate, einmal,
    grenze: regel.grenze,
    mindestlohn: regel.mindestlohn,
    stundenMonat: rund(stundenMonat),
    monat,
    jahrSumme,
    grenzeJahr,
    minijob: jahrSumme <= grenzeJahr,
    spielraum,                                    // negativ = so viel zu viel
    maxStunden,                                   // pro Monat, damit es passt
    unterMindestlohn: Boolean(volljaehrig) && lohn < regel.mindestlohn,
    netto: rund(monat * (1 - RV_ANTEIL)),
  }
}

export const euro = n => Number(n).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'
const stundenText = n => Number(n).toLocaleString('de-DE', { maximumFractionDigits: 1 })

// ---------------------------------------------------------------------
// Die Seite
// ---------------------------------------------------------------------
function init() {
  const form = document.getElementById('rechner')
  if (!form) return
  const aus = document.getElementById('rechner-ergebnis')
  const jahrFeld = form.querySelector(`input[name="jahr"][value="${standardJahr()}"]`)
  if (jahrFeld) jahrFeld.checked = true

  const werte = () => ({
    lohn: form.lohn.value,
    stunden: form.stunden.value,
    einheit: form.einheit.value,
    einmal: form.einmal.value,
    monate: form.monate.value,
    jahr: Number(form.querySelector('input[name="jahr"]:checked')?.value || standardJahr()),
    volljaehrig: form.querySelector('input[name="alter"]:checked')?.value === '18',
  })

  const zeige = () => {
    const r = berechne(werte())
    if (!r.gueltig) {
      aus.className = 'rechner-ergebnis rechner-ergebnis--leer'
      aus.innerHTML = '<p class="rechner-status">Gib deinen Stundenlohn und deine Stunden ein – das Ergebnis erscheint sofort hier.</p>'
      return
    }
    const zeitraum = r.monate === 12 ? 'im Jahr' : `in ${r.monate} Monat${r.monate === 1 ? '' : 'en'}`
    aus.className = `rechner-ergebnis rechner-ergebnis--${r.minijob ? 'ok' : 'drueber'}`
    aus.innerHTML = `
      <p class="rechner-status">${r.minijob ? 'Das bleibt ein Minijob.' : 'Das ist kein Minijob mehr.'}</p>
      <p class="rechner-satz">${r.minijob
        ? `Du hast noch <b>${euro(r.spielraum)}</b> Luft ${zeitraum}.`
        : `Du liegst <b>${euro(-r.spielraum)}</b> über der Grenze. Dann fallen Sozialabgaben an – sprich vorher mit deinem Arbeitgeber.`}</p>
      <dl class="rechner-zahlen">
        <div><dt>Verdienst im Monat</dt><dd>${euro(r.monat)}</dd></div>
        <div><dt>Verdienst ${zeitraum}${r.einmal ? ' mit Einmalzahlungen' : ''}</dt><dd>${euro(r.jahrSumme)}</dd></div>
        <div><dt>Grenze ${zeitraum}</dt><dd>${euro(r.grenzeJahr)}</dd></div>
        <div><dt>Höchstens pro Monat bei diesem Lohn</dt><dd>${stundenText(r.maxStunden)} Stunden</dd></div>
      </dl>
      <p class="rechner-netto">Auf dein Konto kommen im Monat etwa <b>${euro(r.netto)}</b> – das ist nach dem Rentenbeitrag von 3,6 %. Lässt du dich davon befreien, sind es die vollen ${euro(r.monat)}.</p>
      ${r.unterMindestlohn ? `<p class="rechner-warnung">Ab 18 steht dir mindestens der gesetzliche Mindestlohn zu: ${euro(r.mindestlohn)} pro Stunde ${r.jahr === 2027 ? 'ab Januar 2027' : 'in 2026'}. Dein Lohn liegt darunter.</p>` : ''}`
  }

  form.addEventListener('input', zeige)
  form.addEventListener('change', zeige)
  form.addEventListener('submit', e => { e.preventDefault(); zeige() })
  zeige()
}

if (typeof document !== 'undefined') init()
