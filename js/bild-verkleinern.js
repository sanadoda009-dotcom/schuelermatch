// Fotos vor dem Hochladen verkleinern (28.11.2026)
//
// WARUM
// Ein Handyfoto hat heute 3-6 MB und 4000 Pixel Kantenlaenge. Gezeigt
// wird ein Profilfoto mit 120 Pixeln, ein Logo mit 64. Der Freitarif von
// Supabase hat 1 GB Speicher und 5 GB Datenverkehr im Monat - mit
// Originalfotos ist nach ein paar hundert Schuelern Schluss.
//
// Nebenbei: Beim Neuzeichnen fallen die EXIF-Daten weg. In Handyfotos
// steht oft, WO das Bild aufgenommen wurde. Bei Fotos von Minderjaehrigen
// soll das nicht auf einem Server liegen.
//
// WAS PASSIERT
// * JPG, PNG und WebP werden auf eine Hoechstkante gebracht und als JPG
//   gespeichert. Ausnahme Logos: PNG bleibt PNG (Transparenz).
// * GIF (Animation), PDF und alles andere bleibt, wie es ist.
// * Kann der Browser das Bild nicht lesen, geht das Original weiter -
//   die gewohnte Pruefung (js/dokument-pfad.js) entscheidet dann.
// * Weil vor der Groessenpruefung verkleinert wird, klappt jetzt auch das
//   6-MB-Foto vom Handy, das vorher mit "zu gross" abgewiesen wurde.

export const ZWECK = {
  foto:      { kante: 1200, qualitaet: 0.85 },   // Profilfoto, Bilder im Lebenslauf
  logo:      { kante: 512,  qualitaet: 0.9, pngBleibt: true },
  dokument:  { kante: 2200, qualitaet: 0.88 },   // Ausweis, Gewerbenachweis, Zeugnis: muss lesbar bleiben
}

const BEARBEITBAR = new Set(['image/jpeg', 'image/png', 'image/webp'])

async function ladeBild(datei) {
  if (typeof createImageBitmap === 'function') {
    // 'from-image': Hochkant-Fotos stehen danach richtig herum.
    try { return await createImageBitmap(datei, { imageOrientation: 'from-image' }) } catch { /* unten weiter */ }
  }
  const url = URL.createObjectURL(datei)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return img
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function verkleinereBild(datei, zweck = 'foto') {
  const regel = ZWECK[zweck] || ZWECK.foto
  const typ = String(datei?.type || '').toLowerCase()
  if (!datei || !BEARBEITBAR.has(typ)) return datei

  try {
    const bild = await ladeBild(datei)
    const b = bild.width, h = bild.height
    if (!b || !h) return datei
    const faktor = Math.min(1, regel.kante / Math.max(b, h))
    const breite = Math.max(1, Math.round(b * faktor))
    const hoehe = Math.max(1, Math.round(h * faktor))

    const alsPng = regel.pngBleibt && typ === 'image/png'
    const zielTyp = alsPng ? 'image/png' : 'image/jpeg'

    const canvas = document.createElement('canvas')
    canvas.width = breite
    canvas.height = hoehe
    const ctx = canvas.getContext('2d')
    if (!alsPng) {
      // JPG kennt keine Transparenz - sonst wuerden durchsichtige Stellen schwarz.
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, breite, hoehe)
    }
    ctx.drawImage(bild, 0, 0, breite, hoehe)
    bild.close?.()

    const blob = await new Promise(fertig => canvas.toBlob(fertig, zielTyp, regel.qualitaet))
    if (!blob) return datei
    // Ein kleines PNG-Logo, das schon passt, nicht unnoetig aufblaehen.
    if (alsPng && faktor === 1 && blob.size >= datei.size) return datei

    const name = String(datei.name || 'bild').replace(/\.[^.]*$/, '') + (alsPng ? '.png' : '.jpg')
    return new File([blob], name, { type: zielTyp, lastModified: Date.now() })
  } catch {
    return datei
  }
}
