// Bewerbungen, deren Anzeige es nicht mehr gibt (2.12.2026)
//
// Vorher stand bei einer geloeschten, pausierten oder abgelaufenen Anzeige
// ewig "Antwort steht aus". Ein Schueler wartete auf etwas, das nie kommt.
const { test, expect, setupDashboard, defaultDb, profilZeile, SCHUELER, warteAufDashboard } = require('./helpers/supabase-fake')

function db(bewerbungen) {
  const d = defaultDb({ profiles: [profilZeile(SCHUELER, { verifiziert: true, alter_jahre: 15 })] })
  d.jobs[1] = { ...d.jobs[1], aktiv: false }
  d.bewerbungen = bewerbungen(d.jobs)
  return d
}
const zeile = (id, job_id, extra = {}) => ({
  id, job_id, schueler_id: SCHUELER.id, status: 'ausstehend', erstellt_am: '2026-11-20T10:00:00Z',
  angesehen_am: null, lebenslauf_url: 'x.pdf', ...extra,
})

async function oeffne(page, d) {
  await setupDashboard(page.context(), { db: d, user: SCHUELER })
  await page.goto('/dashboard-schueler.html?ansicht=bewerbungen')
  await warteAufDashboard(page)
  await expect(page.locator('.mb-karte').first()).toBeVisible({ timeout: 20_000 })
}

test('gelöschte Anzeige: „Beendet“, ehrlich gesagt, mit Weg zu anderen Jobs', async ({ page }) => {
  await oeffne(page, db(() => [zeile('b1', null, { job_titel: 'Gartenhilfe' })]))
  const karte = page.locator('.mb-karte')
  await expect(karte).toHaveClass(/mb-karte--beendet/)
  await expect(karte.locator('.mb-status')).toHaveText('Beendet')
  await expect(karte).toContainText('Anzeige wurde entfernt')
  await expect(karte.locator('.bew-beendet')).toContainText('keine Antwort mehr')
  await expect(karte.locator('.bew-beendet')).toContainText('nicht an dir')
  await expect(karte).not.toContainText('Antwort steht aus')
  await expect(karte.locator('.bew-beendet a.bew-beendet-weiter')).toHaveAttribute('href', 'dashboard-schueler.html?ansicht=jobs')
})

test('pausierte oder abgelaufene Anzeige: beendet, aber die Firma kann noch antworten', async ({ page }) => {
  await oeffne(page, db(j => [
    zeile('b1', j[1].id),                                            // pausiert
    zeile('b2', '00000000-0000-4000-8000-00000000dead', { job_titel: 'Eisverkauf' }), // nicht mehr lesbar (abgelaufen)
  ]))
  for (const karte of await page.locator('.mb-karte').all()) {
    await expect(karte.locator('.mb-status')).toHaveText('Beendet')
    await expect(karte).toContainText('Anzeige nicht mehr online')
    await expect(karte.locator('.bew-beendet')).toContainText('Antwortet die Firma doch noch')
    // Kein Link auf eine Seite, die "nicht verfuegbar" sagt.
    await expect(karte.locator('.mb-titel a, a.mb-zur-anzeige')).toHaveCount(0)
  }
})

test('beendete zählen nicht als „offen“', async ({ page }) => {
  await oeffne(page, db(j => [
    zeile('b1', j[0].id),
    zeile('b2', null, { job_titel: 'Gartenhilfe' }),
    zeile('b3', j[1].id),
  ]))
  const zahlen = await page.locator('.mb-stat-zahl').allInnerTexts()
  expect(zahlen.slice(0, 2)).toEqual(['3', '1'])     // gesamt, offen
  await page.locator('.mb-filter-knopf[data-mb-filter="offen"]').click()
  await expect(page.locator('.mb-karte')).toHaveCount(1)
  await expect(page.locator('.mb-karte .mb-status')).not.toHaveText('Beendet')
})

test('eine Antwort zählt mehr als das Ende der Anzeige', async ({ page }) => {
  // Hat die Firma noch zugesagt und DANN die Anzeige geloescht, bleibt es eine Zusage.
  await oeffne(page, db(() => [zeile('b1', null, { job_titel: 'Gartenhilfe', status: 'angenommen', entschieden_am: '2026-11-22T10:00:00Z' })]))
  await expect(page.locator('.mb-karte .mb-status')).toHaveText('Zusage')
  await expect(page.locator('.bew-beendet')).toHaveCount(0)
})
