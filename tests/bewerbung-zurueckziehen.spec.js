// Bewerbung zurueckziehen (2.12.2026, supabase/bewerbung-zurueckziehen.sql)
//
// Vorher kam ein Schueler aus einer Bewerbung nicht mehr heraus. Hatte er
// etwas anderes gefunden oder passte es nach der Zusage doch nicht, konnte
// er es der Firma nicht sagen - er hat ihre Kontaktdaten nicht.
const { test, expect, setupDashboard, defaultDb, profilZeile, SCHUELER, FIRMA, warteAufDashboard } = require('./helpers/supabase-fake')
const fs = require('fs')
const path = require('path')

const zeile = (id, job_id, extra = {}) => ({
  id, job_id, schueler_id: SCHUELER.id, status: 'ausstehend', erstellt_am: '2026-11-20T10:00:00Z',
  angesehen_am: null, lebenslauf_url: 'x.pdf', ...extra,
})

async function schueler(page, bewerbungen) {
  const d = defaultDb({ profiles: [profilZeile(SCHUELER, { verifiziert: true, alter_jahre: 15 })] })
  d.bewerbungen = bewerbungen(d.jobs)
  await setupDashboard(page.context(), { db: d, user: SCHUELER })
  await page.goto('/dashboard-schueler.html?ansicht=bewerbungen')
  await warteAufDashboard(page)
  await expect(page.locator('.mb-karte').first()).toBeVisible({ timeout: 20_000 })
  return d
}

test.describe('beim Schüler', () => {
  test('zwei Klicks: erst sagen, was passiert – dann zurückziehen', async ({ page }) => {
    const d = await schueler(page, j => [zeile('b1', j[0].id, { telefon: '0151 2345678' })])
    const knopf = page.locator('[data-zurueckziehen="b1"]')
    const hinweis = page.locator('#zurueck-hinweis-b1')
    await expect(hinweis).toBeHidden()

    await knopf.click()
    await expect(hinweis).toBeVisible()
    await expect(hinweis).toContainText('nicht noch einmal bewerben')
    await expect(knopf).toHaveText('Ja, wirklich zurückziehen')
    expect(d.__rpcAufrufe || []).toEqual([])

    await knopf.click()
    await expect.poll(() => (d.__rpcAufrufe || []).length).toBe(1)
    expect(d.__rpcAufrufe[0]).toEqual({ fn: 'bewerbung_zurueckziehen', body: { p_id: 'b1' } })

    const karte = page.locator('.mb-karte')
    await expect(karte).toHaveClass(/mb-karte--zurueckgezogen/)
    await expect(karte.locator('.mb-status')).toHaveText('Zurückgezogen')
    await expect(karte.locator('.bew-zurueckgezogen')).toContainText('Die Firma sieht das')
    await expect(karte).not.toContainText('0151 2345678')
    await expect(page.locator('[data-zurueckziehen]')).toHaveCount(0)
    await expect(page.locator('.toast').last()).toContainText('Bewerbung zurückgezogen')
  })

  test('auch nach einer Zusage – dann steht da, dass die Firma eine Mail bekommt', async ({ page }) => {
    await schueler(page, j => [zeile('b1', j[0].id, { status: 'angenommen', entschieden_am: '2026-11-22T10:00:00Z' })])
    await page.locator('[data-zurueckziehen="b1"]').click()
    await expect(page.locator('#zurueck-hinweis-b1')).toContainText('bekommt eine E-Mail')
  })

  test('nicht nach einer Absage und nicht, wenn die Anzeige gelöscht ist', async ({ page }) => {
    await schueler(page, j => [
      zeile('b1', j[0].id, { status: 'abgelehnt', entschieden_am: '2026-11-22T10:00:00Z' }),
      zeile('b2', null, { job_titel: 'Gartenhilfe' }),
    ])
    await expect(page.locator('.mb-karte')).toHaveCount(2)
    await expect(page.locator('[data-zurueckziehen]')).toHaveCount(0)
  })

  test('eine zurückgezogene zählt nicht als offen', async ({ page }) => {
    await schueler(page, j => [
      zeile('b1', j[0].id, { status: 'zurueckgezogen', zurueckgezogen_am: '2026-11-23T10:00:00Z' }),
      zeile('b2', j[2].id),
    ])
    const zahlen = await page.locator('.mb-stat-zahl').allInnerTexts()
    expect(zahlen.slice(0, 2)).toEqual(['2', '1'])
    const karte = page.locator('.mb-karte--zurueckgezogen')
    await expect(karte).toContainText('am 23. November 2026 zurückgezogen')
    await expect(karte.locator('.bew-schritt').last()).toContainText('Zurückgezogen')
  })

  test('lehnt die Datenbank ab, steht ihr Satz da und nichts ändert sich', async ({ page }) => {
    const d = await schueler(page, j => [zeile('b1', j[0].id)])
    d.__rpcFehler = { bewerbung_zurueckziehen: { code: '22023', message: 'Die Firma hat schon abgesagt – da gibt es nichts mehr zurückzuziehen.' } }
    await page.locator('[data-zurueckziehen="b1"]').click()
    await page.locator('[data-zurueckziehen="b1"]').click()
    await expect(page.locator('.toast').last()).toContainText('schon abgesagt')
    await expect(page.locator('.mb-karte')).not.toHaveClass(/mb-karte--zurueckgezogen/)
    await expect(page.locator('[data-zurueckziehen="b1"]')).toBeEnabled()
  })
})

