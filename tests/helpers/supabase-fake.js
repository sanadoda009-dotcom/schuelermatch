// In-Memory-Fake für Supabase (REST + Auth + Storage), damit die eingeloggten
// Bereiche (Dashboards) getestet werden können, OHNE die echte Produktions-DB
// anzufassen. Es entstehen keine echten Accounts, Bewerbungen oder Uploads.
//
// Der Fake emuliert genau so viel PostgREST, wie die App tatsächlich nutzt:
// Filter (eq/neq/in/is), .single(), Embeds (job:job_id(...) etc.), INSERT/
// UPDATE/DELETE, count/head sowie generische Auth- und Storage-Antworten.
const base = require('@playwright/test')
const { JOBS } = require('./fixtures')

const SUPABASE_REF = 'blufrvuskqiloslyxjkx'
const SUPABASE_HOST = `${SUPABASE_REF}.supabase.co`
const STORAGE_KEY = `sb-${SUPABASE_REF}-auth-token`

// Fremdschlüssel -> Zieltabelle (für Embed-Auflösung wie job:job_id(...))
const FK_ZIEL = {
  job_id: 'jobs',
  schueler_id: 'profiles',
  firma_id: 'profiles',
  bewerbung_id: 'bewerbungen',
  absender_id: 'profiles',
  melder_id: 'profiles',
  gemeldet_user_id: 'profiles',
}

// ---------- Test-Nutzer -----------------------------------------------------

const SCHUELER = {
  id: 'user-schueler-0000-0000-000000000001',
  email: 'schueler@test.de',
  name: 'Lena',
  role: 'schueler',
}
const FIRMA = {
  id: 'user-firma-0000-0000-0000-00000000f1',
  email: 'firma@test.de',
  name: 'Eiscafé Dolce',
  role: 'firma',
}

const ADMIN = {
  id: 'user-admin-0000-0000-0000-0000000000a1',
  email: 'admin@test.de',
  name: 'Admin Anna',
  role: 'schueler',
}

// Vollständige profiles-Zeile für einen Test-Nutzer.
function profilZeile(user, extra = {}) {
  const basis = user.role === 'firma'
    ? { firma_status: 'freigegeben', benachrichtigung: 'taeglich' }
    : { alter_jahre: 16, ort: 'München', schule: 'Gymnasium Nord', klasse: '10. Klasse', verifiziert: false, lebenslauf_bloecke: [] }
  return {
    id: user.id, role: user.role, name: user.name, email: user.email,
    foto_url: null, ist_admin: false, lat: null, lon: null, cv_design: null,
    ...basis, ...extra,
  }
}

// ---------- Standard-Datenbestand ------------------------------------------

function defaultDb(overrides = {}) {
  return {
    profiles: [profilZeile(SCHUELER), profilZeile(FIRMA)],
    jobs: JOBS.map(j => ({ ...j })),
    bewerbungen: [],
    gemerkte_jobs: [],
    nachrichten: [],
    bewertungen: [],
    meldungen: [],
    ...overrides,
  }
}

// ---------- PostgREST-Emulation --------------------------------------------

const RESERVIERT = new Set(['select', 'order', 'limit', 'offset', 'on_conflict'])

function passtFilter(row, key, ausdruck) {
  const punkt = ausdruck.indexOf('.')
  const op = ausdruck.slice(0, punkt)
  let val = ausdruck.slice(punkt + 1)
  const feld = row[key]
  switch (op) {
    case 'eq': return String(feld) === coerce(val)
    case 'neq': return String(feld) !== coerce(val)
    case 'gt': return Number(feld) > Number(val)
    case 'gte': return Number(feld) >= Number(val)
    case 'lt': return Number(feld) < Number(val)
    case 'lte': return Number(feld) <= Number(val)
    case 'is': return val === 'null' ? (feld == null) : String(feld) === val
    case 'in': {
      const liste = val.replace(/^\(|\)$/g, '').split(',').map(s => s.replace(/^"|"$/g, ''))
      return liste.map(String).includes(String(feld))
    }
    default: return true
  }
}
function coerce(val) {
  // eq.true / eq.false vergleichen wir als String gegen String(feld)
  return val.replace(/^"|"$/g, '')
}

