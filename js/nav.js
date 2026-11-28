document.querySelectorAll('.nav-toggle').forEach(btn => {
  btn.addEventListener('click', () => {
    const links = btn.closest('nav').querySelector('.nav-links')
    const isOpen = links.classList.toggle('open')
    btn.classList.toggle('open', isOpen)
    btn.setAttribute('aria-expanded', isOpen)
  })
})

// Header beim Scrollen solide machen (kein Durchscheinen des Inhalts)
const nav = document.querySelector('nav')
if (nav) {
  const pruefeScroll = () => nav.classList.toggle('scrolled', window.scrollY > 8)
  pruefeScroll()
  window.addEventListener('scroll', pruefeScroll, { passive: true })
}

// Bestätigung nach dem Löschen des Kontos (27.8.).
//
// Der Schüler landet nach `konto-loeschen` hier auf der Startseite. Ohne
// ein Wort dazu wüsste er nicht, ob es geklappt hat — und würde sich
// womöglich wieder anzumelden versuchen, um nachzusehen.
//
// Bewusst nicht als Toast: Toast-Meldungen verschwinden. Diese hier soll
// stehen bleiben, bis man sie wegklickt.
;(function () {
  const params = new URLSearchParams(location.search)
  if (params.get('konto') !== 'geloescht') return

  const box = document.createElement('div')
  box.className = 'konto-weg'
  box.setAttribute('role', 'status')
  box.innerHTML = `
    <div>
      <b>Dein Konto ist gelöscht.</b>
      <p>Profil, Lebenslauf, Bewerbungen und alle Dateien sind entfernt.
         Schade, dass du gehst – du bist jederzeit willkommen zurück.</p>
    </div>
    <button type="button" class="konto-weg-zu" aria-label="Hinweis schließen">✕</button>`
  document.body.insertBefore(box, document.body.firstChild)
  box.querySelector('.konto-weg-zu').addEventListener('click', () => box.remove())

  // Den Parameter aus der Adresse nehmen, damit ein Neuladen die
  // Meldung nicht wiederholt.
  history.replaceState(null, '', location.pathname)
})()

// Angemeldet? Dann "Zum Dashboard" statt "Login" (28.11.2026).
//
// ANLASS: Sanad - wer eingeloggt auf Impressum, Ratgeber oder die
// Startseite ging, sah oben fest "Login" und keinen Weg zurueck. Das sah
// aus wie ein Rauswurf, obwohl die Anmeldung weiter bestand.
//
// Bewusst ohne Netz und ohne Supabase-Bibliothek: Diese Seiten laden sie
// nicht. Gelesen wird nur, ob im Browser eine Sitzung liegt. Ist sie
// inzwischen ungueltig, schickt das Dashboard ohnehin zum Login.
;(function () {
  let sitzung = null
  try {
    // Genau der Eintrag, den supabase-js fuer dieses Projekt anlegt
    // (Datenschutzerklaerung Abschnitt 7: "Session-Token").
    sitzung = JSON.parse(localStorage.getItem('sb-blufrvuskqiloslyxjkx-auth-token'))
  } catch { return }
  if (!sitzung?.user || !sitzung.refresh_token) return
  const ziel = sitzung.user.user_metadata?.role === 'firma' ? 'dashboard-firma.html' : 'dashboard-schueler.html'
  document.querySelectorAll('nav a.btn[href="login.html"]').forEach(a => {
    a.href = ziel
    a.textContent = 'Zum Dashboard'
    a.classList.add('nav-zum-dashboard')
  })
})()
