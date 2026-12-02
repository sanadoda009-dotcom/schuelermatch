// QR-Codes erzeugen - ohne fremde Bibliothek (2.12.2026)
//
// WOFUER
// Der Aushang zum Ausdrucken (aushang.html): Eine Firma haengt ihn ins
// Schaufenster, ein Schueler scannt und landet direkt auf der Anzeige.
//
// WARUM SELBST GESCHRIEBEN
// Seit dem 28.11. laedt die Seite nichts mehr von fremden Servern
// (tests/eigene-dateien.spec.js). Ein QR-Code fuer eine Adresse braucht
// nur einen kleinen Teil des Standards (ISO/IEC 18004): Byte-Modus,
// Fehlerkorrektur-Stufe M, Version 1 bis 10 (bis 213 Zeichen). Das ist
// hier auf etwa 250 Zeilen umgesetzt, nach dem bekannten Verfahren von
// Project Nayuki (MIT-Lizenz) - aber auf das Noetige gekuerzt.
//
// Stufe M stellt bis zu 15 % beschaedigter Flaeche wieder her: genug fuer
// einen Aushang, der Kratzer, Knicke oder Spiegelungen abbekommt.
//
// tests/qr.spec.js liest jeden erzeugten Code mit einem UNABHAENGIG
// geschriebenen Leser wieder aus und prueft die Fehlerkorrektur.

// Fehlerkorrektur-Woerter pro Block und Zahl der Bloecke, Stufe M,
// Version 1..10 (Index 0 ungenutzt). Aus Tabelle 9 der Norm.
const ECC_PRO_BLOCK = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26]
const BLOECKE       = [-1,  1,  1,  1,  2,  2,  4,  4,  4,  5,  5]
const MAX_VERSION = 10
const FORMAT_M = 0      // Stufe M hat im Formatfeld den Wert 00

// --- Rechnen im Galois-Feld GF(256), Polynom 0x11D -----------------------
function gfMal(x, y) {
  let z = 0
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11D)
    z ^= ((y >>> i) & 1) * x
  }
  return z & 0xFF
}

function rsTeiler(grad) {
  const erg = new Array(grad).fill(0)
  erg[grad - 1] = 1
  let wurzel = 1
  for (let i = 0; i < grad; i++) {
    for (let j = 0; j < erg.length; j++) {
      erg[j] = gfMal(erg[j], wurzel)
      if (j + 1 < erg.length) erg[j] ^= erg[j + 1]
    }
    wurzel = gfMal(wurzel, 0x02)
  }
  return erg
}

function rsRest(daten, teiler) {
  const erg = new Array(teiler.length).fill(0)
  for (const b of daten) {
    const faktor = b ^ erg.shift()
    erg.push(0)
    teiler.forEach((k, i) => { erg[i] ^= gfMal(k, faktor) })
  }
  return erg
}

// --- Groessen ------------------------------------------------------------
function rohModule(ver) {
  let n = (16 * ver + 128) * ver + 64
  if (ver >= 2) {
    const ausr = Math.floor(ver / 7) + 2
    n -= (25 * ausr - 10) * ausr - 55
    if (ver >= 7) n -= 36
  }
  return n
}
const datenWoerter = ver => Math.floor(rohModule(ver) / 8) - ECC_PRO_BLOCK[ver] * BLOECKE[ver]

function ausrichtungsPositionen(ver, groesse) {
  if (ver === 1) return []
  const anzahl = Math.floor(ver / 7) + 2
  const schritt = Math.ceil((ver * 4 + 4) / (anzahl * 2 - 2)) * 2
  const erg = [6]
  for (let pos = groesse - 7; erg.length < anzahl; pos -= schritt) erg.splice(1, 0, pos)
  return erg
}

// --- Daten zu Codewoertern ----------------------------------------------
function utf8(text) {
  return Array.from(new TextEncoder().encode(String(text)))
}

function waehleVersion(bytes) {
  for (let v = 1; v <= MAX_VERSION; v++) {
    const zaehlBits = v <= 9 ? 8 : 16
    if (4 + zaehlBits + bytes.length * 8 <= datenWoerter(v) * 8) return v
  }
  throw new Error('Text zu lang fuer einen QR-Code (hoechstens 213 Zeichen)')
}

