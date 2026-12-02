// Service Worker - SchülerMatch als App (2.12.2026)
//
// Ein kleiner Helfer, der im Hintergrund des Browsers laeuft. Er macht
// genau zwei Dinge:
//   1. Ohne Internet kommt eine freundliche Seite "Du bist offline" statt
//      der Fehlermeldung des Browsers (offline.html).
//   2. Schriften, Logo und Stylesheet liegen zusaetzlich im Speicher des
//      Geraets, damit diese Seite auch offline richtig aussieht.
//
// Was er BEWUSST NICHT tut:
//   - Er fasst keine Anfrage an fremde Server an (Supabase, Sentry). Daten
//     wie Jobs, Bewerbungen oder Profile landen nie in seinem Speicher.
//   - Er liefert keine alten Seiten aus, solange Internet da ist: Jede
//     Anfrage geht zuerst ans Netz. Sonst saehen Nutzer nach einem Update
//     die alte Fassung (genau das hatten wir am Anfang mit dem Cache).
//
// Neue Fassung: VERSION hochzaehlen. Beim naechsten Besuch wird der alte
// Speicher geloescht.
const VERSION = 'sm-2026-12-02'
const OFFLINE = '/offline.html'
const VORAB = [
  OFFLINE,
  '/css/style.css',
  '/css/fonts.css',
  '/assets/logo.png',
  '/assets/logo-light.png',
  '/assets/favicon.png',
  '/assets/icons/icon-192.png',
  '/assets/fonts/bricolage-grotesque-latin.woff2',
  '/assets/fonts/ibm-plex-sans-latin.woff2',
  '/assets/fonts/ibm-plex-mono-latin.woff2',
]

self.addEventListener('install', ereignis => {
  ereignis.waitUntil(
    caches.open(VERSION)
      .then(speicher => speicher.addAll(VORAB))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', ereignis => {
  ereignis.waitUntil(
    caches.keys()
      .then(namen => Promise.all(namen.filter(n => n !== VERSION).map(n => caches.delete(n))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', ereignis => {
  const anfrage = ereignis.request
  if (anfrage.method !== 'GET') return
  const url = new URL(anfrage.url)
  // Fremde Server (Supabase, Sentry): gar nicht anfassen.
  if (url.origin !== self.location.origin) return

  // Seiten: immer aus dem Netz. Nur wenn das scheitert, die Offline-Seite.
  if (anfrage.mode === 'navigate') {
    ereignis.respondWith(fetch(anfrage).catch(() => caches.match(OFFLINE)))
    return
  }

  // Alles andere von uns: zuerst Netz, im Notfall der Speicher.
  ereignis.respondWith(
    fetch(anfrage).catch(() => caches.match(anfrage).then(t => t || Response.error())),
  )
})
