// Geburtsdatum statt Alter (2.12.2026, supabase/geburtsdatum.sql)
//
// Vorher blieb das Alter nach der Verifizierung fuer immer gleich - nach
// jedem Geburtstag haette der Betreiber es von Hand aendern muessen. Jetzt
// geben Schueler ihr Geburtsdatum an, und die Datenbank zaehlt das Alter
// am Geburtstag selbst hoch. Firmen sehen weiterhin nur das Alter.
// Das Profil im Dashboard: tests/alter-fest.spec.js.
const basis = require('./helpers/basis')
const { test: dashTest, expect, setupDashboard, defaultDb, profilZeile, SCHUELER, FIRMA, ADMIN, warteAufAdmin } = require('./helpers/supabase-fake')
const test = basis.test

async function modul(page, fn, arg) {
  return page.evaluate(async ({ code, arg }) => {
    const m = await import('/js/jugendschutz.js')
    return new Function('m', 'a', 'return (' + code + ')(m, a)')(m, arg)
  }, { code: fn.toString(), arg })
}

function vorJahren(jahre) {
  const d = new Date()
  d.setDate(d.getDate() - 40)
  d.setFullYear(d.getFullYear() - jahre)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

test.describe('die Rechnung', () => {
  test.beforeEach(async ({ page }) => { await page.goto('/index.html') })

  test('am Tag vor dem Geburtstag noch jünger, am Geburtstag älter', async ({ page }) => {
    const r = await modul(page, m => [
      m.alterAusGeburtsdatum('2010-03-12', new Date(2026, 2, 11)),
      m.alterAusGeburtsdatum('2010-03-12', new Date(2026, 2, 12)),
      m.alterAusGeburtsdatum('2010-12-31', new Date(2026, 11, 2)),
    ])
    expect(r).toEqual([15, 16, 15])
  })

  test('Unfug wird abgelehnt: kein Datum, 31. Februar, Zukunft', async ({ page }) => {
    const r = await modul(page, m => ['', '2010-02-31', '2099-01-01', 'gestern'].map(d => m.pruefeGeburtsdatum(d)))
    expect(r.map(x => x.ok)).toEqual([false, false, false, false])
    expect(r[0].fehler).toBe('Bitte gib dein Geburtsdatum an.')
    expect(r[1].fehler).toBe('Bitte gib ein gültiges Datum an.')
  })

  test('unter 13 und über 20 nicht, dazwischen ja', async ({ page }) => {
    const heute = [2026, 11, 2]
    const r = await modul(page, (m, h) => ['2013-12-03', '2013-12-02', '2005-12-02', '2005-12-03']
      .map(d => m.pruefeGeburtsdatum(d, new Date(...h))), heute)
    expect(r[0].ok).toBe(false)                    // morgen 13
    expect(r[0].fehler).toContain('ab 13 Jahren')
    expect(r[1]).toEqual({ ok: true, alter: 13 })  // heute 13
    expect(r[2].ok).toBe(false)                    // heute 21
    expect(r[2].fehler).toContain('bis 20')
    expect(r[3]).toEqual({ ok: true, alter: 20 })  // morgen 21
  })

  test('der Kalender bietet genau 13 bis 20 Jahre an', async ({ page }) => {
    const g = await modul(page, m => m.geburtsdatumGrenzen(new Date(2026, 11, 2)))
    expect(g).toEqual({ min: '2005-12-03', max: '2013-12-02' })
  })
})

test.describe('Registrierung', () => {
  test('schickt das Datum mit – und das daraus berechnete Alter', async ({ page }) => {
    let rumpf = null
    page.on('request', r => { if (r.url().includes('/auth/v1/signup')) rumpf = r.postDataJSON() })
    await page.goto('/register.html')
    await page.locator('#name').fill('Jonas')
    await page.locator('#geburtsdatum').fill(vorJahren(16))
    await page.locator('#ort').fill('München')
    await page.locator('#reg-email').fill('jonas@example.com')
    await page.locator('#reg-password').fill('sicheres-passwort-1')
    await page.getByRole('button', { name: 'Account erstellen' }).click()
    await expect.poll(() => rumpf).not.toBeNull()
    expect(rumpf.data.geburtsdatum).toBe(vorJahren(16))
    expect(rumpf.data.alter_jahre).toBe(16)
    expect(rumpf.data.eltern_einwilligung).toBeNull()
  })

  test('die Eltern-Einwilligung folgt dem Datum', async ({ page }) => {
    await page.goto('/register.html')
    await expect(page.locator('#consent-group')).toBeVisible()
    await page.locator('#geburtsdatum').fill(vorJahren(17))
    await expect(page.locator('#consent-group')).toBeHidden()
    await page.locator('#geburtsdatum').fill(vorJahren(14))
    await expect(page.locator('#consent-group')).toBeVisible()
  })

  test('ein Datum unter 13 steht als Fehler am Feld', async ({ page }) => {
    await page.goto('/register.html')
    await page.locator('#geburtsdatum').fill(vorJahren(11))
    await page.getByRole('button', { name: 'Account erstellen' }).click()
    const amFeld = page.locator('#geburtsdatum').locator('xpath=ancestor::div[contains(@class,"form-group")]').locator('.field-error')
    await expect(amFeld).toContainText('ab 13 Jahren')
  })

  test('sagt, dass Firmen das Datum nicht sehen', async ({ page }) => {
    await page.goto('/register.html')
    await expect(page.locator('#geburtsdatum-hilfe')).toContainText('nie das Datum')
  })
})

dashTest('der Betreiber sieht das Datum zum Vergleich mit dem Ausweis', async ({ page }) => {
  const db = defaultDb({
    profiles: [
      profilZeile(ADMIN, { ist_admin: true }),
      profilZeile(SCHUELER, { alter_jahre: 16, schuelerausweis_url: `${SCHUELER.id}/ausweis.jpg` }),
      profilZeile(FIRMA),
    ],
  })
  db.geburtsdaten = [{ profil_id: SCHUELER.id, geburtsdatum: '2010-03-12' }]
  await setupDashboard(page.context(), { user: ADMIN, db })
  await page.goto('/admin.html')
  await warteAufAdmin(page)
  const karte = page.locator('.admin-karte', { hasText: SCHUELER.name })
  await expect(karte).toContainText('12.03.2010')
})
