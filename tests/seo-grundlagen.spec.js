// Grundlagen fuer Google (Leistungs-Check 2.12.2026)
//
// Beim Durchsehen aller Seiten fehlte auf 22 Seiten die "canonical"-Angabe
// (die eine richtige Adresse einer Seite), fuenf Titel waren laenger als
// das, was Google anzeigt, und eine Beschreibung wurde abgeschnitten.
// Dieser Test haelt fest, dass es so bleibt - auch fuer neue Seiten.
const fs = require('fs')
const path = require('path')
const { test, expect } = require('./helpers/basis')

const WURZEL = path.join(__dirname, '..')
const lies = f => fs.readFileSync(path.join(WURZEL, f), 'utf8')
// Seiten, deren Inhalt erst im Browser entsteht (job.html, firma.html)
// setzen die Angabe selbst - siehe den Test unten.
const DYNAMISCH = new Set(['job.html', 'firma.html'])
const OEFFENTLICH = fs.readdirSync(WURZEL)
  .filter(f => f.endsWith('.html') && !/^(test-|design-vorschau)/.test(f) && !DYNAMISCH.has(f))
  .filter(f => !/name="robots" content="noindex/.test(lies(f)))

test('es gibt überhaupt öffentliche Seiten zu prüfen', () => {
  expect(OEFFENTLICH.length).toBeGreaterThan(15)
})

for (const f of OEFFENTLICH) {
  test(`${f}: canonical, Titel und Beschreibung`, () => {
    const html = lies(f)
    const ziel = 'https://schuelermatch.de/' + (f === 'index.html' ? '' : f)
    expect(html).toContain(`<link rel="canonical" href="${ziel}">`)
    const titel = html.match(/<title>(.*?)<\/title>/)[1]
    expect(titel.length, `Titel "${titel}"`).toBeLessThanOrEqual(65)
    const beschreibung = (html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || ''
    expect(beschreibung.length, 'Beschreibung').toBeGreaterThanOrEqual(50)
    expect(beschreibung.length, 'Beschreibung').toBeLessThanOrEqual(165)
  })
}

test('jede öffentliche Seite steht in der Sitemap', () => {
  const sitemap = lies('sitemap.xml')
  const fehlt = OEFFENTLICH.filter(f => f !== 'index.html' && !sitemap.includes(`https://schuelermatch.de/${f}<`))
  expect(fehlt).toEqual([])
})

test('eine Anzeige nennt Google ihre eine richtige Adresse', async ({ page }) => {
  // ?quelle=whatsapp darf keine zweite Seite werden.
  await page.goto('/job.html?id=aaaaaaaa-0000-4000-8000-000000000001&quelle=whatsapp')
  await page.waitForFunction(() => !!document.querySelector('link[rel="canonical"]'), null, { timeout: 15_000 })
  const href = await page.locator('link[rel="canonical"]').getAttribute('href')
  expect(href).toMatch(/^https:\/\/schuelermatch\.de\/job\.html\?id=[^&]+$/)
})
