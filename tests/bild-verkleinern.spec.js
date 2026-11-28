// Fotos werden vor dem Hochladen verkleinert (28.11.2026) - js/bild-verkleinern.js
//
// Ein Handyfoto hat 3-6 MB; der Speicher im Supabase-Freitarif 1 GB.
// Ausserdem fallen beim Neuzeichnen die EXIF-Daten (oft mit Aufnahmeort)
// weg - bei Fotos von Minderjaehrigen ist das der eigentliche Gewinn.
const { test, expect, setupDashboard, defaultDb, profilZeile, SCHUELER, warteAufDashboard } = require('./helpers/supabase-fake')

// Baut im Browser ein Bild mit Rauschen (damit es sich nicht wegkomprimieren
// laesst) und gibt es als Base64 zurueck.
async function testbild(page, { breite, hoehe, typ, qualitaet = 0.98 }) {
  return page.evaluate(async ({ breite, hoehe, typ, qualitaet }) => {
    const c = document.createElement('canvas'); c.width = breite; c.height = hoehe
    const ctx = c.getContext('2d')
    const d = ctx.createImageData(breite, hoehe)
    for (let i = 0; i < d.data.length; i++) d.data[i] = (i % 4 === 3) ? 255 : (Math.random() * 255) | 0
    ctx.putImageData(d, 0, 0)
    const blob = await new Promise(r => c.toBlob(r, typ, qualitaet))
    const buf = new Uint8Array(await blob.arrayBuffer())
    let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000))
    return btoa(s)
  }, { breite, hoehe, typ, qualitaet })
}

async function verkleinere(page, b64, typ, zweck) {
  return page.evaluate(async ({ b64, typ, zweck }) => {
    const { verkleinereBild } = await import('/js/bild-verkleinern.js')
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
    const ein = new File([bytes], 'IMG_1234.' + typ.split('/')[1], { type: typ })
    const aus = await verkleinereBild(ein, zweck)
    const bmp = aus.type.startsWith('image/') ? await createImageBitmap(aus).catch(() => null) : null
    return { gleich: aus === ein, typ: aus.type, name: aus.name, vorher: ein.size, nachher: aus.size, breite: bmp?.width, hoehe: bmp?.height }
  }, { b64, typ, zweck })
}

test.beforeEach(async ({ page }) => {
  await setupDashboard(page.context(), {})
  await page.goto('/impressum.html')
})

test('ein grosses Handyfoto wird auf 1200 px und einen Bruchteil der Groesse gebracht', async ({ page }) => {
  const b64 = await testbild(page, { breite: 4000, hoehe: 3000, typ: 'image/jpeg' })
  const r = await verkleinere(page, b64, 'image/jpeg', 'foto')
  expect(r.vorher).toBeGreaterThan(3 * 1024 * 1024)
  expect(r.typ).toBe('image/jpeg')
  expect(Math.max(r.breite, r.hoehe)).toBe(1200)
  expect(r.breite / r.hoehe).toBeCloseTo(4 / 3, 2)
  expect(r.nachher).toBeLessThan(r.vorher / 4)
  expect(r.name).toBe('IMG_1234.jpg')
})

test('ein PNG-Foto wird JPG, ein PNG-Logo bleibt PNG (Transparenz)', async ({ page }) => {
  const b64 = await testbild(page, { breite: 2000, hoehe: 2000, typ: 'image/png' })
  const foto = await verkleinere(page, b64, 'image/png', 'foto')
  expect(foto.typ).toBe('image/jpeg')
  const logo = await verkleinere(page, b64, 'image/png', 'logo')
  expect(logo.typ).toBe('image/png')
  expect(logo.breite).toBe(512)
})

test('Dokumente bleiben gross genug zum Lesen', async ({ page }) => {
  const b64 = await testbild(page, { breite: 4000, hoehe: 3000, typ: 'image/jpeg' })
  const r = await verkleinere(page, b64, 'image/jpeg', 'dokument')
  expect(r.breite).toBe(2200)
})

test('PDF und GIF bleiben unangetastet, kaputte Bilder auch', async ({ page }) => {
  const pdf = await verkleinere(page, btoa('%PDF-1.4 Zeugnis'), 'application/pdf', 'dokument')
  expect(pdf.gleich).toBe(true)
  const gif = await verkleinere(page, btoa('GIF89a'), 'image/gif', 'foto')
  expect(gif.gleich).toBe(true)
  const kaputt = await verkleinere(page, btoa('das ist kein jpg'), 'image/jpeg', 'foto')
  expect(kaputt.gleich).toBe(true)
})

test('im Dashboard: das 4-MB-Profilfoto kommt verkleinert in der Ablage an', async ({ page }) => {
  const b64 = await testbild(page, { breite: 4000, hoehe: 3000, typ: 'image/jpeg' })
  const original = Buffer.from(b64, 'base64')
  expect(original.length, 'groesser als die 3-MB-Grenze der Ablage').toBeGreaterThan(3 * 1024 * 1024)

  await setupDashboard(page.context(), { user: SCHUELER, db: defaultDb({ profiles: [profilZeile(SCHUELER, { verifiziert: true })] }) })
  const hochgeladen = []
  page.on('request', r => {
    if (/\/storage\/v1\/object\/profilfotos\//.test(r.url()) && r.method() !== 'GET') hochgeladen.push(r.postDataBuffer()?.length ?? 0)
  })
  await page.goto('/dashboard-schueler.html')
  await warteAufDashboard(page)
  await page.locator('#cv-foto')
    .setInputFiles({ name: 'IMG_1234.jpg', mimeType: 'image/jpeg', buffer: original })

  await expect.poll(() => hochgeladen.length, { timeout: 15_000 }).toBeGreaterThan(0)
  expect(hochgeladen[0]).toBeLessThan(original.length / 4)
  // Vorher kam hier "Die Datei ist zu groß (4.x MB)".
  await expect(page.locator('.toast', { hasText: 'zu groß' })).toHaveCount(0)
})
