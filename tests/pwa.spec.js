// SchülerMatch als App (PWA) - 2.12.2026
//
// Ohne App Store: Manifest + Service Worker machen die Seite installierbar
// (iPhone: Teilen -> "Zum Home-Bildschirm", Android: "App installieren").
//
// In ALLEN anderen Tests ist der Service Worker abgeschaltet
// (playwright.config.js, serviceWorkers: 'block'): Er stuende sonst
// zwischen Seite und page.route() und koennte Tests verfaelschen. Hier
// wird er ausdruecklich erlaubt.
const fs = require('fs')
const path = require('path')
const { test, expect } = require('./helpers/basis')

const WURZEL = path.join(__dirname, '..')
const lies = f => fs.readFileSync(path.join(WURZEL, f), 'utf8')
const AUSNAHMEN = new Set(['design-vorschau.html', 'test-pdf.html'])
const SEITEN = fs.readdirSync(WURZEL).filter(f => f.endsWith('.html') && !AUSNAHMEN.has(f))

function pngGroesse(datei) {
  const b = fs.readFileSync(path.join(WURZEL, datei))
  expect(b.subarray(1, 4).toString(), `${datei} ist kein PNG`).toBe('PNG')
  return [b.readUInt32BE(16), b.readUInt32BE(20)]
}

