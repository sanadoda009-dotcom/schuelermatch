// app.html - "SchülerMatch als App" (2.12.2026)
//
// Zeigt je nach Geraet das Passende:
//   - schon installiert       -> "Du nutzt SchülerMatch schon als App"
//   - Android/Chrome bietet es an -> eigener Knopf "App installieren"
//   - iPhone                  -> die iPhone-Anleitung zuerst
// Die Faehigkeiten kommen aus js/pwa.js (window.SchuelerMatchApp).
const app = window.SchuelerMatchApp
const knopf = document.getElementById('app-installieren')
const titel = document.getElementById('app-titel')
const text = document.getElementById('app-text')

function installiert() {
  titel.textContent = 'Du nutzt SchülerMatch schon als App'
  text.textContent = 'Alles erledigt. Neue Funktionen kommen von selbst dazu – du musst nichts aktualisieren.'
  knopf.hidden = true
}

function zeigeKnopf() {
  if (app?.kannInstallieren()) knopf.hidden = false
}

if (app?.istInstalliert()) {
  installiert()
} else {
  zeigeKnopf()
  document.addEventListener('sm-app-installierbar', zeigeKnopf)
  document.addEventListener('sm-app-installiert', installiert)
  // Auf dem iPhone gibt es keinen Knopf - dort steht die Anleitung zuerst.
  if (app?.istApple()) {
    const iphone = document.getElementById('anleitung-iphone')
    const android = document.getElementById('anleitung-android')
    android.parentNode.insertBefore(iphone, android)
  } else {
    const iphone = document.getElementById('anleitung-iphone')
    const android = document.getElementById('anleitung-android')
    iphone.parentNode.insertBefore(android, iphone)
  }
}

knopf.addEventListener('click', async () => {
  knopf.disabled = true
  const ja = await app.installieren()
  knopf.disabled = false
  if (ja) installiert()
  else knopf.hidden = !app.kannInstallieren()
})