test.describe('bei der Firma', () => {
  async function firma(page) {
    const d = defaultDb({ profiles: [profilZeile(FIRMA), profilZeile(SCHUELER, { verifiziert: true, alter_jahre: 15 })] })
    d.jobs = [{ id: 'j1', firma_id: FIRMA.id, titel: 'Lagermitarbeiter', ort: 'München', lat: 48.1, lon: 11.5, stundenlohn: 14,
      mindestalter: 14, aktiv: true, aufrufe: 3, erstellt_am: '2026-11-20T10:00:00Z', beschreibung: 'x' }]
    d.bewerbungen = [
      { id: 'b1', job_id: 'j1', schueler_id: SCHUELER.id, status: 'zurueckgezogen', erstellt_am: '2026-11-21T10:00:00Z',
        zurueckgezogen_am: '2026-11-23T10:00:00Z', motivationsschreiben: 'Ich packe gern mit an.', zeugnis_url: 'z.pdf' },
      { id: 'b2', job_id: 'j1', schueler_id: SCHUELER.id, status: 'ausstehend', erstellt_am: '2026-11-19T11:00:00Z' },
    ]
    await setupDashboard(page.context(), { db: d, user: FIRMA })
    await page.goto('/dashboard-firma.html?ansicht=bewerbungen')
    await expect(page.locator('.bewerber-item')).toHaveCount(2, { timeout: 20_000 })
  }

  test('sieht wer, aber keinen Kontakt, keine Unterlagen und keine Knöpfe mehr', async ({ page }) => {
    await firma(page)
    const karte = page.locator('.bk-karte--zurueckgezogen')
    await expect(karte.locator('.status-badge')).toHaveText('Zurückgezogen')
    await expect(karte).toContainText(SCHUELER.name)
    await expect(karte).toContainText('Du musst nichts mehr tun')
    await expect(karte.locator('a[href^="mailto:"], [data-pdf-id], [data-zeugnis-id], [data-status-id], .bk-anschreiben')).toHaveCount(0)
  })

  test('zählt nicht als „wartet auf Antwort“', async ({ page }) => {
    await firma(page)
    await expect(page.locator('#bewerber-filter [data-bf="ausstehend"] .bk-zahl')).toHaveText('1')
    await expect(page.locator('.bew-gruppe-kopf .bk-offen')).toHaveText('1 wartet auf Antwort')
  })
})

test.describe('die Datenbank', () => {
  const code = z => z.split(/\r?\n/).filter(x => !x.trim().startsWith('--')).join('\n')
  const sql = code(fs.readFileSync(path.join(__dirname, '..', 'supabase', 'bewerbung-zurueckziehen.sql'), 'utf8'))

  test('nur der Schüler selbst, nur offen oder angenommen, und dann endgültig', async () => {
    expect(sql).toMatch(/status in \('ausstehend', 'angenommen', 'abgelehnt', 'zurueckgezogen'\)/)
    expect(sql).toMatch(/if old\.status = 'zurueckgezogen' then\s+new\.status\s*:=\s*old\.status/)
    expect(sql).toMatch(/auth\.uid\(\) = old\.schueler_id\s+and coalesce\(old\.status, 'ausstehend'\) in \('ausstehend', 'angenommen'\)/)
    expect(sql).toMatch(/new\.telefon\s*:=\s*null/)
    expect(sql).toMatch(/v_b\.schueler_id <> auth\.uid\(\)/)
    expect(sql).toContain('grant execute on function public.bewerbung_zurueckziehen(uuid) to authenticated')
    expect(sql).not.toMatch(/create policy [^;]* on public\.bewerbungen\s+for update/)
  })

  test('der Schutz-Trigger hat alles behalten', async () => {
    const neu = sql.slice(sql.indexOf('function public.schuetze_bewerbung_felder'), sql.indexOf('function public.bewerbung_zurueckziehen'))
    for (const s of ['id', 'job_id', 'schueler_id', 'motivationsschreiben', 'zeugnis_url', 'lebenslauf_url', 'erstellt_am', 'job_titel', 'telefon', 'erinnert_am']) {
      expect(neu, `${s} ist nicht mehr eingefroren`).toMatch(new RegExp(`new\\.${s}\\s*:=\\s*old\\.${s}\\b`))
    }
    expect(neu).toContain('new.angesehen_am         := coalesce(old.angesehen_am, new.angesehen_am)')
  })

  test('das Zeugnis sieht die Firma danach nicht mehr', async () => {
    expect(sql).toMatch(/"Firma sieht Zeugnis von Bewerbern"[\s\S]*b\.status is distinct from 'zurueckgezogen'/)
  })

  test('die Firma bekommt nur bei einer zurückgezogenen ZUSAGE eine Mail', async () => {
    const ts = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'mail-ereignis', 'index.ts'), 'utf8')
    expect(ts).toMatch(/alt === 'angenommen' && neu === 'zurueckgezogen'/)
    expect(ts).toMatch(/firma\.benachrichtigung !== 'aus'/)
  })

  test('die Sammelmail zählt eine zurückgezogene nicht als neu', async () => {
    const ts = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'mail-digest', 'index.ts'), 'utf8')
    const neu = ts.slice(ts.indexOf('const { data: bewerbungen, error }'), ts.indexOf('const { data: wartend'))
    expect(neu).toContain(".or('status.is.null,status.neq.zurueckgezogen')")
  })
})
