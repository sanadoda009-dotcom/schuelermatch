// Minijob-Rechner und Ratgeber Weihnachtsgeld (2.12.2026)
//
// Anlass: Sanads eigene Frage - "Wie viel Weihnachtsgeld bekommt man als
// Minijobber bei 14,02 € und 39 Stunden?" Genau dieses Beispiel ist hier
// der erste Test.
const { test, expect } = require('./helpers/basis')

async function rechne(page, eingabe) {
  return page.evaluate(async e => {
    const m = await import('/js/minijob-rechner.js')
    return m.berechne(e)
  }, eingabe)
}

test.describe('die Rechnung', () => {
  test.beforeEach(async ({ page }) => { await page.goto('/minijob-rechner.html') })

  test('Sanads Beispiel: 14,02 € und 39 Stunden im Monat', async ({ page }) => {
    const r = await rechne(page, { lohn: '14,02', stunden: '39', einheit: 'monat', jahr: 2026 })
    expect(r.monat).toBe(546.78)
    expect(r.jahrSumme).toBe(6561.36)
    expect(r.grenzeJahr).toBe(7236)
    expect(r.minijob).toBe(true)
    expect(r.spielraum).toBe(674.64)
  })

  test('ein volles Monatsgehalt als Weihnachtsgeld passt noch, 1.000 € nicht mehr', async ({ page }) => {
    const passt = await rechne(page, { lohn: '14,02', stunden: '39', einmal: '546,78', jahr: 2026 })
    expect(passt.minijob).toBe(true)
    const zuviel = await rechne(page, { lohn: '14,02', stunden: '39', einmal: '1000', jahr: 2026 })
    expect(zuviel.minijob).toBe(false)
    expect(zuviel.spielraum).toBeCloseTo(-325.36, 2)
  })

  test('Stunden pro Woche werden mit 4,33 Wochen pro Monat gerechnet', async ({ page }) => {
    const r = await rechne(page, { lohn: 12, stunden: 9, einheit: 'woche' })
    expect(r.stundenMonat).toBe(39)
    expect(r.monat).toBe(468)
  })

  test('wer nur einen Teil des Jahres arbeitet, hat eine kleinere Grenze', async ({ page }) => {
    const r = await rechne(page, { lohn: 13, stunden: 40, monate: 4 })
    expect(r.grenzeJahr).toBe(603 * 4)
  })

  test('ab 2027 gilt 633 €', async ({ page }) => {
    const r = await rechne(page, { lohn: 14, stunden: 44, jahr: 2027 })
    expect(r.grenze).toBe(633)
    expect(r.grenzeJahr).toBe(7596)
    expect(r.minijob).toBe(true)          // 616 € im Monat
    const r26 = await rechne(page, { lohn: 14, stunden: 44, jahr: 2026 })
    expect(r26.minijob).toBe(false)       // 616 € > 603 €
  })

  test('so viele Stunden gehen höchstens', async ({ page }) => {
    const r = await rechne(page, { lohn: 13.5, stunden: 10 })
    expect(r.maxStunden).toBe(44.6)       // 603 / 13,50 = 44,67 -> abgerundet
    const mitGeld = await rechne(page, { lohn: 13.5, stunden: 10, einmal: 600 })
    expect(mitGeld.maxStunden).toBe(40.9) // (7236 - 600) / 12 / 13,50 = 40,96
  })

  test('Mindestlohn-Warnung nur ab 18', async ({ page }) => {
    expect((await rechne(page, { lohn: 12, stunden: 20, volljaehrig: true })).unterMindestlohn).toBe(true)
    expect((await rechne(page, { lohn: 12, stunden: 20, volljaehrig: false })).unterMindestlohn).toBe(false)
    expect((await rechne(page, { lohn: 13.9, stunden: 20, volljaehrig: true })).unterMindestlohn).toBe(false)
  })

  test('unsinnige Eingaben ergeben kein Ergebnis statt einer falschen Zahl', async ({ page }) => {
    for (const e of [{}, { lohn: '', stunden: 10 }, { lohn: 'abc', stunden: 10 }, { lohn: 13, stunden: 0 }, { lohn: -5, stunden: 10 }]) {
      expect((await rechne(page, e)).gueltig).toBe(false)
    }
  })
})