test.describe('das Manifest', () => {
  const m = JSON.parse(lies('manifest.webmanifest'))

  test('hat alles, was Chrome und Safari zum Installieren brauchen', () => {
    expect(m.name).toContain('SchülerMatch')
    expect(m.short_name.length, 'kurzer Name passt unter das Symbol').toBeLessThanOrEqual(12)
    expect(m.start_url).toBe('/')
    expect(m.scope).toBe('/')
    expect(m.display).toBe('standalone')
    expect(m.lang).toBe('de')
    expect(m.background_color).toMatch(/^#[0-9a-f]{6}$/i)
    expect(m.theme_color).toMatch(/^#[0-9a-f]{6}$/i)
  })

  test('die Symbole gibt es wirklich, in der angegebenen Größe', () => {
    const groessen = m.icons.map(i => i.sizes)
    expect(groessen).toContain('192x192')
    expect(groessen).toContain('512x512')
    expect(m.icons.some(i => (i.purpose || '').includes('maskable')), 'Android braucht ein maskierbares Symbol').toBe(true)
    for (const i of m.icons) {
      const [b, h] = pngGroesse(i.src.replace(/^\//, ''))
      expect(`${b}x${h}`, i.src).toBe(i.sizes)
    }
    expect(pngGroesse('assets/icons/apple-touch-icon.png')).toEqual([180, 180])
  })

  test('die Abkürzungen führen auf echte Seiten', () => {
    for (const s of m.shortcuts || []) {
      expect(fs.existsSync(path.join(WURZEL, s.url.replace(/^\//, '').split('?')[0])), s.url).toBe(true)
    }
  })
})

test('jede Seite verweist auf Manifest, iPhone-Symbol und js/pwa.js', () => {
  const fehlt = []
  for (const s of SEITEN) {
    const html = lies(s)
    for (const muster of [/<link rel="manifest" href="\/?manifest\.webmanifest">/, /<link rel="apple-touch-icon" href="\/?assets\/icons\/apple-touch-icon\.png">/, /<meta name="theme-color" content="#[0-9a-f]{6}">/i, /<script defer src="\/?js\/pwa\.js"><\/script>/]) {
      if (!muster.test(html)) fehlt.push(`${s}: ${muster.source.slice(0, 40)}`)
    }
  }
  expect(fehlt).toEqual([])
})

test.describe('der Service Worker', () => {
  const sw = lies('sw.js')
  const code = sw.replace(/^\s*\/\/.*$/gm, '')     // ohne Kommentare

  test('fasst keine fremden Server an und keine Daten', () => {
    // Supabase und Sentry laufen an ihm vorbei - Bewerbungen, Profile und
    // Jobs landen nie in seinem Speicher.
    expect(sw).toMatch(/if \(url\.origin !== self\.location\.origin\) return/)
    expect(sw).toMatch(/if \(anfrage\.method !== 'GET'\) return/)
    expect(code, 'im Code selbst kommt kein fremder Dienst vor').not.toMatch(/supabase|sentry/i)
  })

  test('liefert Seiten immer zuerst aus dem Netz', () => {
    // Sonst saehen Nutzer nach einem Update die alte Fassung.
    expect(sw).toMatch(/respondWith\(fetch\(anfrage\)\.catch/)
  })

  test('alles, was er vorab speichert, gibt es', () => {
    expect(code).toMatch(/const OFFLINE = '\/offline\.html'/)
    const vorab = code.match(/const VORAB = \[([\s\S]*?)\]/)[1]
    expect(vorab, 'die Offline-Seite wird vorab gespeichert').toMatch(/\bOFFLINE\b/)
    const liste = ['/offline.html', ...(vorab.match(/'([^']+)'/g) || []).map(s => s.slice(1, -1))]
    for (const d of liste.filter(d => d.startsWith('/'))) {
      expect(fs.existsSync(path.join(WURZEL, d.slice(1))), d).toBe(true)
    }
  })

  test('die Offline-Seite braucht kein Netz und kein Passwort', () => {
    const html = lies('offline.html')
    expect(html).not.toMatch(/js\/gate\.js/)
    expect(html).not.toMatch(/<script[^>]+type="module"/)
    expect(html).toMatch(/name="robots" content="noindex"/)
  })
})

test.describe('im Browser', () => {
  test.use({ serviceWorkers: 'allow' })

  test('ohne Internet kommt die Offline-Seite statt eines Browserfehlers', async ({ page, context }) => {
    await page.goto('/index.html')
    await page.evaluate(() => navigator.serviceWorker.ready)
    // Einmal neu laden, damit der Service Worker die Seite auch steuert.
    await page.reload()
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)

    await context.setOffline(true)
    await page.goto('/jobs.html').catch(() => {})
    await expect(page.locator('h1')).toHaveText('Gerade keine Verbindung')
    await expect(page.locator('.btn', { hasText: 'Nochmal versuchen' })).toBeVisible()
    await context.setOffline(false)
  })

  test('der eigene Knopf erscheint, wenn der Browser die Installation anbietet', async ({ page }) => {
    await page.goto('/app.html')
    const knopf = page.locator('#app-installieren')
    await expect(knopf).toBeHidden()

    // So meldet Chrome auf Android, dass die Seite installierbar ist.
    await page.evaluate(() => {
      const e = new Event('beforeinstallprompt', { cancelable: true })
      e.prompt = () => { window.__gefragt = true }
      e.userChoice = Promise.resolve({ outcome: 'accepted' })
      window.dispatchEvent(e)
    })
    await expect(knopf).toBeVisible()
    await knopf.click()
    expect(await page.evaluate(() => window.__gefragt)).toBe(true)
    await expect(page.locator('#app-titel')).toHaveText('Du nutzt SchülerMatch schon als App')
  })

  test('auf dem iPhone steht die iPhone-Anleitung zuerst', async ({ browser }) => {
    const ctx = await browser.newContext({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      baseURL: 'http://localhost:5500',
    })
    await ctx.addInitScript(() => { try { sessionStorage.setItem('sm-zugang-ok', '1') } catch {} })
    const page = await ctx.newPage()
    await page.goto('/app.html')
    const reihenfolge = await page.locator('main section[id^="anleitung-"]').evaluateAll(s => s.map(x => x.id))
    expect(reihenfolge).toEqual(['anleitung-iphone', 'anleitung-android'])
    await ctx.close()
  })

  test('auf Android steht die Android-Anleitung zuerst', async ({ page }) => {
    await page.goto('/app.html')
    const reihenfolge = await page.locator('main section[id^="anleitung-"]').evaluateAll(s => s.map(x => x.id))
    expect(reihenfolge).toEqual(['anleitung-android', 'anleitung-iphone'])
  })
})

test('die App-Seite steht in Fußzeile und Sitemap', async ({ page }) => {
  expect(lies('sitemap.xml')).toContain('https://schuelermatch.de/app.html')
  await page.goto('/index.html')
  await expect(page.locator('footer a[href="app.html"]')).toHaveCount(1)
})
