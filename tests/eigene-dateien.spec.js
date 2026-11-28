// Schriften und Bibliotheken kommen vom eigenen Server (28.11.2026)
//
// ANLASS: Sanads Pruefliste ("20 Dinge, damit deine App nicht verklagt
// wird"). Bis heute luden alle Seiten
//   * die Schriften von fonts.googleapis.com / fonts.gstatic.com,
//   * supabase-js von cdn.jsdelivr.net - und zwar als "@2", also jede
//     neue Version ungeprueft,
//   * jsPDF und pdf.js von cdnjs.cloudflare.com.
// Jeder dieser Abrufe schickt die IP-Adresse des Besuchers an Dritte. Bei
// Google Fonts hat genau das in Deutschland schon Abmahnungen ausgeloest.
// Jetzt liegt alles unter assets/fonts/ und js/vendor/.
const fs = require('fs')
const path = require('path')
const { test, expect, setupDashboard } = require('./helpers/supabase-fake')

const WURZEL = path.join(__dirname, '..')
const lies = rel => fs.readFileSync(path.join(WURZEL, rel), 'utf8')
const FREMD = /https?:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|unpkg\.com|esm\.sh)/

function quelldateien() {
  return [
    ...fs.readdirSync(WURZEL).filter(f => f.endsWith('.html')),
    ...fs.readdirSync(path.join(WURZEL, 'js')).filter(f => f.endsWith('.js')).map(f => 'js/' + f),
    ...fs.readdirSync(path.join(WURZEL, 'css')).filter(f => f.endsWith('.css')).map(f => 'css/' + f),
  ]
}

test('keine Seite laedt Schriften oder Code von Google, cdnjs oder jsDelivr', () => {
  const treffer = quelldateien().filter(f => FREMD.test(lies(f)))
  expect(treffer).toEqual([])
})

test('die Sicherheitsregeln (CSP) erlauben diese Server auch nicht mehr', () => {
  const csp = JSON.parse(lies('vercel.json')).headers
    .flatMap(h => h.headers).find(h => h.key === 'Content-Security-Policy').value
  expect(csp).not.toMatch(FREMD)
  expect(csp).toMatch(/font-src 'self';/)
})

test('jede eingebundene eigene Datei gibt es wirklich', () => {
  const verweise = new Set()
  for (const f of quelldateien()) {
    for (const m of lies(f).matchAll(/(?:assets\/fonts|js\/vendor|\.\/vendor)\/[\w.-]+\.(?:woff2|js)/g)) {
      verweise.add(m[0].replace(/^\.\/vendor/, 'js/vendor'))
    }
  }
  expect(verweise.size).toBeGreaterThanOrEqual(12)
  const fehlend = [...verweise].filter(v => !fs.existsSync(path.join(WURZEL, v)))
  expect(fehlend).toEqual([])
})

test('supabase-js hat eine feste Version', () => {
  const s = lies('js/supabase.js')
  const m = s.match(/from '\.\/vendor\/supabase-js-(\d+\.\d+\.\d+)\.js'/)
  expect(m, 'Import mit Versionsnummer im Dateinamen').not.toBeNull()
  expect(lies(`js/vendor/supabase-js-${m[1]}.js`)).toContain(`supabase-js ${m[1]}`)
})

test('im Browser: Seiten fragen keinen Fremdserver, und die Schrift ist da', async ({ page }) => {
  await setupDashboard(page.context(), {})
  // Fuer diesen Test die echten Schriftdateien zulassen.
  await page.context().route(/\/assets\/fonts\//, r => r.continue())
  const fremd = []
  page.on('request', r => {
    const host = new URL(r.url()).hostname
    if (!/^(localhost|127\.0\.0\.1)$/.test(host) && !host.endsWith('.supabase.co') && host !== 'geocoding-api.open-meteo.com') fremd.push(host)
  })
  for (const seite of ['/index.html', '/jobs.html', '/impressum.html']) {
    await page.goto(seite)
    await page.evaluate(() => document.fonts.ready)
    const geladen = await page.evaluate(() => [...document.fonts]
      .filter(f => f.status === 'loaded').map(f => f.family.replace(/["']/g, '')))
    expect(geladen, seite).toContain('IBM Plex Sans')
    expect(geladen, seite).toContain('Bricolage Grotesque')
  }
  expect(fremd).toEqual([])
})