// Select-String in Felder + Embeds zerlegen (kommasepariert, Klammern beachten)
function parseSelect(sel) {
  if (!sel || sel === '*') return { felder: ['*'], embeds: [] }
  const teile = []
  let tiefe = 0, akt = ''
  for (const ch of sel) {
    if (ch === '(') tiefe++
    if (ch === ')') tiefe--
    if (ch === ',' && tiefe === 0) { teile.push(akt); akt = '' } else akt += ch
  }
  if (akt) teile.push(akt)
  const embeds = []
  const felder = []
  teile.map(t => t.trim()).forEach(t => {
    const m = t.match(/^(\w+):(\w+)\((.*)\)$/s)
    if (m) embeds.push({ alias: m[1], fk: m[2], sub: m[3] })
    else felder.push(t)
  })
  return { felder, embeds }
}

// Embeds an eine Zeile hängen (rekursiv, für job:job_id(...) etc.)
function loeseEmbeds(row, embeds, db) {
  const kopie = { ...row }
  for (const e of embeds) {
    const zielTabelle = FK_ZIEL[e.fk]
    const zielRows = db[zielTabelle] || []
    const treffer = zielRows.find(r => String(r.id) === String(row[e.fk]))
    if (!treffer) { kopie[e.alias] = null; continue }
    const unter = parseSelect(e.sub)
    kopie[e.alias] = loeseEmbeds(treffer, unter.embeds, db)
  }
  return kopie
}

function sortiere(rows, orderParam) {
  if (!orderParam) return rows
  const [col, richtung] = orderParam.split('.')
  const desc = richtung === 'desc'
  return [...rows].sort((a, b) => {
    const va = a[col], vb = b[col]
    if (va === vb) return 0
    if (va == null) return 1
    if (vb == null) return -1
    return (va < vb ? -1 : 1) * (desc ? -1 : 1)
  })
}

function behandleRest(db, method, tabelle, url, headers, body) {
  const rows = db[tabelle] || (db[tabelle] = [])
  const params = url.searchParams
  const filter = []
  for (const [k, v] of params) {
    if (!RESERVIERT.has(k)) filter.push([k, v])
  }
  const gefiltert = () => rows.filter(r => filter.every(([k, v]) => passtFilter(r, k, v)))

  // count / head (z.B. zaehleUngelesen)
  const prefersCount = (headers['prefer'] || '').includes('count=')
  if (method === 'HEAD' || (method === 'GET' && prefersCount && headers['range-unit'])) {
    const n = gefiltert().length
    return { status: 200, headers: { 'content-range': `*/${n}` }, body: '' }
  }

  if (method === 'GET') {
    const { embeds } = parseSelect(params.get('select'))
    let ergebnis = sortiere(gefiltert(), params.get('order'))
    // limit/offset standen zwar in RESERVIERT (wurden also nicht als
    // Filter missverstanden), wurden aber nie angewendet – ein Test auf
    // `.limit(n)` waere hier stillschweigend gruen geworden, egal was der
    // Code macht. Gefunden am 1.9.2026 beim Test der Glocke.
    // Achtung: `Number(null)` ist 0. Erst auf "gar nicht da" pruefen,
    // sonst kuerzt ein fehlender limit-Parameter auf null Zeilen – und
    // genau das ist mir hier passiert (jedes Dashboard blieb leer).
    const rohOffset = params.get('offset')
    if (rohOffset !== null && Number(rohOffset) > 0) ergebnis = ergebnis.slice(Number(rohOffset))
    const rohLimit = params.get('limit')
    if (rohLimit !== null && Number.isFinite(Number(rohLimit))) {
      ergebnis = ergebnis.slice(0, Number(rohLimit))
    }
    ergebnis = ergebnis.map(r => loeseEmbeds(r, embeds, db))
    const einzeln = (headers['accept'] || '').includes('vnd.pgrst.object')
    if (einzeln) {
      if (!ergebnis.length) return { status: 406, body: JSON.stringify({ code: 'PGRST116', message: 'no rows' }) }
      return { status: 200, body: JSON.stringify(ergebnis[0]) }
    }
    return { status: 200, body: JSON.stringify(ergebnis) }
  }

  // PostgREST liefert ein OBJEKT statt einer Liste, wenn der Client
  // .single() oder .maybeSingle() benutzt (Accept: vnd.pgrst.object).
  // Das galt hier bisher nur fuer GET - nach einem insert/update kam
  // trotzdem eine Liste zurueck. Code, der `.insert(...).select().single()`
  // schreibt, bekam damit im Test ein Array und im Echtbetrieb ein Objekt;
  // ein Test konnte gruen sein, obwohl die Seite kaputt war.
  // (Gefunden am 26.8. beim Job-Alarm.)
  function einzelnWennGewuenscht(liste, status) {
    if (!(headers['accept'] || '').includes('vnd.pgrst.object')) {
      return { status, body: JSON.stringify(liste) }
    }
    if (!liste.length) return { status: 406, body: JSON.stringify({ code: 'PGRST116', message: 'no rows' }) }
    return { status, body: JSON.stringify(liste[0]) }
  }

  if (method === 'POST') {
    const eingaben = Array.isArray(body) ? body : [body]
    const neu = eingaben.map(e => ({ id: e.id || cryptoId(), erstellt_am: new Date().toISOString(), ...e }))
    rows.push(...neu)
    return einzelnWennGewuenscht(neu, 201)
  }

  if (method === 'PATCH') {
    const treffer = gefiltert()
    treffer.forEach(r => Object.assign(r, body))
    return einzelnWennGewuenscht(treffer, 200)
  }

  if (method === 'DELETE') {
    const behalten = rows.filter(r => !filter.every(([k, v]) => passtFilter(r, k, v)))
    db[tabelle] = behalten
    return { status: 204, body: '' }
  }

  return { status: 200, body: '[]' }
}