test.describe('die Seite', () => {
  test('rechnet beim Tippen, mit Komma, und zeigt das Ergebnis', async ({ page }) => {
    await page.goto('/minijob-rechner.html')
    const erg = page.locator('#rechner-ergebnis')
    await expect(erg).toContainText('Gib deinen Stundenlohn')
    await page.locator('#lohn').fill('14,02')
    await page.locator('#stunden').fill('39')
    await expect(erg).toContainText('Das bleibt ein Minijob.')
    await expect(erg).toContainText('546,78 €')
    await expect(erg).toContainText('674,64 €')
    await expect(erg).toHaveClass(/rechner-ergebnis--ok/)

    await page.locator('#einmal').fill('1000')
    await expect(erg).toContainText('Das ist kein Minijob mehr.')
    await expect(erg).toHaveClass(/rechner-ergebnis--drueber/)
  })

  test('die Mindestlohn-Warnung erscheint nur, wenn man 18 oder älter wählt', async ({ page }) => {
    await page.goto('/minijob-rechner.html')
    await page.locator('#lohn').fill('12')
    await page.locator('#stunden').fill('20')
    await expect(page.locator('.rechner-warnung')).toHaveCount(0)
    await page.locator('input[name="alter"][value="18"]').check()
    await expect(page.locator('.rechner-warnung')).toContainText('Mindestlohn')
  })

  test('jedes Feld hat eine Beschriftung, und das Ergebnis wird vorgelesen', async ({ page }) => {
    await page.goto('/minijob-rechner.html')
    for (const id of ['lohn', 'stunden', 'einmal', 'monate']) {
      await expect(page.locator(`label[for="${id}"]`)).toHaveCount(1)
    }
    await expect(page.locator('#einheit')).toHaveAttribute('aria-label', /Monat|Woche/)
    await expect(page.locator('#rechner-ergebnis')).toHaveAttribute('aria-live', 'polite')
  })

  test('die Beträge auf der Seite stimmen mit dem Rechner überein', async ({ page }) => {
    // Sonst sagt der Text 603 € und der Rechner etwas anderes.
    await page.goto('/minijob-rechner.html')
    const { JAHRE } = await page.evaluate(async () => {
      const m = await import('/js/minijob-rechner.js')
      return { JAHRE: m.JAHRE }
    })
    const text = await page.locator('main').innerText()
    expect(text).toContain(`${JAHRE[2026].grenze} € im Monat`)
    expect(text).toContain(`${JAHRE[2027].grenze} € im Monat`)
    expect(text).toContain(JAHRE[2026].mindestlohn.toLocaleString('de-DE', { minimumFractionDigits: 2 }) + ' €')
    expect(text).toContain(JAHRE[2027].mindestlohn.toLocaleString('de-DE', { minimumFractionDigits: 2 }) + ' €')
  })
})

test.describe('Ratgeber Weihnachtsgeld', () => {
  test('die Beispielrechnung stimmt mit dem Rechner überein', async ({ page }) => {
    await page.goto('/weihnachtsgeld.html')
    const text = await page.locator('main').innerText()
    const r = await rechne(page, { lohn: '14,02', stunden: '39' })
    expect(text).toContain('546,78 €')
    expect(r.monat).toBe(546.78)
    expect(text).toContain('≈ 273 €')
    expect(text).toContain('≈ 547 €')
    expect(text).toContain('≈ 113 €')                       // 500 × 39 / 173 = 112,7
    expect(Math.round(500 * 39 / 173)).toBe(113)
    expect(text).toContain('rund 675 €')
    expect(Math.round(r.spielraum)).toBe(675)
  })

  test('führt zum Rechner und hat die Musternachricht', async ({ page }) => {
    await page.goto('/weihnachtsgeld.html')
    await expect(page.locator('main a[href="minijob-rechner.html"]').first()).toBeVisible()
    await expect(page.locator('.muster-nachricht')).toContainText('anteilig')
    await expect(page.locator('main')).toContainText('Ausschlussfrist')
  })
})

test('beide Seiten stehen in der Sitemap, im Ratgeber und in der Fußzeile', async ({ page }) => {
  const sitemap = await (await page.request.get('/sitemap.xml')).text()
  await page.goto('/ratgeber.html')
  for (const seite of ['minijob-rechner.html', 'weihnachtsgeld.html']) {
    expect(sitemap).toContain(`https://schuelermatch.de/${seite}`)
    await expect(page.locator(`main a.ratgeber-karte[href="${seite}"]`)).toHaveCount(1)
    await expect(page.locator(`footer a[href="${seite}"]`)).toHaveCount(1)
  }
})
