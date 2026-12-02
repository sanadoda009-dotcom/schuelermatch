// Aehnliche Jobs (2.12.2026, js/aehnliche-jobs.js)
//
// Wer eine Absage bekam oder auf einer beendeten Anzeige landete, stand in
// einer Sackgasse. Jetzt stehen gleich passende Jobs da: unter jeder
// Anzeige (job.html) und unter Absage/Beendet in "Meine Bewerbungen".
const basis = require('./helpers/basis')
const { test: dashTest, expect, setupDashboard, defaultDb, profilZeile, SCHUELER, warteAufDashboard } = require('./helpers/supabase-fake')
const test = basis.test

const ID = n => `aaaaaaaa-0000-4000-8000-00000000000${n}`

async function modul(page, fn, arg) {
  return page.evaluate(async ({ code, arg }) => {
    const m = await import('/js/aehnliche-jobs.js')
    return new Function('m', 'a', 'return (' + code + ')(m, a)')(m, arg)
  }, { code: fn.toString(), arg })
}

test.describe('die Auswahl', () => {
  test.beforeEach(async ({ page }) => { await page.goto('/index.html') })

  test('gleicher Ort vor gleicher Kategorie, nie die Anzeige selbst', async ({ page }) => {
    const ids = await modul(page, m => m.waehleAehnliche(
      { id: 'x', ort: 'München', kategorie: 'Verkauf' },
      [
        { id: 'x', ort: 'München', kategorie: 'Verkauf' },
        { id: 'kat', ort: 'Berlin', kategorie: 'Verkauf' },
        { id: 'ort', ort: 'münchen ', kategorie: 'Nachhilfe' },
        { id: 'beides', ort: 'München', kategorie: 'Verkauf' },
        { id: 'nichts', ort: 'Hamburg', kategorie: 'Nachhilfe' },
      ]).map(j => j.id))
    expect(ids).toEqual(['beides', 'ort', 'kat'])
  })

  test('höchstens drei, ohne schon Beworbenes, nichts über dem eigenen Alter', async ({ page }) => {
    const ids = await modul(page, m => m.waehleAehnliche(
      { ort: 'Köln' },
      [1, 2, 3, 4, 5].map(i => ({ id: 'j' + i, ort: 'Köln', mindestalter: i === 2 ? 17 : 14, erstellt_am: `2026-11-0${i}` })),
      { ohne: ['j5'], alter: 15 }).map(j => j.id))
    expect(ids).toEqual(['j4', 'j3', 'j1'])
  })
})

test.describe('unter einer Anzeige', () => {
  test('ähnliche Jobs aus demselben Ort, die Anzeige selbst nicht dabei', async ({ page }) => {
    await page.goto(`/job.html?id=${ID(1)}`)
    const bereich = page.locator('.aehnliche')
    await expect(bereich.locator('h2')).toHaveText('Ähnliche Jobs')
    // Job 1: München, Gastronomie. Passen: 2 und 4 (München). 3 (Augsburg, Verkauf) passt nicht.
    await expect(bereich.locator('.job-card')).toHaveCount(2)
    await expect(bereich.locator(`[data-detail="${ID(1)}"]`)).toHaveCount(0)
    await expect(bereich.locator('a.job-titel-link').first()).toHaveAttribute('href', `job.html?id=${encodeURIComponent(ID(2))}`)
  })

  test('ein Klick auf die Karte öffnet die Anzeige', async ({ page }) => {
    await page.goto(`/job.html?id=${ID(1)}`)
    await page.locator('.aehnliche .job-card').first().locator('.job-description').click()
    await expect(page).toHaveURL(new RegExp(`job\\.html\\?id=${ID(2)}`))
  })

  test('ist die Anzeige weg, stehen die neuesten freien Jobs da', async ({ page }) => {
    await page.goto('/job.html?id=00000000-0000-4000-8000-00000000dead')
    await expect(page.locator('h1')).toHaveText('Job nicht verfügbar')
    await expect(page.locator('.aehnliche h2')).toHaveText('Diese Jobs sind gerade frei')
    await expect(page.locator('.aehnliche .job-card')).toHaveCount(3)
  })
})

dashTest.describe('unter einer Absage', () => {
  const zeile = (id, job_id, extra = {}) => ({
    id, job_id, schueler_id: SCHUELER.id, status: 'ausstehend', erstellt_am: '2026-11-20T10:00:00Z',
    angesehen_am: null, lebenslauf_url: 'x.pdf', ...extra,
  })

  dashTest('passende Jobs, ohne schon Beworbenes und nicht zu alt', async ({ page }) => {
    // Lena, 15, München. Absage bei Job 2 (Nachhilfe, München), offen bei Job 4.
    // Job 1 ist ab 16 - fuer sie also nichts. Bleibt in München nur ... niemand,
    // ausser Augsburg (Verkauf) - das passt weder im Ort noch in der Kategorie.
    // Deshalb eine eigene Anzeige dazu.
    const d = defaultDb({ profiles: [profilZeile(SCHUELER, { verifiziert: true, alter_jahre: 15 })] })
    d.jobs.push({ ...d.jobs[1], id: ID(9), titel: 'Englisch-Nachhilfe', ort: 'Augsburg', mindestalter: 14 })
    d.bewerbungen = [
      zeile('b1', ID(2), { status: 'abgelehnt', entschieden_am: '2026-11-25T10:00:00Z' }),
      zeile('b2', ID(4)),
    ]
    await setupDashboard(page.context(), { db: d, user: SCHUELER })
    await page.goto('/dashboard-schueler.html?ansicht=bewerbungen')
    await warteAufDashboard(page)
    const absage = page.locator('.mb-karte--absage .mb-aehnlich')
    await expect(absage).toBeVisible({ timeout: 20_000 })
    const links = absage.locator('a[data-aehnlich]')
    await expect(links).toHaveCount(1)
    await expect(links.first()).toContainText('Englisch-Nachhilfe')
    await expect(links.first()).toHaveAttribute('href', `dashboard-schueler.html?job=${ID(9)}`)
    // Die offene Bewerbung bekommt keine Vorschlaege.
    await expect(page.locator('.mb-karte--gesendet .mb-aehnlich, .mb-karte--angesehen .mb-aehnlich')).toHaveCount(0)
  })
})
