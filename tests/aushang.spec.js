// Aushang mit QR-Code (2.12.2026) - aushang.html, js/aushang.js
//
// Der wichtigste Test ist der dritte: Der QR-Code auf dem Blatt wird
// ausgelesen und muss genau zur Anzeige fuehren.
const { test, expect, setupDashboard, defaultDb, profilZeile, FIRMA, warteAufDashboard } = require('./helpers/supabase-fake')
const { lies } = require('./helpers/qr-leser')

const JOB_ID = '7c1e4a2b-3d5f-4a6b-8c9d-0e1f2a3b4c5d'
const JOB = {
  id: JOB_ID, firma_id: FIRMA.id, titel: 'Eisverkäufer/in am Wochenende', ort: 'München',
  stundenlohn: 13.5, mindestalter: 15, verfuegbarkeit: 'Sa & So, 12–17 Uhr', aktiv: true,
  lat: 48.1, lon: 11.5, aufrufe: 3, erstellt_am: '2026-11-30T10:00:00Z',
  beschreibung: 'Das machst du:\nEis verkaufen und kassieren\nTische abräumen\n\nDas bringst du mit:\nFreundlichkeit',
}

async function oeffne(page, { job = JOB, freigegeben = true, id = JOB_ID } = {}) {
  const db = defaultDb({ profiles: [profilZeile(FIRMA, { firma_status: freigegeben ? 'freigegeben' : 'ausstehend' })] })
  db.jobs = [job]
  db.firmen_oeffentlich = freigegeben ? [{ id: FIRMA.id, name: FIRMA.name }] : []
  await setupDashboard(page.context(), { db, user: FIRMA })
  await page.goto(`/aushang.html?id=${id}`)
}

// Das SVG zurueck in ein Raster aus true/false verwandeln.
async function qrAusDerSeite(page) {
  const { viewBox, pfad } = await page.locator('.aushang-qr svg').evaluate(svg => ({
    viewBox: svg.getAttribute('viewBox'), pfad: svg.querySelector('path').getAttribute('d'),
  }))
  const voll = Number(viewBox.split(' ')[2])
  const rand = 4, n = voll - rand * 2
  const raster = Array.from({ length: n }, () => new Array(n).fill(false))
  for (const [, x, y] of pfad.matchAll(/M(\d+),(\d+)h1v1h-1z/g)) raster[y - rand][x - rand] = true
  return raster
}

test('das Blatt zeigt die Anzeige mit allen Eckdaten', async ({ page }) => {
  await oeffne(page)
  const blatt = page.locator('#aushang')
  await expect(blatt.locator('.aushang-titel')).toHaveText('Eisverkäufer/in am Wochenende')
  await expect(blatt.locator('.aushang-firma')).toHaveText(FIRMA.name)
  await expect(blatt).toContainText('13,50 € pro Stunde')
  await expect(blatt).toContainText('ab 15 Jahren')
  await expect(blatt).toContainText('Sa & So, 12–17 Uhr')
  await expect(blatt).toContainText('München')
  // Aus der gegliederten Beschreibung nur der erste Abschnitt, ohne Ueberschrift
  await expect(blatt.locator('.aushang-text')).toHaveText('Eis verkaufen und kassieren · Tische abräumen')
  await expect(page.locator('#aushang-drucken')).toBeEnabled()
  await expect(page.locator('#aushang-hinweis')).toBeHidden()
  await expect(page).toHaveTitle(/Aushang: Eisverkäufer/)
})

test('kein Inhalt aus der Anzeige landet als HTML auf dem Blatt', async ({ page }) => {
  await oeffne(page, { job: { ...JOB, titel: '<img src=x onerror="window.boom=1">Job' } })
  await expect(page.locator('.aushang-titel')).toContainText('<img')
  expect(await page.evaluate(() => window.boom)).toBeUndefined()
})

test('der QR-Code führt genau zu dieser Anzeige', async ({ page }) => {
  await oeffne(page)
  await expect(page.locator('.aushang-qr svg')).toBeVisible()
  const gelesen = lies(await qrAusDerSeite(page))
  const origin = new URL(page.url()).origin
  expect(gelesen.text).toBe(`${origin}/job.html?id=${JOB_ID}`)
})

