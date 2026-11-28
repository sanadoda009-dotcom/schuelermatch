// Dieselbe Fusszeile auf jeder Seite, angemeldet wie abgemeldet (28.11.2026)
//
// ANLASS: Sanad - "eingeloggt sieht man nichts vom Impressum", und wer
// eingeloggt aufs Impressum ging, wirkte ausgeloggt. Zwei Ursachen:
//   1. Dashboards, Login, Registrierung und weitere Seiten hatten gar
//      keine Fusszeile. Die uebrigen hatten verschiedene Fassungen.
//   2. Die oeffentlichen Seiten zeigten oben fest "Login" - auch wer
//      angemeldet war, fand keinen Weg zurueck.
const fs = require('fs')
const path = require('path')
const { test, expect, setupDashboard, defaultDb, profilZeile, SCHUELER, FIRMA, warteAufDashboard } = require('./helpers/supabase-fake')

const WURZEL = path.join(__dirname, '..')
const AUSNAHMEN = new Set(['design-vorschau.html', 'test-pdf.html'])
const SEITEN = fs.readdirSync(WURZEL).filter(f => f.endsWith('.html') && !AUSNAHMEN.has(f))
const fusszeile = html => (html.match(/<footer>[\s\S]*?<\/footer>/) || [''])[0]

test('jede Seite hat genau eine, und zwar dieselbe Fusszeile', () => {
  const vorlage = fusszeile(fs.readFileSync(path.join(WURZEL, 'index.html'), 'utf8'))
  expect(vorlage).toContain('impressum.html')
  const abweichend = SEITEN.filter(s => {
    const html = fs.readFileSync(path.join(WURZEL, s), 'utf8')
    return (html.match(/<footer>/g) || []).length !== 1 || fusszeile(html) !== vorlage
  })
  expect(abweichend, 'Seiten ohne oder mit abweichender Fusszeile').toEqual([])
})

test('die Fusszeile fuehrt zu Impressum und Datenschutz', () => {
  const f = fusszeile(fs.readFileSync(path.join(WURZEL, 'index.html'), 'utf8'))
  expect(f).toContain('href="impressum.html"')
  expect(f).toContain('href="datenschutz.html"')
})

test('abgemeldet steht oben "Login"', async ({ page }) => {
  await setupDashboard(page.context(), {})
  await page.goto('/impressum.html')
  await expect(page.locator('nav a.btn').first()).toHaveText('Login')
})

for (const [wer, user, ziel] of [['Schüler', SCHUELER, 'dashboard-schueler.html'], ['Firma', FIRMA, 'dashboard-firma.html']]) {
  test(`angemeldet (${wer}) führt oben ein Knopf zurück ins Dashboard`, async ({ page }) => {
    await setupDashboard(page.context(), { user })
    await page.goto('/impressum.html')
    const knopf = page.locator('nav a.btn').first()
    await expect(knopf).toHaveText('Zum Dashboard')
    await expect(knopf).toHaveAttribute('href', ziel)
  })
}

test('vom Dashboard aus: Impressum unten anklicken, angemeldet bleiben, zurück', async ({ page }) => {
  await setupDashboard(page.context(), { user: SCHUELER, db: defaultDb({ profiles: [profilZeile(SCHUELER)] }) })
  await page.goto('/dashboard-schueler.html')
  await warteAufDashboard(page)
  const link = page.locator('footer a[href="impressum.html"]')
  await link.scrollIntoViewIfNeeded()
  await expect(link).toBeVisible()
  await link.click()
  await expect(page).toHaveURL(/impressum\.html/)
  // Die Sitzung liegt weiter im Browser, und der Weg zurück ist da.
  const sitzung = await page.evaluate(() => Object.keys(localStorage).some(k => /^sb-.+-auth-token$/.test(k)))
  expect(sitzung).toBe(true)
  await page.locator('nav a.btn', { hasText: 'Zum Dashboard' }).click()
  await expect(page).toHaveURL(/dashboard-schueler\.html/)
  await warteAufDashboard(page)
})

test('auch im Firmen-Dashboard steht die Fusszeile', async ({ page }) => {
  await setupDashboard(page.context(), { user: FIRMA, db: defaultDb({ profiles: [profilZeile(FIRMA)] }) })
  await page.goto('/dashboard-firma.html')
  await warteAufDashboard(page)
  const fuss = page.locator('footer')
  await fuss.scrollIntoViewIfNeeded()
  await expect(fuss).toBeVisible()
  await expect(fuss.locator('a[href="datenschutz.html"]')).toBeVisible()
})
