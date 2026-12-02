// Nach der Verifizierung ist das Alter fest (20.10.2026) -
// seit 2.12.2026 ueber das Geburtsdatum.
//
// ANLASS 20.10.: Bei der Verifizierung prueft der Betreiber den Ausweis -
// auch das Alter. Danach war `alter_jahre` wieder frei aenderbar. Ein
// verifizierter 14-Jaehriger konnte sich auf 18 setzen - mit dem Haken
// "verifiziert" daneben. Und genau diese Zahl entscheidet, worauf sich
// jemand bewerben darf.
//
// 2.12.2026: Statt eines Alters steht im Profil das Geburtsdatum
// (supabase/geburtsdatum.sql). Fest ist jetzt das DATUM; das Alter zaehlt
// am Geburtstag von selbst hoch. Das Alter wird nie mehr mitgeschickt.

const { test, expect, setupDashboard, defaultDb, profilZeile, SCHUELER } =
  require('./helpers/supabase-fake')
const fs = require('fs')
const path = require('path')

// Ein Datum, das heute genau `jahre` alt macht (mit 40 Tagen Abstand
// zum Geburtstag, damit der Test an keinem Tag kippt).
function vorJahren(jahre) {
  const d = new Date()
  d.setDate(d.getDate() - 40)
  d.setFullYear(d.getFullYear() - jahre)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

async function profilOeffnen(page, extra, geburtsdatum) {
  const db = defaultDb({ profiles: [profilZeile(SCHUELER, { alter_jahre: 14, ort: 'München', ...extra })] })
  db.geburtsdaten = geburtsdatum ? [{ profil_id: SCHUELER.id, geburtsdatum }] : []
  await setupDashboard(page.context(), { user: SCHUELER, db })
  const patches = []
  page.on('request', req => {
    if (req.method() === 'PATCH' && req.url().includes('/rest/v1/profiles')) patches.push(req.postData() || '')
  })
  await page.goto('/dashboard-schueler.html?ansicht=profil')
  await expect(page.locator('#user-name')).not.toBeEmpty({ timeout: 30_000 })
  await expect(page.locator('#profile-form')).toBeVisible({ timeout: 20_000 })
  return { db, patches }
}

test('verifiziert mit Datum: Feld gesperrt, mit Begründung', async ({ page }) => {
  const datum = vorJahren(14)
  await profilOeffnen(page, { verifiziert: true }, datum)
  const feld = page.locator('#profile-geburtsdatum')
  await expect(feld).toHaveValue(datum)
  await expect(feld).toBeDisabled()
  const hinweis = page.locator('#alter-fest-hinweis')
  await expect(hinweis).toBeVisible()
  await expect(hinweis).toContainText('Verifizierung')
  await expect(hinweis).toContainText('von selbst hoch')
  await expect(hinweis.locator('a[href="impressum.html"]')).toBeVisible()
  await expect(page.locator('#profile-alter-anzeige')).toContainText('14 Jahre')
  await expect(page.locator('#geburtsdatum-fehlt')).toBeHidden()
})

test('Speichern schickt nie ein Alter mit', async ({ page }) => {
  const { patches } = await profilOeffnen(page, { verifiziert: false }, vorJahren(14))
  await page.locator('#profile-name').fill('Neuer Name')
  await page.locator('#profile-form button[type=submit]').click()
  await expect.poll(() => patches.length, { timeout: 15_000 }).toBeGreaterThan(0)
  const rumpf = JSON.parse(patches[patches.length - 1])
  expect(rumpf.name).toBe('Neuer Name')
  expect(rumpf).not.toHaveProperty('alter_jahre')
})

test('noch nicht verifiziert: Datum änderbar, die Datenbank rechnet das Alter', async ({ page }) => {
  // Tippfehler bei der Registrierung muessen korrigierbar bleiben.
  const { db } = await profilOeffnen(page, { verifiziert: false }, vorJahren(14))
  const feld = page.locator('#profile-geburtsdatum')
  await expect(feld).toBeEnabled()
  await expect(page.locator('#alter-fest-hinweis')).toBeHidden()
  const neu = vorJahren(15)
  await feld.fill(neu)
  await expect(page.locator('#profile-alter-anzeige')).toContainText('15 Jahre')
  await page.locator('#profile-form button[type=submit]').click()
  await expect.poll(() => (db.__rpcAufrufe || []).length, { timeout: 15_000 }).toBe(1)
  expect(db.__rpcAufrufe[0].body).toEqual({ p_datum: neu })
})

test('altes Konto ohne Datum: Bitte, es einmal einzutragen', async ({ page }) => {
  await profilOeffnen(page, { verifiziert: true })
  await expect(page.locator('#profile-geburtsdatum')).toBeEnabled()
  const fehlt = page.locator('#geburtsdatum-fehlt')
  await expect(fehlt).toBeVisible()
  // Verifiziert: Das Datum muss zum geprueften Alter passen - das steht vorher da.
  await expect(fehlt).toContainText('geprüften Alter (14 Jahre)')
  await expect(page.locator('#profile-alter-anzeige')).toContainText('14 Jahre')
})

test('lehnt die Datenbank ab, steht ihr Satz da und nichts wird gespeichert', async ({ page }) => {
  const { db, patches } = await profilOeffnen(page, { verifiziert: true })
  db.__rpcFehler = { geburtsdatum_setzen: { code: '22023', message: 'Das Datum passt nicht zu deinem geprüften Alter (14 Jahre). Ist etwas falsch? Schreib uns.' } }
  await page.locator('#profile-geburtsdatum').fill(vorJahren(18))
  await page.locator('#profile-form button[type=submit]').click()
  await expect(page.locator('.toast').last()).toContainText('passt nicht zu deinem geprüften Alter')
  expect(patches).toEqual([])
})

test('unter 13 wird schon im Browser abgefangen', async ({ page }) => {
  // Der Kalender endet beim 13. Geburtstag (max). Ein eingetipptes
  // juengeres Datum haelt schon der Browser beim Absenden auf.
  const { db } = await profilOeffnen(page, { verifiziert: false })
  const feld = page.locator('#profile-geburtsdatum')
  await feld.fill(vorJahren(11))
  await page.locator('#profile-form button[type=submit]').click()
  expect(await feld.evaluate(el => el.validity.rangeOverflow)).toBe(true)
  await page.waitForTimeout(500)
  expect(db.__rpcAufrufe || []).toEqual([])
})

test('die Datenbank friert das Alter erst NACH der Verifizierung ein', async () => {
  // Nur ausfuehrbarer Code - die Kommentare nennen dieselben Zeilen.
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'alter-nach-verifizierung-fest.sql'), 'utf8')
    .split(/\r?\n/).filter(z => !z.trim().startsWith('--')).join('\n')
  expect(sql).toMatch(/if old\.verifiziert is true then\s+new\.alter_jahre\s*:=\s*old\.alter_jahre/)
  // Die Zeilen der Vorgaenger-Fassung muessen alle noch da sein.
  for (const s of ['ist_admin', 'verifiziert', 'firma_status', 'role', 'email']) {
    expect(sql, `${s} ist nicht mehr eingefroren`).toMatch(new RegExp(`new\\.${s}\\s*:=\\s*old\\.${s}`))
  }
  expect(sql).toMatch(/split_part\(new\.schuelerausweis_url, '\/', 1\) <> new\.id::text/)
})

