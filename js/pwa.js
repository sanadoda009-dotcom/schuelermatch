// SchülerMatch als App - auf jeder Seite (2.12.2026)
//
// 1. Meldet den Service Worker an (sw.js), damit die Seite installierbar
//    ist und ohne Internet eine Offline-Seite zeigt.
// 2. Faengt auf Android das Angebot "App installieren" ab, damit app.html
//    dafuer einen eigenen Knopf zeigen kann.
//
// Klassisches Skript (kein Modul) und `defer`: Es muss auf JEDER Seite
// frueh da sein, weil der Browser das Installations-Angebot nur einmal
// pro Seitenaufruf meldet.
(function () {
  var angebot = null

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js').catch(function () { /* ohne geht die Seite genauso */ })
    })
  }

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault()
    angebot = e
    document.dispatchEvent(new CustomEvent('sm-app-installierbar'))
  })

  window.addEventListener('appinstalled', function () {
    angebot = null
    document.dispatchEvent(new CustomEvent('sm-app-installiert'))
  })

  window.SchuelerMatchApp = {
    kannInstallieren: function () { return angebot != null },
    installieren: function () {
      if (!angebot) return Promise.resolve(false)
      var a = angebot
      angebot = null
      a.prompt()
      return a.userChoice.then(function (r) { return r && r.outcome === 'accepted' })
    },
    istInstalliert: function () {
      return (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true
    },
    istApple: function () {
      return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    },
  }
})()
