// Arbeitszeit-Check beim Job posten (2.12.2026)
//
// Bisher ging eine Anzeige "ab 13, abends" oder "ab 14, Sa & So 10–16 Uhr"
// ohne ein Wort durch - obwohl jugendarbeitsschutz.html genau das
// ausschliesst. Jetzt warnt das Formular.
//
// Sanads Vorgabe: WARNEN, NICHT SPERREN. Veroeffentlichen bleibt moeglich
// (Ausnahmen wie Ferien oder Gastronomie ab 16 kann ein Formular nicht
// sicher erkennen). Der letzte Test haelt genau das fest.
const { test, expect, setupDashboard, defaultDb, profilZeile, FIRMA } = require('./helpers/supabase-fake')

async function modul(page, fn, arg) {
  return page.evaluate(async ({ code, arg }) => {
    const m = await import('/js/jugendschutz.js')
    return new Function('m', 'a', 'return (' + code + ')(m, a)')(m, arg)
  }, { code: fn.toString(), arg })
}

test.describe('die Regeln', () => {
  test.beforeEach(async ({ page }) => {
    await setupDashboard(page.context(), {})
    await page.goto('/index.html')
  })

  const fall = (page, job) => modul(page, (m, j) => m.arbeitszeitWarnungen(j), job)

  test('ab 18 gibt es nie eine Warnung', async ({ page }) => {
    expect(await fall(page, { mindestalter: 18, arbeitszeit: 'Abends', verfuegbarkeit: 'Sa & So 6–23 Uhr', kategorie: 'Gastronomie' })).toEqual([])
  })

  test('13-Jährige: abends, Wochenende, zu lang, falsche Tätigkeit', async ({ page }) => {
    const w = await fall(page, { mindestalter: 13, arbeitszeit: 'Abends', verfuegbarkeit: 'Sa & So, 10–16 Uhr', kategorie: 'Verkauf' })
    expect(w.join(' ')).toContain('18 Uhr')
    expect(w.join(' ')).toContain('Wochenende')
    expect(w.join(' ')).toContain('2 Stunden')
    expect(w.join(' ')).toContain('„Verkauf“')
  })

  test('14-Jährige: eine Uhrzeit nach 18 Uhr wird erkannt', async ({ page }) => {
    const w = await fall(page, { mindestalter: 14, arbeitszeit: 'Nachmittags', verfuegbarkeit: 'Mo–Fr 17:30-19:00', kategorie: 'Nachhilfe' })
    expect(w).toHaveLength(1)
    expect(w[0]).toContain('19 Uhr')
  })

  test('die Vorlagen lösen keinen Fehlalarm aus', async ({ page }) => {
    // Dieselben Werte wie JOB_VORLAGEN in js/dashboard-firma.js. "ca. 2–4 Std/Woche"
    // darf nicht als 2 bis 4 Uhr gelesen werden, "Lieferung & Kurier" (Zeitungen) ist ab 13 erlaubt.
    const vorlagen = [
      { mindestalter: 15, arbeitszeit: 'Wochenende', verfuegbarkeit: 'Sa & So, nach Absprache', kategorie: 'Verkauf' },
      { mindestalter: 14, arbeitszeit: 'Nachmittags', verfuegbarkeit: '1–2x pro Woche, nachmittags', kategorie: 'Nachhilfe' },
      { mindestalter: 15, arbeitszeit: 'Flexibel', verfuegbarkeit: 'Nach Absprache', kategorie: 'Babysitten' },
      { mindestalter: 13, arbeitszeit: 'Flexibel', verfuegbarkeit: 'Flexibel, ca. 2–4 Std/Woche', kategorie: 'Haushalt & Garten' },
      { mindestalter: 16, arbeitszeit: 'Nachmittags', verfuegbarkeit: 'Mo–Fr nachmittags, nach Stundenplan', kategorie: 'Verkauf' },
      { mindestalter: 13, arbeitszeit: 'Flexibel', verfuegbarkeit: '1x pro Woche, freie Zeiteinteilung', kategorie: 'Lieferung & Kurier' },
      { mindestalter: 14, arbeitszeit: 'Nachmittags', verfuegbarkeit: 'Mo–Fr nachmittags, ca. 45 Min', kategorie: 'Tierbetreuung' },
    ]
    for (const v of vorlagen) expect(await fall(page, v), JSON.stringify(v)).toEqual([])
  })

  test('"so" als gewöhnliches Wort ist kein Sonntag', async ({ page }) => {
    expect(await fall(page, { mindestalter: 13, arbeitszeit: 'Flexibel', verfuegbarkeit: 'so oft du willst, Mo–Fr', kategorie: 'Nachhilfe' })).toEqual([])
  })

  test('15–17: nach 20 Uhr gewarnt, Gastronomie ab 16 bis 22 Uhr nicht', async ({ page }) => {
    const spaet = await fall(page, { mindestalter: 15, arbeitszeit: 'Abends', verfuegbarkeit: '18–21 Uhr', kategorie: 'Verkauf' })
    expect(spaet.join(' ')).toContain('20 Uhr')
    expect(await fall(page, { mindestalter: 16, arbeitszeit: 'Abends', verfuegbarkeit: '18–22 Uhr', kategorie: 'Gastronomie' })).toEqual([])
    const gastro15 = await fall(page, { mindestalter: 15, arbeitszeit: 'Abends', verfuegbarkeit: '18–22 Uhr', kategorie: 'Gastronomie' })
    expect(gastro15.join(' ')).toContain('ab 16 Jahren bis 22 Uhr')
  })

  test('15–17: mehr als 8 Stunden und vor 6 Uhr', async ({ page }) => {
    const w = await fall(page, { mindestalter: 16, arbeitszeit: 'Ferienjob', verfuegbarkeit: '5–15 Uhr', kategorie: 'Sonstiges' })
    expect(w.join(' ')).toContain('6 Uhr')
    expect(w.join(' ')).toContain('8 Stunden')
  })
})