function cryptoId() {
  return 'gen-' + Math.random().toString(36).slice(2, 12)
}

// Bildet die aggregierende RPC `betreiber_statistik` auf der Fake-DB nach.
function statistikAus(db) {
  const p = db.profiles || [], j = db.jobs || [], b = db.bewerbungen || [], m = db.meldungen || []
  const schueler = p.filter(x => x.role === 'schueler')
  const firmen = p.filter(x => x.role === 'firma')

  const wochenStart = (iso) => {
    const d = new Date(iso || Date.now())
    const tag = (d.getUTCDay() + 6) % 7            // Montag = 0
    d.setUTCDate(d.getUTCDate() - tag)
    d.setUTCHours(0, 0, 0, 0)
    return d.toISOString().slice(0, 10)
  }
  const wochen = []
  const heute = new Date()
  for (let i = 7; i >= 0; i--) {
    const d = new Date(heute)
    d.setUTCDate(d.getUTCDate() - i * 7)
    const w = wochenStart(d.toISOString())
    wochen.push({
      woche: w,
      anmeldungen: p.filter(x => wochenStart(x.erstellt_am) === w).length,
      jobs: j.filter(x => wochenStart(x.erstellt_am) === w).length,
      bewerbungen: b.filter(x => wochenStart(x.erstellt_am) === w).length,
    })
  }

  return {
    gesamt: {
      schueler: schueler.length,
      schueler_verifiziert: schueler.filter(x => x.verifiziert).length,
      firmen: firmen.length,
      firmen_freigegeben: firmen.filter(x => x.firma_status === 'freigegeben').length,
      firmen_offen: firmen.filter(x => x.firma_status === 'neu').length,
      jobs: j.length,
      jobs_aktiv: j.filter(x => x.aktiv).length,
      bewerbungen: b.length,
      bewerbungen_angenommen: b.filter(x => x.status === 'angenommen').length,
      meldungen_offen: m.filter(x => x.status === 'offen').length,
    },
    wochen,
  }
}

// ---------- Route-Installer -------------------------------------------------