function codewoerter(bytes, ver) {
  const bits = []
  const schreibe = (wert, laenge) => { for (let i = laenge - 1; i >= 0; i--) bits.push((wert >>> i) & 1) }
  schreibe(0b0100, 4)                              // Byte-Modus
  schreibe(bytes.length, ver <= 9 ? 8 : 16)
  bytes.forEach(b => schreibe(b, 8))
  const kapazitaet = datenWoerter(ver) * 8
  schreibe(0, Math.min(4, kapazitaet - bits.length))    // Abschluss
  schreibe(0, (8 - bits.length % 8) % 8)                // auf volle Bytes
  for (let fuell = 0xEC; bits.length < kapazitaet; fuell ^= 0xEC ^ 0x11) schreibe(fuell, 8)

  const daten = []
  for (let i = 0; i < bits.length; i += 8) daten.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0))

  // In Bloecke teilen, Fehlerkorrektur anhaengen, verschraenken.
  const anzahl = BLOECKE[ver]
  const eccLaenge = ECC_PRO_BLOCK[ver]
  const roh = Math.floor(rohModule(ver) / 8)
  const kurze = anzahl - roh % anzahl
  const kurzLaenge = Math.floor(roh / anzahl)
  const teiler = rsTeiler(eccLaenge)
  const bloecke = []
  for (let i = 0, k = 0; i < anzahl; i++) {
    const teil = daten.slice(k, k + kurzLaenge - eccLaenge + (i < kurze ? 0 : 1))
    k += teil.length
    const ecc = rsRest(teil, teiler)
    if (i < kurze) teil.push(0)                    // Platzhalter, wird uebersprungen
    bloecke.push(teil.concat(ecc))
  }
  const erg = []
  for (let i = 0; i < bloecke[0].length; i++) {
    bloecke.forEach((b, j) => {
      if (i !== kurzLaenge - eccLaenge || j >= kurze) erg.push(b[i])
    })
  }
  return erg
}

// --- Das Raster ---------------------------------------------------------
function neuesRaster(groesse) {
  return {
    groesse,
    dunkel: Array.from({ length: groesse }, () => new Array(groesse).fill(false)),
    fest: Array.from({ length: groesse }, () => new Array(groesse).fill(false)),
  }
}

function setze(r, x, y, dunkel) {
  r.dunkel[y][x] = dunkel
  r.fest[y][x] = true
}

function formatBits(maske) {
  const daten = (FORMAT_M << 3) | maske
  let rest = daten
  for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >>> 9) * 0x537)
  return ((daten << 10) | rest) ^ 0x5412
}

function zeichneFormat(r, maske) {
  const bits = formatBits(maske)
  const bit = i => ((bits >>> i) & 1) !== 0
  const g = r.groesse
  for (let i = 0; i <= 5; i++) setze(r, 8, i, bit(i))
  setze(r, 8, 7, bit(6))
  setze(r, 8, 8, bit(7))
  setze(r, 7, 8, bit(8))
  for (let i = 9; i < 15; i++) setze(r, 14 - i, 8, bit(i))
  for (let i = 0; i < 8; i++) setze(r, g - 1 - i, 8, bit(i))
  for (let i = 8; i < 15; i++) setze(r, 8, g - 15 + i, bit(i))
  setze(r, 8, g - 8, true)                         // das immer dunkle Modul
}

function zeichneFunktionsmuster(r, ver) {
  const g = r.groesse
  for (let i = 0; i < g; i++) {                    // Taktlinien
    setze(r, 6, i, i % 2 === 0)
    setze(r, i, 6, i % 2 === 0)
  }
  for (const [cx, cy] of [[3, 3], [g - 4, 3], [3, g - 4]]) {   // Suchmuster
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx, y = cy + dy
        if (x < 0 || y < 0 || x >= g || y >= g) continue
        const abstand = Math.max(Math.abs(dx), Math.abs(dy))
        setze(r, x, y, abstand !== 2 && abstand !== 4)
      }
    }
  }
  const pos = ausrichtungsPositionen(ver, g)
  pos.forEach((y, i) => pos.forEach((x, j) => {
    const ecke = (i === 0 && j === 0) || (i === 0 && j === pos.length - 1) || (i === pos.length - 1 && j === 0)
    if (ecke) return
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) setze(r, x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)
    }
  }))
  zeichneFormat(r, 0)                              // Platz reservieren, Wert kommt spaeter
  if (ver >= 7) {                                  // Versionsfeld
    let rest = ver
    for (let i = 0; i < 12; i++) rest = (rest << 1) ^ ((rest >>> 11) * 0x1F25)
    const bits = (ver << 12) | rest
    for (let i = 0; i < 18; i++) {
      const b = ((bits >>> i) & 1) !== 0
      const a = g - 11 + i % 3, c = Math.floor(i / 3)
      setze(r, a, c, b)
      setze(r, c, a, b)
    }
  }
}

