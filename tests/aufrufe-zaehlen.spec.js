// Aufrufzaehler (6.12.2026)
//
// supabase-js schickt eine Anfrage erst ab, wenn jemand auf die Antwort
// wartet (await oder .then). `supabase.rpc('job_aufruf_zaehlen', ...)`
// stand frei als Anweisung da - es ging nie eine Anfrage raus, alle
// Anzeigen standen live bei 0 Aufrufen. Die Firma sah in „Meine Anzeigen“
// also immer „0 Aufrufe“.
const { test, expect } = require('./helpers/basis')
const fs = require('fs')
const path = require('path')

const JOB_ID = 'aaaaaaaa-0000-4000-8000-000000000002'

test('die Anzeigenseite zählt den Aufruf wirklich', async ({ page }) => {
  const anfrage = page.waitForRequest(r => r.url().includes('/rest/v1/rpc/job_aufruf_zaehlen') && r.method() === 'POST')
  await page.goto(`/job.html?id=${JOB_ID}`)
  const r = await anfrage
  expect(r.postDataJSON()).toEqual({ p_job: JOB_ID })
})

// Jede Supabase-Abfrage, die als eigene Anweisung dasteht (nicht mit
// await, return, Zuweisung oder in einer Liste), braucht ein .then -
// sonst passiert nichts.
test('keine Supabase-Abfrage, die nie abgeschickt wird', async () => {
  const js = path.join(__dirname, '..', 'js')
  const verdaechtig = []
  let geprueft = 0
  for (const d of fs.readdirSync(js).filter(d => d.endsWith('.js'))) {
    const zeilen = fs.readFileSync(path.join(js, d), 'utf8').split(/\r?\n/)
    zeilen.forEach((z, i) => {
      if (!/^\s*supabase\s*\.\s*(rpc|from)\(/.test(z)) return
      let k = i - 1
      while (k >= 0 && (zeilen[k].trim() === '' || zeilen[k].trim().startsWith('//'))) k--
      const davor = k >= 0 ? zeilen[k].trim() : ''
      // Fortsetzung eines Ausdrucks (Argument, Zuweisung, Liste) -> kein eigener Aufruf
      if (/[(,=\[]$|\bawait$|\breturn$|=>$/.test(davor)) return
      geprueft++
      let anweisung = z
      for (let n = i + 1; n < zeilen.length && /^\s*\./.test(zeilen[n]); n++) anweisung += zeilen[n]
      if (!/\.then\(/.test(anweisung)) verdaechtig.push(`${d}:${i + 1}`)
    })
  }
  expect(verdaechtig, 'Abfrage ohne await/.then - wird nie abgeschickt').toEqual([])
  expect(geprueft).toBeGreaterThanOrEqual(4)
})
