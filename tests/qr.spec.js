// QR-Codes fuer den Aushang (2.12.2026) - js/qr.js
//
// Jeder erzeugte Code wird mit einem unabhaengigen Leser wieder
// ausgelesen (tests/helpers/qr-leser.js). Ein falscher QR-Code sieht
// genauso aus wie ein richtiger - nur scannt ihn kein Handy.
const path = require('path')
const { pathToFileURL } = require('url')
const { test, expect } = require('@playwright/test')
const { lies } = require('./helpers/qr-leser')

const modul = () => import(pathToFileURL(path.join(__dirname, '..', 'js', 'qr.js')).href)

const UUID = '4f8a2c1e-9b3d-4e7a-a1c5-7d2e9f0b6c38'
const BEISPIELE = [
  ['kurz', 'https://schuelermatch.de'],
  ['Anzeige wie auf dem Aushang', `https://schuelermatch.de/job.html?id=${UUID}`],
  ['mit Umlauten', 'Schülerjob in München – Größe egal'],
  ['lang (Version 7+, mit Versionsfeld)', 'https://schuelermatch.de/job.html?id=' + UUID + '&von=aushang&' + 'x'.repeat(60)],
  ['grösstmöglich', 'a'.repeat(213)],
]

for (const [name, text] of BEISPIELE) {
  test(`lesbar: ${name}`, async () => {
    const { qrRaster } = await modul()
    const r = qrRaster(text)
    const gelesen = lies(r.module)
    expect(gelesen.text).toBe(text)
    expect(gelesen.version).toBe(r.version)
    expect(gelesen.maske).toBe(r.maske)
  })
}

test('jede der acht Masken wird gelesen', async () => {
  // Welche Maske gewaehlt wird, haengt vom Inhalt ab - manche kommen bei
  // Adressen fast nie dran. Damit trotzdem jede einmal geprueft ist,
  // wird sie hier erzwungen, je in einer kleinen und einer grossen Version.
  const { qrRaster } = await modul()
  for (const text of ['https://schuelermatch.de', `https://schuelermatch.de/job.html?id=${UUID}&` + 'y'.repeat(90)]) {
    for (let maske = 0; maske < 8; maske++) {
      const r = qrRaster(text, { maske })
      expect(r.maske).toBe(maske)
      const gelesen = lies(r.module)
      expect(gelesen.maske, `Maske ${maske}`).toBe(maske)
      expect(gelesen.text, `Maske ${maske}`).toBe(text)
    }
  }
})

test('ein beschaedigter Code faellt im Leser auf (der Leser prueft wirklich)', async () => {
  // Gegenprobe: Ohne sie koennte der Leser auch alles durchwinken.
  const { qrRaster } = await modul()
  const r = qrRaster('https://schuelermatch.de')
  const kaputt = r.module.map(z => z.slice())
  kaputt[12][12] = !kaputt[12][12]
  expect(() => lies(kaputt)).toThrow(/Fehlerkorrektur/)
})

test('die Anzeigen-Adresse passt in Version 5 (37 x 37) - gross genug fuer den Aushang', async () => {
  const { qrRaster } = await modul()
  const r = qrRaster(`https://schuelermatch.de/job.html?id=${UUID}`)
  expect(r.version).toBe(5)
  expect(r.module.length).toBe(37)
})

test('zu langer Text gibt einen klaren Fehler statt eines kaputten Codes', async () => {
  const { qrRaster } = await modul()
  expect(() => qrRaster('a'.repeat(214))).toThrow(/zu lang/)
})

test('das SVG hat die Ruhezone und ein Modul pro Rasterpunkt', async () => {
  const { qrRaster, qrSvg } = await modul()
  const text = 'https://schuelermatch.de'
  const svg = qrSvg(text)
  const n = qrRaster(text).module.length
  expect(svg).toContain(`viewBox="0 0 ${n + 8} ${n + 8}"`)
  const dunkel = qrRaster(text).module.flat().filter(Boolean).length
  expect((svg.match(/h1v1h-1z/g) || []).length).toBe(dunkel)
  expect(svg).toContain('shape-rendering="crispEdges"')
})
