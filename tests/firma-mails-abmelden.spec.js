// Ein-Klick-Abmeldung fuer Firmen (2.12.2026).
//
// Die Sammelmail und die Sofort-Mail an Firmen hatten nur den Hinweis
// "im Firmenprofil umstellen" - dafuer muss man sich anmelden. Jetzt steht
// ein Link darin, der ohne Anmeldung und ohne Baustellen-Passwort geht.
// Dieselben Regeln wie beim Job-Alarm (tests/job-alarm-abmelden.spec.js).
const fs = require('fs')
const path = require('path')
const { test, expect } = require('./helpers/basis')

const WURZEL = path.join(__dirname, '..')
const lies = f => fs.readFileSync(path.join(WURZEL, f), 'utf8')
const TOKEN = 'c4e2d3f5-6b7c-4d8e-9fa0-1b2c3d4e5f60'

async function zustand(page) {
  return {
    titel: await page.locator('#zustand-titel').innerText(),
    text: await page.locator('#zustand-text').innerText(),
    klasse: await page.locator('#zustand').getAttribute('class'),
  }
}

test('mit gültigem Token werden die Mails abbestellt', async ({ page }) => {
  let gerufen = null
  await page.route('**/rest/v1/rpc/firma_mails_abmelden', async route => {
    gerufen = route.request().postDataJSON()
    await route.fulfill({ status: 204, contentType: 'application/json', body: '' })
  })

  await page.goto(`/firma-mails-aus.html?token=${TOKEN}`)
  await expect(page.locator('#zustand-titel')).toHaveText('Erledigt')

  const z = await zustand(page)
  expect(z.text).toContain('keine E-Mails mehr über neue Bewerbungen')
  expect(z.klasse, 'Erfolg wird nicht als Fehler dargestellt').not.toContain('fehler')
  expect(gerufen, 'der Token wird an die Datenbank durchgereicht').toEqual({ p_token: TOKEN })
  // Wieder einschalten: der Weg dorthin steht auf der Seite.
  await expect(page.locator('main')).toContainText('Firmenprofil')
  await expect(page.locator('a[href="dashboard-firma.html?ansicht=profil"]')).toBeVisible()
})

test('ohne oder mit abgeschnittenem Token geht nichts an die Datenbank', async ({ page }) => {
  let gerufen = false
  await page.route('**/rest/v1/rpc/firma_mails_abmelden', async route => {
    gerufen = true
    await route.fulfill({ status: 204, body: '' })
  })

  await page.goto('/firma-mails-aus.html')
  let z = await zustand(page)
  expect(z.titel).toContain('unvollständig')
  expect(z.klasse).toContain('fehler')

  await page.goto('/firma-mails-aus.html?token=c4e2d3f5-6b7c-4d8e')
  z = await zustand(page)
  expect(z.titel).toContain('unvollständig')
  expect(gerufen).toBe(false)
})

test('bei einem Serverfehler nennt die Seite den zweiten Weg', async ({ page }) => {
  await page.route('**/rest/v1/rpc/firma_mails_abmelden', route =>
    route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'boom' }) }))

  await page.goto(`/firma-mails-aus.html?token=${TOKEN}`)
  await expect(page.locator('#zustand-titel')).toHaveText(/nicht geklappt/)
  const z = await zustand(page)
  expect(z.text).toContain('Firmenprofil')
  expect(z.klasse).toContain('fehler')
})

test('die Seite ist ohne Baustellen-Passwort erreichbar und nicht in Suchmaschinen', async ({ page }) => {
  await page.addInitScript(() => { try { sessionStorage.removeItem('sm-zugang-ok') } catch {} })
  await page.goto(`/firma-mails-aus.html?token=${TOKEN}`)
  await expect(page.locator('#sm-gate'), 'kein Passwort-Overlay').toHaveCount(0)
  await expect(page.locator('h1')).toHaveText('E-Mails abbestellen')
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)
})

test.describe('die Mails an Firmen tragen den Link', () => {
  for (const f of ['mail-digest', 'mail-ereignis']) {
    test(f, () => {
      const q = lies(`supabase/functions/${f}/index.ts`)
      expect(q).toContain('/firma-mails-aus.html?token=')
      expect(q, 'Kennung kommt aus der eigenen Tabelle').toContain("from('firma_mail_token')")
      expect(q, 'Abbestellen-Knopf im Mailprogramm').toContain("'List-Unsubscribe'")
      // Der Link darf nie den Versand verhindern: ohne Kennung geht die Mail ohne Link raus.
      expect(q).toMatch(/abmeldeLink\s*\?/)
    })
  }

  // Seit 2.12.2026 zwei Firmen-Mails: Sofort-Mail und zurueckgezogene
  // Zusage (bewerbung-zurueckziehen.sql). Beide an firma.id, nie an Schueler.
  test('mail-ereignis haengt den Link nur an Mails an die Firma', () => {
    const q = lies('supabase/functions/mail-ereignis/index.ts')
    expect(q.match(/await abmeldeLink\(/g) || []).toHaveLength(2)
    expect(q.match(/await abmeldeLink\(firma\.id\)/g) || []).toHaveLength(2)
    expect(q).toContain('firma:firma_id(id, name, email, benachrichtigung)')
  })
})

test('die Kennungen sind fuer niemanden lesbar', () => {
  const sql = lies('supabase/firma-mails-abmelden.sql')
  expect(sql).toMatch(/alter table public\.firma_mail_token enable row level security/)
  expect(sql).toMatch(/revoke all on table public\.firma_mail_token from anon, authenticated/)
  expect(sql, 'keine einzige Regel auf der Tabelle').not.toMatch(/create policy/i)
  // Die Funktion schaltet nur ab und nur bei Firmen.
  expect(sql).toMatch(/set benachrichtigung = 'aus'/)
  expect(sql).toMatch(/p\.role = 'firma'/)
  expect(sql).toMatch(/returns void/)
})