async function installFakeSupabase(context, db) {
  await context.route(`https://${SUPABASE_HOST}/**`, async route => {
    const req = route.request()
    const url = new URL(req.url())
    const pfad = url.pathname
    const headers = req.headers()
    let body = null
    try { body = req.postDataJSON() } catch {}

    // REST
    if (pfad.startsWith('/rest/v1/rpc/')) {
      const fn = pfad.split('/').pop()
      if (fn === 'betreiber_statistik') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(statistikAus(db)) })
      }
      // Geburtsdatum eintragen (2.12.2026, supabase/geburtsdatum.sql).
      // Nachgebildet wird nur, was die Seite braucht: Eintrag in
      // db.geburtsdaten, Alter im Profil, Antwort = Alter. Einen Fehler
      // erzwingt ein Test mit db.__rpcFehler = { geburtsdatum_setzen: {...} }.
      // Jeder Aufruf landet in db.__rpcAufrufe.
      if (fn === 'geburtsdatum_setzen') {
        ;(db.__rpcAufrufe || (db.__rpcAufrufe = [])).push({ fn, body })
        const fehler = db.__rpcFehler?.[fn]
        if (fehler) return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify(fehler) })
        const id = db.__auth?.user?.id || (db.profiles.find(p => p.role === 'schueler') || {}).id
        const [j, m, t] = String(body?.p_datum).split('-').map(Number)
        const heute = new Date()
        let alter = heute.getFullYear() - j
        if (heute.getMonth() + 1 < m || (heute.getMonth() + 1 === m && heute.getDate() < t)) alter--
        const liste = db.geburtsdaten || (db.geburtsdaten = [])
        const alt = liste.find(g => g.profil_id === id)
        if (alt) alt.geburtsdatum = body.p_datum
        else liste.push({ profil_id: id, geburtsdatum: body.p_datum })
        const p = db.profiles.find(x => x.id === id)
        if (p) p.alter_jahre = alter
        return route.fulfill({ status: 200, contentType: 'application/json', body: String(alter) })
      }
      // Bewerbung zurueckziehen (2.12.2026, supabase/bewerbung-zurueckziehen.sql).
      if (fn === 'bewerbung_zurueckziehen') {
        ;(db.__rpcAufrufe || (db.__rpcAufrufe = [])).push({ fn, body })
        const fehler = db.__rpcFehler?.[fn]
        if (fehler) return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify(fehler) })
        const b = (db.bewerbungen || []).find(x => x.id === body?.p_id)
        if (b) Object.assign(b, { status: 'zurueckgezogen', zurueckgezogen_am: new Date().toISOString(), telefon: null })
        return route.fulfill({ status: 204, body: '' })
      }
      // ist_admin -> false, alles andere (z.B. job_aufruf_zaehlen) -> ok
      const wert = fn === 'ist_admin' ? 'false' : 'null'
      return route.fulfill({ status: 200, contentType: 'application/json', body: wert })
    }
    if (pfad.startsWith('/rest/v1/')) {
      const tabelle = pfad.replace('/rest/v1/', '')
      const res = behandleRest(db, req.method(), tabelle, url, headers, body)
      return route.fulfill({
        status: res.status,
        contentType: 'application/json',
        headers: res.headers || {},
        body: res.body,
      })
    }

    // Zweiter Faktor (22.11.2026, js/admin-mfa.js). Der Zustand steht in
    // db.__auth: { user, factors, aufrufe }. Gueltiger Code ist 123456.
    if (pfad.startsWith('/auth/v1/')) {
      const auth = db.__auth || (db.__auth = { user: null, factors: [], aufrufe: [] })
      const json = (status, daten) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(daten) })
      const faktorPfad = pfad.match(/^\/auth\/v1\/factors(?:\/([^/]+))?(?:\/(challenge|verify))?$/)
      if (req.method() === 'GET' && pfad === '/auth/v1/user') {
        auth.aufrufe.push('user')
        return json(200, { ...authNutzer(auth.user), factors: auth.factors })
      }
      if (faktorPfad) {
        const [, id, schritt] = faktorPfad
        if (req.method() === 'POST' && !id) {
          auth.aufrufe.push('enroll')
          const neu = { id: 'faktor-' + (auth.factors.length + 1), friendly_name: body?.friendly_name,
            factor_type: 'totp', status: 'unverified', created_at: '2026-11-22T00:00:00Z', updated_at: '2026-11-22T00:00:00Z' }
          auth.factors.push(neu)
          return json(200, { id: neu.id, type: 'totp', friendly_name: neu.friendly_name,
            totp: { qr_code: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>', secret: 'TESTGEHEIMNIS', uri: 'otpauth://totp/test' } })
        }
        if (req.method() === 'DELETE' && id) {
          auth.aufrufe.push('unenroll:' + id)
          auth.factors = auth.factors.filter(f => f.id !== id)
          return json(200, { id })
        }
        if (req.method() === 'POST' && schritt === 'challenge') {
          auth.aufrufe.push('challenge:' + id)
          return json(200, { id: 'challenge-' + id, type: 'totp', expires_at: Math.floor(Date.now() / 1000) + 300 })
        }
        if (req.method() === 'POST' && schritt === 'verify') {
          auth.aufrufe.push('verify:' + id + ':' + body?.code)
          if (body?.code !== '123456') {
            return json(422, { code: 422, error_code: 'mfa_verification_failed', msg: 'Invalid TOTP code entered' })
          }
          auth.factors = auth.factors.map(f => f.id === id ? { ...f, status: 'verified' } : f)
          return json(200, { access_token: testJwt(auth.user, 'aal2'), refresh_token: 'test-refresh-token',
            token_type: 'bearer', expires_in: 3600 * 24 * 365, user: { ...authNutzer(auth.user), factors: auth.factors } })
        }
      }
    }

    // Auth: signOut/logout/refresh usw. -> harmlos bestätigen
    if (pfad.startsWith('/auth/v1/')) {
      return route.fulfill({ status: 204, contentType: 'application/json', body: '' })
    }

    // Storage: Uploads/Signierte URLs -> Erfolg vortäuschen (kein echter Upload)
    if (pfad.startsWith('/storage/v1/')) {
      if (pfad.includes('/object/sign/')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ signedURL: '/mock-signed-url' }) })
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ Key: 'mock/key' }) })
    }

    return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
  })
}

