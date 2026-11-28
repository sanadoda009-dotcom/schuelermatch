// „Konto löschen" auch für Firmen (28.11.2026)
//
// ANLASS: Sanads Prüfliste - "Nutzer können ihr Konto löschen". Schüler
// konnten das seit dem 27.8., Firmen nicht: Es gab den Knopf nur im
// Schüler-Dashboard. Die Edge Function `konto-loeschen` kann beides längst
// (sie räumt avatars/ und verifizierung/ mit ab, `jobs` hängen per
// ON DELETE CASCADE am Profil). Bewerbungen der Schüler bleiben stehen:
// `bewerbungen.job_id` steht auf SET NULL (supabase/bewerbung-bleibt.sql),
// der Schüler sieht dann "Anzeige gelöscht".
const { test, expect, setupDashboard, defaultDb, profilZeile, FIRMA, warteAufDashboard } = require('./helpers/supabase-fake')

const FUNKTION = '**/functions/v1/konto-loeschen'

async function zumProfil(page) {
  await setupDashboard(page.context(), { user: FIRMA, db: defaultDb({ profiles: [profilZeile(FIRMA)] }) })
  await page.goto('/dashboard-firma.html?ansicht=profil')
  await warteAufDashboard(page)
  await expect(page.locator('#view-profil')).toBeVisible()
}

async function funktionMocken(page) {
  const rufe = []
  await page.route(FUNKTION, route => {
    rufe.push(route.request().postData())
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, dateien: 0 }) })
  })
  return rufe
}

test.describe('Konto löschen (Firma)', () => {
  test('der Bereich steht im Firmenprofil und sagt, was verschwindet', async ({ page }) => {
    await zumProfil(page)
    const box = page.locator('#view-profil .gefahr-box')
    await box.scrollIntoViewIfNeeded()
    await expect(page.locator('#konto-loeschen-start')).toBeVisible()
    const text = await box.innerText()
    expect(text).toMatch(/Anzeigen/)
    expect(text).toMatch(/nicht rückgängig/i)
  })

  test('er bietet den sanfteren Weg an', async ({ page }) => {
    await zumProfil(page)
    expect(await page.locator('#view-profil .gefahr-box').innerText()).toMatch(/Keine E-Mails/)
  })

  test('ohne das getippte Wort passiert nichts', async ({ page }) => {
    await zumProfil(page)
    const rufe = await funktionMocken(page)
    await page.locator('#konto-loeschen-start').click()
    await page.locator('#konto-loeschen-jetzt').click()
    await expect(page.locator('.toast')).toContainText(/LÖSCHEN/)
    expect(rufe).toEqual([])
  })

  test('mit dem Wort wird gelöscht, ohne Firmen-Id im Aufruf, und weitergeleitet', async ({ page }) => {
    await zumProfil(page)
    const rufe = await funktionMocken(page)
    await page.locator('#konto-loeschen-start').click()
    await page.locator('#konto-loeschen-wort').fill('LÖSCHEN')
    await page.locator('#konto-loeschen-jetzt').click()
    await expect.poll(() => rufe.length).toBe(1)
    expect(rufe[0] ?? '').not.toContain(FIRMA.id)
    await page.waitForURL(/index\.html\?konto=geloescht/, { timeout: 15_000 })
  })
})