test('die neueste Fassung des Schutz-Triggers hat alles behalten', async () => {
  // supabase/geburtsdatum.sql ersetzt schuetze_profil_felder() komplett.
  // Fehlt darin eine Zeile der Vorgaengerin, waere der Schutz still weg.
  const code = z => z.split(/\r?\n/).filter(x => !x.trim().startsWith('--')).join('\n')
  const datei = code(fs.readFileSync(path.join(__dirname, '..', 'supabase', 'geburtsdatum.sql'), 'utf8'))
  const neu = datei.slice(datei.indexOf('function public.schuetze_profil_felder'), datei.indexOf('function public.alter_nachtragen'))
  for (const s of ['ist_admin', 'verifiziert', 'firma_status', 'role', 'email', 'gewerbe_geprueft']) {
    expect(neu, `${s} ist nicht mehr eingefroren`).toMatch(new RegExp(`new\\.${s}\\s*:=\\s*old\\.${s}`))
  }
  expect(neu).toMatch(/elsif old\.verifiziert is true then\s+new\.alter_jahre\s*:=\s*old\.alter_jahre/)
  expect(neu).toMatch(/new\.alter_jahre\s*:=\s*least\(20, public\.alter_am\(v_geb\)\)/)
  for (const pfad of ['schuelerausweis_url', 'schulbestaetigung_url', 'gewerbe_url']) {
    expect(neu).toContain(`split_part(new.${pfad}, '/', 1) <> new.id::text`)
  }
  expect(neu).toContain("old.firma_status = 'freigegeben'")
})

test('Firmen können das Datum nicht lesen', async () => {
  // Firmen duerfen Bewerber-PROFILE lesen. Deshalb liegt das Datum in
  // einer eigenen Tabelle, die nur der Schueler selbst und der Betreiber lesen.
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'geburtsdatum.sql'), 'utf8')
  expect(sql).toContain('create table if not exists public.geburtsdaten')
  expect(sql).toContain('enable row level security')
  const regeln = [...sql.matchAll(/create policy "[^"]+" on public\.geburtsdaten\s+for (\w+) to authenticated using \((.*)\);/g)]
    .map(m => [m[1], m[2]])
  expect(regeln).toEqual([['select', 'profil_id = auth.uid()'], ['select', 'ist_admin()']])
  expect(sql).not.toMatch(/alter table public\.profiles add column[^;]*geburtsdatum/)
})
