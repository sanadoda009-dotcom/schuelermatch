// Ein QR-LESER nur fuer die Tests (2.12.2026).
//
// js/qr.js erzeugt die Codes fuer den Aushang. Wenn dort etwas falsch
// waere, saehe der Code trotzdem wie ein QR-Code aus - nur kein Handy
// koennte ihn lesen, und das faellt erst am Schaufenster auf.
//
// Deshalb liest dieser Leser jeden Code wieder aus. Er ist bewusst
// UNABHAENGIG geschrieben: Die Tabellen (Blockaufteilung, Lage der
// Ausrichtungsmuster) sind hier von Hand aus der Norm ISO/IEC 18004
// abgeschrieben statt berechnet, die Fehlerkorrektur wird ueber eigene
// Log-/Exp-Tafeln und Syndrome geprueft, die Masken stehen in der
// Schreibweise der Norm (i = Zeile, j = Spalte). Ein Fehler, den beide
// Seiten gleich machen, ist damit unwahrscheinlich.
//
// Kann nur, was der Aushang braucht: Stufe M, Version 1-10, Byte-Modus.

// Tabelle 9 der Norm, Stufe M: [Anzahl, Gesamtwoerter, Datenwoerter] je Blockgruppe
const BLOCKS = {
  1: [[1, 26, 16]], 2: [[1, 44, 28]], 3: [[1, 70, 44]], 4: [[2, 50, 32]], 5: [[2, 67, 43]],
  6: [[4, 43, 27]], 7: [[4, 49, 31]], 8: [[2, 60, 38], [2, 61, 39]],
  9: [[3, 58, 36], [2, 59, 37]], 10: [[4, 69, 43], [1, 70, 44]],
}
// Anhang E der Norm: Mittelpunkte der Ausrichtungsmuster
const ALIGN = {
  1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34],
  7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50],
}
const MASK = [
  (i, j) => (i + j) % 2 === 0,
  (i) => i % 2 === 0,
  (i, j) => j % 3 === 0,
  (i, j) => (i + j) % 3 === 0,
  (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0,
  (i, j) => ((i * j) % 2) + ((i * j) % 3) === 0,
  (i, j) => (((i * j) % 2) + ((i * j) % 3)) % 2 === 0,
  (i, j) => (((i * j) % 3) + ((i + j) % 2)) % 2 === 0,
]

// GF(256) ueber Tafeln
const EXP = new Array(512), LOG = new Array(256)
{
  let x = 1
  for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]
}
const mul = (a, b) => (a === 0 || b === 0) ? 0 : EXP[LOG[a] + LOG[b]]

function bchFormat(data5) {
  let v = data5 << 10
  for (let i = 14; i >= 10; i--) if (v & (1 << i)) v ^= 0x537 << (i - 10)
  return ((data5 << 10) | v) ^ 0x5412
}

