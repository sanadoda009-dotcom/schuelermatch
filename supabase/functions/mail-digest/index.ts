// Edge Function "mail-digest"
// Läuft einmal täglich (per Zeitplan) und schickt jeder Firma höchstens EINE Mail:
//   - neue Bewerbungen der letzten 24 Stunden (nur Firmen mit Einstellung "taeglich"),
//   - und seit 2.12.2026: Bewerbungen, die seit mehr als 5 Tagen unbeantwortet
//     sind (Firmen mit "taeglich" UND "sofort" - nicht bei "aus").
// So wird niemand mit Einzel-Mails zugespamt.
//
// Zeitplan einrichten: Supabase -> Edge Functions -> mail-digest -> Schedule
//   (z.B. Cron "0 17 * * *" = täglich 17:00 UTC)
//
// Secrets wie bei mail-ereignis (RESEND_API_KEY, MAIL_ABSENDER, SITE_URL).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const RESEND_KEY = Deno.env.get('RESEND_API_KEY')!
const ABSENDER = Deno.env.get('MAIL_ABSENDER') ?? 'SchülerMatch <onboarding@resend.dev>'
const SITE_URL = Deno.env.get('SITE_URL') ?? 'https://schuelermatch.de'

// Erinnerung an unbeantwortete Bewerbungen (2.12.2026, supabase/bewerbung-erinnerung.sql).
// Nichts frustriert Schueler mehr, als nie eine Antwort zu bekommen.
// Jede Bewerbung wird hoechstens EINMAL erinnert (`erinnert_am`).
// ERINNERUNG_AB: Bewerbungen von vor dem Start bleiben aussen vor - sonst
// bekaeme jede Firma am ersten Tag eine Mail ueber laengst Vergessenes.
const ERINNERN_NACH_TAGEN = 5
const ERINNERUNG_AB = '2026-12-02T00:00:00Z'

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
)

// HTML-Escaping. Job-Titel und Firmenname schreiben Arbeitgeber selbst;
// hier gehen sie nur an dieselbe Firma zurueck, der Schaden waere also
// begrenzt. Trotzdem am 26.8. nachgezogen: Die Schwester-Funktion
// mail-job-alarm schickt dieselbe Art Werte an SCHUELER, und zwei
// verschiedene Regeln fuer dasselbe Problem laden zu Fehlern ein.
function esc(s: unknown): string {
  return String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

// Ein-Klick-Abmeldung (2.12.2026, supabase/firma-mails-abmelden.sql).
// Vorher stand hier nur "im Firmenprofil umstellen" - dafuer muss man
// sich anmelden, und wer genervt ist, klickt lieber auf "Spam".
function rahmen(inhalt: string, abmeldeLink: string | null): string {
  const abmelden = abmeldeLink
    ? ` Keine Lust mehr auf diese Mails? <a href="${abmeldeLink}" style="color:#00795c">Mit einem Klick abbestellen</a> – ohne Anmeldung.`
    : ''
  return `<div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;color:#161a1f">
    <div style="height:4px;background-color:#00795c;background-image:linear-gradient(120deg,#00c896,#2b2f8f);border-radius:4px"></div>
    <div style="padding:24px 4px">${inhalt}</div>
    <p style="font-size:12px;color:#9aa0a8;border-top:1px solid #e7e3da;padding-top:14px">
      Tägliche Zusammenfassung von SchülerMatch. Im Firmenprofil kannst du auf „sofort" oder „aus" umstellen.${abmelden}
    </p>
  </div>`
}

// Holt fuer jede Firma ihre Abmelde-Kennung und legt fehlende an.
// Klappt das nicht, geht die Mail trotzdem raus - nur ohne Link.
async function abmeldeLinks(firmenIds: string[]): Promise<Map<string, string>> {
  const links = new Map<string, string>()
  if (!firmenIds.length) return links
  const { error: anlegen } = await supabase
    .from('firma_mail_token')
    .upsert(firmenIds.map(firma_id => ({ firma_id })), { onConflict: 'firma_id', ignoreDuplicates: true })
  if (anlegen) console.error('Abmelde-Kennung anlegen:', anlegen)
  const { data, error } = await supabase
    .from('firma_mail_token')
    .select('firma_id, token')
    .in('firma_id', firmenIds)
  if (error) console.error('Abmelde-Kennung lesen:', error)
  for (const z of data ?? []) links.set(z.firma_id, `${SITE_URL}/firma-mails-aus.html?token=${z.token}`)
  return links
}

async function sendeMail(an: string, betreff: string, inhalt: string, abmeldeLink: string | null): Promise<boolean> {
  if (!an) return false
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: ABSENDER, to: an, subject: betreff, html: rahmen(inhalt, abmeldeLink),
      // Mailprogramme zeigen damit oben einen eigenen "Abbestellen"-Knopf.
      ...(abmeldeLink ? { headers: { 'List-Unsubscribe': `<${abmeldeLink}>` } } : {}),
    }),
  })
  if (!res.ok) console.error('Resend-Fehler:', res.status, await res.text())
  return res.ok
}