function zeichneDaten(r, woerter) {
  const g = r.groesse
  let i = 0
  for (let rechts = g - 1; rechts >= 1; rechts -= 2) {
    if (rechts === 6) rechts = 5                   // die senkrechte Taktlinie auslassen
    for (let senk = 0; senk < g; senk++) {
      for (let j = 0; j < 2; j++) {
        const x = rechts - j
        const aufwaerts = ((rechts + 1) & 2) === 0
        const y = aufwaerts ? g - 1 - senk : senk
        if (!r.fest[y][x] && i < woerter.length * 8) {
          r.dunkel[y][x] = ((woerter[i >>> 3] >>> (7 - (i & 7))) & 1) !== 0
          i++
        }
      }
    }
  }
}

export const MASKEN = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
  (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0,
  (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0,
]

function maskiere(r, maske) {
  const f = MASKEN[maske]
  for (let y = 0; y < r.groesse; y++) {
    for (let x = 0; x < r.groesse; x++) {
      if (!r.fest[y][x] && f(x, y)) r.dunkel[y][x] = !r.dunkel[y][x]
    }
  }
}

// Strafpunkte nach Abschnitt 7.8.3 der Norm: lange Reihen gleicher Farbe,
// 2x2-Bloecke, Muster, die wie ein Suchmuster aussehen, Ungleichgewicht.
// Die Maske mit den wenigsten Punkten liest sich am zuverlaessigsten.
function strafpunkte(r) {
  const g = r.groesse
  const d = r.dunkel
  let punkte = 0
  const zeile = (y, x) => d[y][x]
  const spalte = (x, y) => d[y][x]
  for (const lies of [zeile, spalte]) {
    for (let a = 0; a < g; a++) {
      let lauf = 1
      for (let b = 1; b < g; b++) {
        if (lies(a, b) === lies(a, b - 1)) {
          lauf++
          if (lauf === 5) punkte += 3
          else if (lauf > 5) punkte++
        } else lauf = 1
      }
      // 1:1:3:1:1 mit vier hellen Modulen davor oder dahinter
      for (let b = -4; b + 10 < g; b++) {
        const m = k => (k < 0 || k >= g) ? false : lies(a, k)
        const muster = [true, false, true, true, true, false, true]
        const passt = muster.every((v, k) => m(b + 4 + k) === v)
        if (!passt) continue
        const davor = [0, 1, 2, 3].every(k => !m(b + k))
        const danach = [0, 1, 2, 3].every(k => !m(b + 11 + k))
        if (davor || danach) punkte += 40
      }
    }
  }
  for (let y = 0; y < g - 1; y++) {
    for (let x = 0; x < g - 1; x++) {
      const c = d[y][x]
      if (c === d[y][x + 1] && c === d[y + 1][x] && c === d[y + 1][x + 1]) punkte += 3
    }
  }
  const dunkel = d.reduce((n, z) => n + z.filter(Boolean).length, 0)
  const gesamt = g * g
  const k = Math.ceil(Math.abs(dunkel * 20 - gesamt * 10) / gesamt) - 1
  punkte += Math.max(0, k) * 10
  return punkte
}

// Die Hauptfunktion: Text rein, Raster aus true (dunkel) / false (hell).
// `maske` nur fuer Tests: erzwingt eine der acht Masken statt der besten.
export function qrRaster(text, { maske: feste = null } = {}) {
  const bytes = utf8(text)
  const ver = waehleVersion(bytes)
  const groesse = ver * 4 + 17
  const woerter = codewoerter(bytes, ver)

  let bestes = null
  for (let maske = 0; maske < 8; maske++) {
    if (feste != null && maske !== feste) continue
    const r = neuesRaster(groesse)
    zeichneFunktionsmuster(r, ver)
    zeichneDaten(r, woerter)
    maskiere(r, maske)
    zeichneFormat(r, maske)
    const p = strafpunkte(r)
    if (!bestes || p < bestes.punkte) bestes = { punkte: p, raster: r.dunkel, maske, version: ver }
  }
  return { module: bestes.raster, version: bestes.version, maske: bestes.maske }
}

// Als SVG: ein einziger Pfad, scharf in jeder Groesse und beim Drucken.
// `rand` ist die Ruhezone in Modulen; die Norm verlangt mindestens 4.
export function qrSvg(text, { rand = 4, titel = '' } = {}) {
  const { module } = qrRaster(text)
  const g = module.length
  const voll = g + rand * 2
  let pfad = ''
  module.forEach((zeile, y) => zeile.forEach((dunkel, x) => {
    if (dunkel) pfad += `M${x + rand},${y + rand}h1v1h-1z`
  }))
  const t = titel ? `<title>${String(titel).replace(/[<>&"]/g, '')}</title>` : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${voll} ${voll}" shape-rendering="crispEdges" role="img"${titel ? '' : ' aria-hidden="true"'}>${t}<rect width="100%" height="100%" fill="#fff"/><path d="${pfad}" fill="#000"/></svg>`
}