test('der QR-Code ist auf Papier mindestens 5 cm groß', async ({ page }) => {
  // Kleiner wird er aus zwei, drei Metern Entfernung nicht mehr erkannt.
  await oeffne(page)
  await page.emulateMedia({ media: 'print' })
  const breite = await page.locator('.aushang-qr').evaluate(el => el.getBoundingClientRect().width)
  expect(breite / (96 / 25.4), 'Breite in mm').toBeGreaterThanOrEqual(50)
})

test('beim Drucken bleibt nur das Blatt übrig, und es passt auf eine A4-Seite', async ({ page }) => {
  await oeffne(page)
  await page.emulateMedia({ media: 'print' })
  for (const sel of ['nav', 'footer', '.aushang-leiste']) {
    await expect(page.locator(sel).first(), `${sel} wird mitgedruckt`).toBeHidden()
  }
  const masse = await page.locator('#aushang').evaluate(el => {
    const r = el.getBoundingClientRect()
    return { b: r.width / (96 / 25.4), h: r.height / (96 / 25.4), ueber: el.scrollHeight > el.clientHeight + 1 }
  })
  expect(masse.b).toBeCloseTo(210, 0)
  expect(masse.h).toBeCloseTo(297, 0)
  expect(masse.ueber, 'Inhalt läuft über das Blatt hinaus').toBe(false)
})

test('auch ein sehr langer Titel und Text passen aufs Blatt', async ({ page }) => {
  await oeffne(page, {
    job: { ...JOB, titel: 'Aushilfe '.repeat(20), verfuegbarkeit: 'montags bis freitags nach der Schule und am Wochenende nach Absprache mit dem Team', beschreibung: 'Wort '.repeat(300) },
  })
  await page.emulateMedia({ media: 'print' })
  const ueber = await page.locator('#aushang').evaluate(el => el.scrollHeight > el.clientHeight + 1)
  expect(ueber).toBe(false)
  await expect(page.locator('.aushang-text')).toContainText('…')
})

test('der Knopf öffnet den Druckdialog', async ({ page }) => {
  await oeffne(page)
  await page.evaluate(() => { window.__gedruckt = 0; window.print = () => { window.__gedruckt++ } })
  await page.locator('#aushang-drucken').click()
  expect(await page.evaluate(() => window.__gedruckt)).toBe(1)
})

test('pausierte Anzeige: das Blatt kommt trotzdem, mit ehrlichem Hinweis', async ({ page }) => {
  await oeffne(page, { job: { ...JOB, aktiv: false } })
  await expect(page.locator('.aushang-titel')).toBeVisible()
  await expect(page.locator('#aushang-hinweis')).toContainText('pausiert')
})

test('Firma noch in Prüfung: Hinweis, dass der Code erst nach der Freischaltung wirkt', async ({ page }) => {
  await oeffne(page, { freigegeben: false })
  await expect(page.locator('.aushang-firma')).toHaveText(FIRMA.name)
  await expect(page.locator('#aushang-hinweis')).toContainText('geprüft')
})

test('ohne oder mit fremder Kennung: verständliche Meldung statt leerem Blatt', async ({ page }) => {
  await oeffne(page, { id: '' })
  await expect(page.locator('#aushang')).toContainText('Keine Anzeige ausgewählt')
  await page.goto('/aushang.html?id=00000000-0000-4000-8000-000000000000')
  await expect(page.locator('#aushang')).toContainText('nicht gefunden')
  await expect(page.locator('#aushang-drucken')).toBeDisabled()
})

test('in „Meine Anzeigen“ hat jede Anzeige den Knopf „Aushang drucken“', async ({ page }) => {
  const db = defaultDb({ profiles: [profilZeile(FIRMA, { firma_status: 'freigegeben' })] })
  db.jobs = [JOB]
  await setupDashboard(page.context(), { db, user: FIRMA })
  await page.goto('/dashboard-firma.html?ansicht=jobs')
  await warteAufDashboard(page)
  const link = page.locator(`#meine-jobs a[data-aushang="${JOB_ID}"]`)
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute('href', `aushang.html?id=${JOB_ID}`)
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toContainText('Aushang drucken')
})

test('die Seite steht nicht in Suchmaschinen', async ({ page }) => {
  await oeffne(page)
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)
})