type Eintrag = {
  name: string
  email: string
  neu: Map<string, number>        // Titel -> Anzahl, letzte 24 h
  wartend: Map<string, number>    // Titel -> Anzahl, seit > 5 Tagen offen
  wartendIds: string[]
}

const liste = (m: Map<string, number>) => [...m.entries()]
  .map(([titel, n]) => `<li><b>${n}</b> für „${esc(titel)}"</li>`).join('')
const summe = (m: Map<string, number>) => [...m.values()].reduce((a, n) => a + n, 0)

Deno.serve(async () => {
  const seit = new Date(Date.now() - 24 * 3600 * 1000).toISOString()
  const vorFuenfTagen = new Date(Date.now() - ERINNERN_NACH_TAGEN * 24 * 3600 * 1000).toISOString()
  const auswahl = 'id, erstellt_am, job:job_id(titel, firma:firma_id(id, name, email, benachrichtigung))'

  // Alle Bewerbungen der letzten 24h + zugehörige Firma. Eine schon wieder
  // zurueckgezogene ist keine "neue Bewerbung" mehr (6.12.2026).
  const { data: bewerbungen, error } = await supabase
    .from('bewerbungen').select(auswahl).gte('erstellt_am', seit)
    .or('status.is.null,status.neq.zurueckgezogen')
  if (error) {
    console.error(error)
    return new Response('lookup failed', { status: 500 })
  }

  // Unbeantwortet seit mehr als 5 Tagen, noch nie erinnert. Fehlt die Spalte
  // `erinnert_am` (SQL nicht eingespielt), laeuft die Sammelmail trotzdem.
  const { data: wartend, error: wartendFehler } = await supabase
    .from('bewerbungen').select(auswahl)
    .eq('status', 'ausstehend')
    .is('erinnert_am', null)
    .lt('erstellt_am', vorFuenfTagen)
    .gte('erstellt_am', ERINNERUNG_AB)
    .not('job_id', 'is', null)
  if (wartendFehler) console.error('Erinnerung:', wartendFehler)

  const proFirma = new Map<string, Eintrag>()
  const eintrag = (firma: { id: string; name: string; email: string }) => {
    if (!proFirma.has(firma.id)) {
      proFirma.set(firma.id, { name: firma.name, email: firma.email, neu: new Map(), wartend: new Map(), wartendIds: [] })
    }
    return proFirma.get(firma.id)!
  }

  for (const b of bewerbungen ?? []) {
    const firma = b.job?.firma
    // `benachrichtigung` darf NULL sein. Der Vorgabewert der Spalte ist
    // 'taeglich', und das Firmenprofil zeigt bei NULL auch "Einmal
    // taeglich gesammelt (empfohlen)" an (js/dashboard-firma.js).
    //
    // Ein harter Vergleich auf 'taeglich' hat NULL uebersprungen: Die
    // Firma sah im Profil "taeglich" und bekam NIE eine Mail - weder
    // sofort (mail-ereignis prueft auf 'sofort') noch gesammelt. Still
    // und deshalb schwer zu bemerken.
    if (!firma || !firma.email) continue
    const wie = firma.benachrichtigung ?? 'taeglich'
    if (wie !== 'taeglich') continue
    const e = eintrag(firma)
    const titel = b.job?.titel ?? 'Job'
    e.neu.set(titel, (e.neu.get(titel) ?? 0) + 1)
  }

  for (const b of wartend ?? []) {
    const firma = b.job?.firma
    if (!firma || !firma.email) continue
    // "aus" heisst: gar keine Mails. "sofort" bekommt die Erinnerung trotzdem -
    // die Sofort-Mail kam ja schon vor Tagen.
    if ((firma.benachrichtigung ?? 'taeglich') === 'aus') continue
    const e = eintrag(firma)
    const titel = b.job?.titel ?? 'Job'
    e.wartend.set(titel, (e.wartend.get(titel) ?? 0) + 1)
    e.wartendIds.push(b.id)
  }

  const links = await abmeldeLinks([...proFirma.keys()])
  const knopf = (text: string) => `<p><a href="${SITE_URL}/dashboard-firma.html?ansicht=bewerbungen"
         style="display:inline-block;background:#2b2f8f;color:#fff;padding:11px 20px;border-radius:10px;text-decoration:none">
         ${text}</a></p>`

  let gesendet = 0, erinnert = 0
  for (const [firmaId, firma] of proFirma) {
    const neu = summe(firma.neu)
    const warten = summe(firma.wartend)
    const teile: string[] = []
    if (neu) {
      teile.push(`<h2 style="font-family:sans-serif">Neue Bewerbungen bei dir</h2>
       <p>Hallo ${esc(firma.name || '')}, in den letzten 24 Stunden sind <b>${neu}</b> neue Bewerbung${neu === 1 ? '' : 'en'} eingegangen:</p>
       <ul>${liste(firma.neu)}</ul>`)
    }
    if (warten) {
      teile.push(`<h2 style="font-family:sans-serif">${warten === 1 ? 'Ein Schüler wartet' : `${warten} Schüler warten`} auf deine Antwort</h2>
       <p>${neu ? '' : `Hallo ${esc(firma.name || '')}, `}${warten === 1 ? 'diese Bewerbung ist' : 'diese Bewerbungen sind'} seit mehr als ${ERINNERN_NACH_TAGEN} Tagen offen:</p>
       <ul>${liste(firma.wartend)}</ul>
       <p>Eine kurze Absage ist besser als keine Antwort – sie dauert zehn Sekunden, und du kannst einen Grund mitschicken, der dem Schüler bei der nächsten Bewerbung hilft.</p>`)
    }
    if (!teile.length) continue
    const betreff = neu
      ? `${neu} neue Bewerbung${neu === 1 ? '' : 'en'} bei SchülerMatch`
      : `${warten === 1 ? 'Ein Schüler wartet' : `${warten} Schüler warten`} auf deine Antwort`
    const ok = await sendeMail(
      firma.email, betreff,
      teile.join('') + knopf(warten && !neu ? 'Bewerbungen beantworten' : 'Bewerbungen ansehen'),
      links.get(firmaId) ?? null,
    )
    if (!ok) continue
    gesendet++
    if (firma.wartendIds.length) {
      // Erst NACH dem Versand merken - sonst ginge eine Erinnerung verloren,
      // wenn Resend gerade klemmt.
      const { error: merken } = await supabase.from('bewerbungen')
        .update({ erinnert_am: new Date().toISOString() }).in('id', firma.wartendIds)
      if (merken) console.error('erinnert_am:', merken)
      else erinnert += firma.wartendIds.length
    }
  }

  return new Response(JSON.stringify({ firmen: proFirma.size, gesendet, erinnert }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
})