test.describe('im Formular', () => {
  async function formular(page) {
    const db = defaultDb({ profiles: [profilZeile(FIRMA)], jobs: [] })
    await setupDashboard(page.context(), { user: FIRMA, db })
    await page.goto('/dashboard-firma.html')
    await expect(page.locator('#pv-karte .job-card')).toBeVisible({ timeout: 20_000 })
    return db
  }

  test('die Warnung erscheint unter den Zeiten und verschwindet wieder', async ({ page }) => {
    await formular(page)
    await page.locator('[data-wz-schritt="4"]').click()
    const box = page.locator('#arbeitszeit-warnung')
    await expect(box).toBeHidden()
    await page.locator('#job-mindestalter').selectOption('13')
    await page.locator('#job-verfuegbarkeit').fill('Mo–Fr 17–19 Uhr')
    await expect(box).toBeVisible()
    await expect(box).toContainText('18 Uhr')
    await expect(box.locator('a[href="jugendarbeitsschutz.html"]')).toBeVisible()
    await page.locator('#job-mindestalter').selectOption('18')
    await expect(box).toBeHidden()
  })

  test('trotz Warnung lässt sich die Anzeige veröffentlichen', async ({ page }) => {
    const db = await formular(page)
    await page.locator('#job-titel').fill('Aushilfe im Hofladen')
    await page.locator('[data-wz-schritt="2"]').click()
    await page.locator('#job-arbeitszeit').selectOption('Abends')
    await page.locator('[data-wz-schritt="3"]').click()
    await page.locator('#job-ort').fill('München')
    await page.locator('[data-wz-schritt="4"]').click()
    await page.locator('#job-mindestalter').selectOption('13')
    await page.locator('[data-wz-schritt="6"]').click()
    const ende = page.locator('#arbeitszeit-warnung-ende')
    await expect(ende).toBeVisible()
    await expect(ende).toContainText('trotzdem veröffentlichen')
    await page.locator('#wizard-posten').click()
    await expect.poll(() => db.jobs.length).toBe(1)
    expect(db.jobs[0].mindestalter).toBe(13)
    expect(db.jobs[0].arbeitszeit).toBe('Abends')
  })
})