// Setzt eine gültige Supabase-Session in localStorage, BEVOR die Seite lädt.
// supabase.auth.getSession() liest diese und hält den Nutzer für eingeloggt.
function sessionInitScript({ key, user, ablaufTs, token, factors }) {
  const session = {
    access_token: token,
    refresh_token: 'test-refresh-token',
    token_type: 'bearer',
    expires_in: 3600 * 24 * 365,
    expires_at: ablaufTs,
    user: {
      id: user.id,
      aud: 'authenticated',
      role: 'authenticated',
      email: user.email,
      app_metadata: { provider: 'email', providers: ['email'] },
      user_metadata: { name: user.name, role: user.role },
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      factors,
    },
  }
  localStorage.setItem(key, JSON.stringify(session))
}

// Ein echt aufgebautes (aber unsigniertes) Anmelde-Token. supabase-js liest
// daraus die Anmeldestufe (`aal`) - mit einer beliebigen Zeichenkette wirft
// getAuthenticatorAssuranceLevel() einen Fehler (22.11.2026).
function testJwt(user, aal) {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url')
  return [b64({ alg: 'HS256', typ: 'JWT' }),
    b64({ sub: user?.id, role: 'authenticated', aal, exp: Math.floor(Date.now() / 1000) + 3600 * 24 * 365 }),
    'dGVzdA'].join('.')
}

function authNutzer(user) {
  return {
    id: user?.id, aud: 'authenticated', role: 'authenticated', email: user?.email,
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: { name: user?.name, role: user?.role },
    created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
  }
}

// ---------- Bausteine für die Specs ----------------------------------------

// Gate-Overlay überspringen (wie in der öffentlichen Basis).
async function bypassGate(context) {
  await context.addInitScript(() => {
    try { sessionStorage.setItem('sm-zugang-ok', '1') } catch {}
  })
}

