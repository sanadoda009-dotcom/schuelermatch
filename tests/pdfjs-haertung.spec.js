// pdf.js ohne eval (6.12.2026)
//
// Die mitgelieferte pdf.js-Fassung (3.11.174) hat eine bekannte Luecke
// (CVE-2024-4367): Ein praepariertes PDF kann ueber eine Schrift Code
// ausfuehren. Bei uns zeigt pdf.js nur PDFs, die wir selbst mit jsPDF
// erzeugt haben - trotzdem ist die Luecke mit `isEvalSupported: false`
// zu. Jeder neue getDocument-Aufruf muss das mitbringen.
const { test, expect } = require('./helpers/basis')
const fs = require('fs')
const path = require('path')

test('jeder getDocument-Aufruf schaltet eval ab', async () => {
  const js = path.join(__dirname, '..', 'js')
  let aufrufe = 0
  for (const d of fs.readdirSync(js).filter(d => d.endsWith('.js'))) {
    const q = fs.readFileSync(path.join(js, d), 'utf8')
    for (const m of q.matchAll(/getDocument\(\{([^}]*)\}\)/g)) {
      aufrufe++
      expect(m[1], `${d}: getDocument ohne isEvalSupported: false`).toContain('isEvalSupported: false')
    }
  }
  expect(aufrufe).toBeGreaterThanOrEqual(2)
})
