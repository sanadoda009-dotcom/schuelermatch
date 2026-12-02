// Erinnerung an Firmen bei unbeantworteten Bewerbungen (2.12.2026)
// supabase/functions/mail-digest/index.ts, supabase/bewerbung-erinnerung.sql
//
// Die Edge Function laeuft in Deno bei Supabase, nicht im Browser. Diese
// Tests halten deshalb die Regeln im Quelltext fest, auf die es ankommt.
const fs = require('fs')
const path = require('path')
const { test, expect } = require('@playwright/test')

const lies = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')
const q = lies('supabase/functions/mail-digest/index.ts')

test('erinnert nach 5 Tagen, nur an offene und nur einmal', () => {
  expect(q).toMatch(/const ERINNERN_NACH_TAGEN = 5\b/)
  expect(q).toContain(".eq('status', 'ausstehend')")
  expect(q).toContain(".is('erinnert_am', null)")
  expect(q).toContain(".lt('erstellt_am', vorFuenfTagen)")
  // ... und merkt es sich erst NACH dem Versand
  const versand = q.indexOf('await sendeMail(')
  const merken = q.indexOf(".update({ erinnert_am:")
  expect(versand).toBeGreaterThan(0)
  expect(merken, 'erinnert_am wird erst nach dem Versand gesetzt').toBeGreaterThan(versand)
  expect(q).toMatch(/if \(!ok\) continue/)
})

test('alte Bewerbungen von vor dem Start werden nie erinnert', () => {
  expect(q).toMatch(/const ERINNERUNG_AB = '2026-12-02T00:00:00Z'/)
  expect(q).toContain(".gte('erstellt_am', ERINNERUNG_AB)")
})

test('wer „Keine E-Mails“ gewählt hat, bekommt auch keine Erinnerung', () => {
  expect(q).toMatch(/\(firma\.benachrichtigung \?\? 'taeglich'\) === 'aus'\) continue/)
})

test('pro Firma höchstens eine Mail am Tag – Neues und Erinnerung zusammen', () => {
  // Eine Schleife ueber die Firmen, ein Versand darin.
  expect((q.match(/await sendeMail\(/g) || []).length).toBe(1)
  expect(q).toMatch(/for \(const \[firmaId, firma\] of proFirma\)/)
})

test('die Datenbank hat die Spalte dafür', () => {
  expect(lies('supabase/bewerbung-erinnerung.sql')).toMatch(/add column if not exists erinnert_am timestamptz/)
})