// Nutzer eingeloggt machen (Session in localStorage vor dem ersten Paint).
// `auth.aal` / `auth.factors`: Anmeldestufe und zweite Faktoren. Ohne
// Angabe ist die Sitzung schon mit zweitem Faktor bestaetigt (aal2) - so
// bleibt fuer alle Tests ausser tests/admin-zwei-faktor.spec.js alles wie
// vorher.
async function seedSession(context, user, auth = {}) {
  const ablaufTs = Math.floor(Date.now() / 1000) + 3600 * 24 * 365
  const token = testJwt(user, auth.aal || 'aal2')
  await context.addInitScript(sessionInitScript, { key: STORAGE_KEY, user, ablaufTs, token, factors: auth.factors || [] })
}

// Open-Meteo-Geocoding (beim Job-Posten) abfangen -> feste Koordinate, hermetisch.
async function installGeocodeMock(context) {
  await context.route('https://geocoding-api.open-meteo.com/**', route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ results: [{ latitude: 48.137, longitude: 11.575 }] }) })
  )
}

// Externe Nicht-Kern-Ressourcen abklemmen: Google Fonts und die schweren
// PDF-Bibliotheken (jsPDF/pdf.js) werden in den Tests nicht gebraucht.
// Ohne das haengen die Dashboard-Tests unter Parallel-Last am CDN und die
// Module-Kette bricht gelegentlich ab -> init() laeuft nie, Karten fehlen.
async function blockiereSchwereCdns(context) {
  await context.route(/(fonts\.googleapis\.com|fonts\.gstatic\.com|cdnjs\.cloudflare\.com|\/assets\/fonts\/|\/js\/vendor\/(pdfjs|jspdf)-)/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }))
  // Seit 28.11.2026 liegen Schriften und PDF-Bibliotheken auf dem eigenen
  // Server - abgeklemmt wird weiter, damit die Tests sich verhalten wie vorher.
}

// supabase-js kommt von jsdelivr und wird von der App zwingend gebraucht -
// abklemmen geht also nicht. Stattdessen pro Worker-Prozess EINMAL holen und
// danach aus dem Speicher ausliefern. Ohne das haengt der Import unter
// Parallel-Last gelegentlich, init() laeuft nie und die Seite bleibt leer.
const cdnCache = new Map()
async function cacheJsdelivr(context) {
  await context.route(/cdn\.jsdelivr\.net/, async route => {
    const url = route.request().url()
    if (!cdnCache.has(url)) {
      try {
        const res = await route.fetch()
        const headers = { ...res.headers() }
        delete headers['content-encoding']   // Body ist bereits dekodiert
        delete headers['content-length']
        cdnCache.set(url, { status: res.status(), headers, body: await res.body() })
      } catch {
        return route.abort()
      }
    }
    const t = cdnCache.get(url)
    await route.fulfill({ status: t.status, headers: t.headers, body: t.body })
  })
}

// Komfort: Gate weg + Fake-DB + Geocode-Mock + optional eingeloggt. Vor page.goto() aufrufen.
async function setupDashboard(context, { db, user, auth } = {}) {
  const datenbank = db || defaultDb()
  datenbank.__auth = { user: user || null, factors: [...(auth?.factors || [])], aufrufe: [] }
  await bypassGate(context)
  if (user) await seedSession(context, user, auth)
  await installFakeSupabase(context, datenbank)
  await installGeocodeMock(context)
  await blockiereSchwereCdns(context)
  await cacheJsdelivr(context)
  return datenbank
}

// Wartet, bis das asynchrone init() der Seite durchgelaufen ist.
// Ohne das kann ein Klick ins Leere gehen: Sidebar- und Reiter-Handler werden
// erst NACH `requireAuth()` gesetzt - unter Parallel-Last dauert das laenger.
async function warteAufDashboard(page) {
  await base.expect(page.locator('#user-name')).not.toBeEmpty({ timeout: 30_000 })
}
async function warteAufAdmin(page) {
  await base.expect(page.locator('#admin-liste .skeleton-card')).toHaveCount(0, { timeout: 30_000 })
}

module.exports = {
  test: base.test, expect: base.expect,
  installFakeSupabase, bypassGate, seedSession, setupDashboard,
  warteAufDashboard, warteAufAdmin,
  defaultDb, profilZeile, SCHUELER, FIRMA, ADMIN, SUPABASE_REF,
}