function lies(m) {
  const n = m.length
  const ver = (n - 17) / 4
  if (!Number.isInteger(ver) || !BLOCKS[ver]) throw new Error(`unerwartete Groesse ${n}`)
  const at = (row, col) => m[row][col] === true

  // 1. Suchmuster in den drei Ecken (7x7, Ring-Muster) + heller Trennstreifen
  for (const [r0, c0] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) {
      const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3))
      if (at(r0 + r, c0 + c) !== (ring !== 2)) throw new Error(`Suchmuster kaputt bei ${r0},${c0}`)
    }
  }
  // 2. Taktlinien
  for (let k = 8; k < n - 8; k++) {
    if (at(6, k) !== (k % 2 === 0) || at(k, 6) !== (k % 2 === 0)) throw new Error('Taktlinie kaputt')
  }

  // 3. Formatfeld (Zeile 8 von links: Bit 14..9, dann 8,7; Spalte 8 nach oben: 6..0)
  const fmtPos = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]]
  let fmt = 0
  for (const [r, c] of fmtPos) fmt = (fmt << 1) | (at(r, c) ? 1 : 0)
  // zweite Kopie: Spalte 8 von unten Bit 14..8, Zeile 8 von rechts Bit 7..0
  const fmt2Pos = []
  for (let k = 0; k < 7; k++) fmt2Pos.push([n - 1 - k, 8])
  for (let k = 8; k >= 1; k--) fmt2Pos.push([8, n - k])
  let fmt2 = 0
  for (const [r, c] of fmt2Pos) fmt2 = (fmt2 << 1) | (at(r, c) ? 1 : 0)
  let gefunden = -1
  for (let d = 0; d < 32; d++) if (bchFormat(d) === fmt) gefunden = d
  if (gefunden < 0) throw new Error('Formatfeld ungueltig')
  if (fmt2 !== fmt) throw new Error('die zwei Formatfelder widersprechen sich')
  const stufe = gefunden >> 3, maske = gefunden & 7
  if (stufe !== 0) throw new Error(`Fehlerkorrektur-Stufe ${stufe}, erwartet M (0)`)
  if (!at(n - 8, 8)) throw new Error('das dunkle Modul fehlt')

  // 4. Welche Module gehoeren nicht zu den Daten?
  const frei = Array.from({ length: n }, () => new Array(n).fill(true))
  const sperre = (r, c) => { if (r >= 0 && c >= 0 && r < n && c < n) frei[r][c] = false }
  for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) sperre(r, c)
  for (let r = 0; r < 9; r++) for (let c = n - 8; c < n; c++) sperre(r, c)
  for (let r = n - 8; r < n; r++) for (let c = 0; c < 9; c++) sperre(r, c)
  for (let k = 0; k < n; k++) { sperre(6, k); sperre(k, 6) }
  const a = ALIGN[ver]
  for (const r of a) for (const c of a) {
    if ((r === 6 && c === 6) || (r === 6 && c === a[a.length - 1]) || (r === a[a.length - 1] && c === 6)) continue
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
      if (at(r + dr, c + dc) !== (Math.max(Math.abs(dr), Math.abs(dc)) !== 1)) throw new Error(`Ausrichtungsmuster ${r},${c} kaputt`)
      sperre(r + dr, c + dc)
    }
  }
  if (ver >= 7) {
    for (let r = 0; r < 6; r++) for (let c = n - 11; c < n - 8; c++) { sperre(r, c); sperre(c, r) }
  }

  // 5. Bits im Zickzack lesen, Maske entfernen
  const bits = []
  let aufwaerts = true
  for (let col = n - 1; col > 0; col -= 2) {
    if (col === 6) col--
    for (let k = 0; k < n; k++) {
      const row = aufwaerts ? n - 1 - k : k
      for (const c of [col, col - 1]) {
        if (!frei[row][c]) continue
        bits.push((at(row, c) !== MASK[maske](row, c)) ? 1 : 0)
      }
    }
    aufwaerts = !aufwaerts
  }
  const woerter = []
  for (let k = 0; k + 8 <= bits.length; k += 8) woerter.push(parseInt(bits.slice(k, k + 8).join(''), 2))

  // 6. Entschraenken
  const gruppen = []
  for (const [anz, ges, dat] of BLOCKS[ver]) for (let k = 0; k < anz; k++) gruppen.push({ ges, dat, d: [], e: [] })
  let p = 0
  const maxDat = Math.max(...gruppen.map(g => g.dat))
  for (let k = 0; k < maxDat; k++) for (const g of gruppen) if (k < g.dat) g.d.push(woerter[p++])
  const eccLen = gruppen[0].ges - gruppen[0].dat
  for (let k = 0; k < eccLen; k++) for (const g of gruppen) g.e.push(woerter[p++])
  if (p > woerter.length) throw new Error('zu wenige Codewoerter')

  // 7. Fehlerkorrektur: alle Syndrome muessen 0 sein
  for (const g of gruppen) {
    const block = g.d.concat(g.e)
    for (let s = 0; s < eccLen; s++) {
      let wert = 0
      for (const b of block) wert = mul(wert, EXP[s]) ^ b
      if (wert !== 0) throw new Error('Fehlerkorrektur stimmt nicht')
    }
  }

  // 8. Daten lesen: Modus 0100 (Byte), Laenge, Bytes
  const daten = gruppen.flatMap(g => g.d)
  const dbits = daten.map(b => b.toString(2).padStart(8, '0')).join('')
  if (dbits.slice(0, 4) !== '0100') throw new Error('kein Byte-Modus')
  const lenBits = ver <= 9 ? 8 : 16
  const laenge = parseInt(dbits.slice(4, 4 + lenBits), 2)
  const bytes = []
  for (let k = 0; k < laenge; k++) bytes.push(parseInt(dbits.slice(4 + lenBits + 8 * k, 12 + lenBits + 8 * k), 2))
  return { text: new TextDecoder().decode(Uint8Array.from(bytes)), version: ver, maske }
}

module.exports = { lies }
