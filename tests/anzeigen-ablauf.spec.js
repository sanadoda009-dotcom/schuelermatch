// Anzeigen laufen nach 60 Tagen ab (2.12.2026)
// js/job-ablauf.js, supabase/anzeigen-ablauf.sql, js/dashboard-firma.js
const fs = require('fs')
const path = require('path')
const { test, expect, setupDashboard, defaultDb, profilZeile, FIRMA, warteAufDashboard } = require('./helpers/supabase-fake')

const TAG = 24 * 3600 * 1000
const vor = tage => new Date(Date.now() - tage * TAG).toISOString()
const lies = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')

const JOB = {
  id: '9a1b2c3d-4e5f-4a6b-8c7d-6e5f4a3b2c1d', firma_id: FIRMA.id, titel: 'Regale einräumen', ort: 'Köln',
  stundenlohn: 13, mindestalter: 15, aktiv: true, lat: 50.9, lon: 6.9, aufrufe: 12, erstellt_am: vor(90),
}

async function meineAnzeigen(page, jobs) {
  const db = defaultDb({ profiles: [profilZeile(FIRMA, { firma_status: 'freigegeben' })] })
  db.jobs = jobs
  await setupDashboard(page.context(), { db, user: FIRMA })
  await page.goto('/dashboard-firma.html?ansicht=jobs')
  await warteAufDashboard(page)
  await expect(page.locator('#meine-jobs .anz-karte').first()).toBeVisible()
  return db
}

test.describe('die Rechnung', () => {
  test.beforeEach(async ({ page }) => { await page.goto('/impressum.html') })
  const rechne = (page, job, jetzt) => page.evaluate(async ([j, t]) => {
    const m = await import('/js/job-ablauf.js')
    const a = m.ablauf(j, t)
    return { ...a, endet: a.endet && a.endet.toISOString() }
  }, [job, jetzt])

  test('60 Tage nach der letzten Bestätigung ist Schluss', async ({ page }) => {
    const basis = Date.parse('2026-10-01T12:00:00Z')
    const j = { bestaetigt_am: '2026-10-01T12:00:00Z' }
    expect((await rechne(page, j, basis + 30 * TAG)).abgelaufen).toBe(false)
    expect((await rechne(page, j, basis + 59.9 * TAG)).abgelaufen).toBe(false)
    expect((await rechne(page, j, basis + 60 * TAG)).abgelaufen).toBe(true)
    expect((await rechne(page, j, basis)).endet).toBe('2026-11-30T12:00:00.000Z')
  })

  test('sieben Tage vorher wird gewarnt', async ({ page }) => {
    const basis = Date.parse('2026-10-01T12:00:00Z')
    const j = { bestaetigt_am: '2026-10-01T12:00:00Z' }
    expect((await rechne(page, j, basis + 52 * TAG)).bald).toBe(false)
    const r = await rechne(page, j, basis + 54 * TAG)
    expect(r.bald).toBe(true)
    expect(r.restTage).toBe(6)
  })

  test('ohne Datum wird nichts behauptet', async ({ page }) => {
    const r = await rechne(page, { erstellt_am: '2020-01-01T00:00:00Z' }, Date.now())
    expect(r).toMatchObject({ bekannt: false, abgelaufen: false, bald: false })
  })
})

test('Datenbank und Seite rechnen mit denselben 60 Tagen', () => {
  const js = lies('js/job-ablauf.js')
  const sql = lies('supabase/anzeigen-ablauf.sql')
  const tage = Number(js.match(/LAUFZEIT_TAGE = (\d+)/)[1])
  expect(sql).toContain(`bestaetigt_am > now() - interval '${tage} days'`)
  // Die Firma kann sich kein Datum in der Zukunft setzen.
  expect(sql).toMatch(/new\.bestaetigt_am := now\(\)/)
})

test.describe('in „Meine Anzeigen“', () => {
  test('eine abgelaufene Anzeige sagt es deutlich und bietet das Verlängern an', async ({ page }) => {
    const db = await meineAnzeigen(page, [{ ...JOB, bestaetigt_am: vor(61) }])
    const karte = page.locator('#meine-jobs .anz-karte').first()
    await expect(karte.locator('.anz-status')).toHaveText('Abgelaufen')
    await expect(karte.locator('.anz-ablauf')).toContainText('nicht mehr sichtbar')
    // Kein Link auf die oeffentliche Seite - die zeigt sie ja nicht mehr.
    await expect(karte.locator('.anz-titel a')).toHaveCount(0)
    await expect(page.locator('#stats-row .anz-stat--online .anz-stat-zahl')).toHaveText('0')

    const gesendet = []
    page.on('request', r => { if (r.method() === 'PATCH' && r.url().includes('/rest/v1/jobs')) gesendet.push(r.postDataJSON()) })
    await karte.locator('[data-verlaengern]').click()
    await expect(page.locator('.toast')).toContainText('wieder 60 Tage online')
    await expect(page.locator('#meine-jobs .anz-karte .anz-status').first()).toHaveText('Online')
    expect(Object.keys(gesendet[0])).toEqual(['bestaetigt_am'])
    expect(Date.now() - Date.parse(db.jobs[0].bestaetigt_am)).toBeLessThan(60_000)
  })

  test('kurz vor dem Ablauf kommt eine Warnung', async ({ page }) => {
    await meineAnzeigen(page, [{ ...JOB, bestaetigt_am: vor(55) }])
    const karte = page.locator('#meine-jobs .anz-karte').first()
    await expect(karte.locator('.anz-status')).toHaveText('Online')
    await expect(karte.locator('.anz-ablauf--bald')).toContainText('Läuft in 5 Tagen ab')
    await expect(karte.locator('[data-verlaengern]')).toBeVisible()
  })

  test('frische, pausierte und alte Anzeigen ohne Datum bleiben ruhig', async ({ page }) => {
    await meineAnzeigen(page, [
      { ...JOB, bestaetigt_am: vor(3) },
      { ...JOB, id: '9a1b2c3d-4e5f-4a6b-8c7d-6e5f4a3b2c1e', aktiv: false, bestaetigt_am: vor(80) },
      { ...JOB, id: '9a1b2c3d-4e5f-4a6b-8c7d-6e5f4a3b2c1f' },
    ])
    await expect(page.locator('#meine-jobs .anz-ablauf')).toHaveCount(0)
    await expect(page.locator('#meine-jobs .anz-status--abgelaufen')).toHaveCount(0)
  })

  test('Bearbeiten zählt als „noch aktuell“', () => {
    expect(lies('js/dashboard-firma.js'))
      .toContain("update({ ...daten, bestaetigt_am: new Date().toISOString() }).eq('id', editingJobId)")
  })
})

test('Google erfährt das echte Ablaufdatum', async ({ page }) => {
  const bestaetigt = vor(10)
  const job = { ...JOB, firma_name: 'Markt', beschreibung: 'Regale einräumen', bestaetigt_am: bestaetigt }
  await page.route('**/rest/v1/jobs*', async route => {
    if (route.request().url().includes(job.id)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(job) })
    await route.fallback()
  })
  await setupDashboard(page.context(), {})
  await page.goto('/job.html?id=' + job.id)
  await page.waitForFunction(() => !!document.querySelector('script[type="application/ld+json"]'))
  const ld = await page.evaluate(() => JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent))
  expect(ld.validThrough).toBe(new Date(Date.parse(bestaetigt) + 60 * TAG).toISOString().slice(0, 10))
})
