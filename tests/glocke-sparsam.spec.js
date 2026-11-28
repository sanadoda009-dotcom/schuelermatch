// Die Glocke fragt sparsam nach (28.11.2026)
//
// Vorher: alle 20 Sekunden eine Anfrage an Supabase, auch aus Tabs, die
// seit Stunden im Hintergrund lagen. Bei ein paar hundert Nutzern war das
// der groesste Posten im Datenverkehr - und der Freitarif hat 5 GB im
// Monat. Jetzt: alle 60 Sekunden, nur bei sichtbarem Tab, und sofort beim
// Zurueckkehren.
const { test, expect, setupDashboard, defaultDb, profilZeile, SCHUELER, warteAufDashboard } = require('./helpers/supabase-fake')

async function vorbereiten(page) {
  await page.addInitScript(() => {
    window.__versteckt = false
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__versteckt })
  })
  await page.clock.install()
  await setupDashboard(page.context(), { user: SCHUELER, db: defaultDb({ profiles: [profilZeile(SCHUELER)] }) })
  const glocke = []
  page.on('request', r => {
    const u = r.url()
    if (/\/rest\/v1\/bewerbungen/.test(u) && /status=in/.test(decodeURIComponent(u))) glocke.push(u)
  })
  await page.goto('/dashboard-schueler.html')
  await warteAufDashboard(page)
  await expect.poll(() => glocke.length).toBeGreaterThan(0)
  return glocke
}

test('im sichtbaren Tab: einmal pro Minute, nicht dreimal', async ({ page }) => {
  const glocke = await vorbereiten(page)
  const vorher = glocke.length
  await page.clock.runFor(59_000)
  expect(glocke.length, 'nach 59 Sekunden noch keine zweite Anfrage').toBe(vorher)
  await page.clock.runFor(2_000)
  await expect.poll(() => glocke.length).toBe(vorher + 1)
})

test('im Hintergrund fragt sie gar nicht - und beim Zurueckkehren sofort', async ({ page }) => {
  const glocke = await vorbereiten(page)
  await page.evaluate(() => { window.__versteckt = true; document.dispatchEvent(new Event('visibilitychange')) })
  const vorher = glocke.length
  await page.clock.runFor(10 * 60_000)
  expect(glocke.length, 'zehn Minuten im Hintergrund').toBe(vorher)

  await page.evaluate(() => { window.__versteckt = false; document.dispatchEvent(new Event('visibilitychange')) })
  await expect.poll(() => glocke.length).toBe(vorher + 1)
})
