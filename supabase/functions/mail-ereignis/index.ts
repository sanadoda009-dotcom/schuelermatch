// Edge Function "mail-ereignis"
// Wird von Datenbank-Webhooks aufgerufen:
//
// Tabelle "bewerbungen":
//   INSERT  -> neue Bewerbung: Mail an die Firma, ABER nur wenn Firma "sofort" gewählt hat
//              (bei "taeglich" übernimmt die Digest-Funktion, bei "aus" gar nichts)
//   UPDATE  -> Statuswechsel: Mail an den Schüler (Zusage/Absage)
//   UPDATE  -> Schüler zieht eine Zusage zurück: Mail an die Firma (außer "aus")
//
// Tabelle "profiles":
//   UPDATE  -> verifiziert wechselt false->true: Freischalt-Mail an den Schüler
//   UPDATE  -> firma_status wechselt ->freigegeben: Freischalt-Mail an die Firma
//
// SICHERHEIT (Security-Fix #2):
//   Diese Funktion ist über eine öffentliche URL erreichbar und `verify_jwt`
//   akzeptiert den (öffentlichen) anon-Key. Daher darf sie der eingehenden
//   Payload NICHT vertrauen. Empfänger-Adresse und Namen werden IMMER
//   autoritativ aus der Datenbank (Service-Role) nachgeladen; die Payload
//   liefert nur die betroffene id und den "vorher"-Zustand als Kante.
//   Zusätzlich werden alle nutzergelieferten Werte HTML-escaped, damit keine
//   HTML/Link-Injection in die E-Mail möglich ist.
//
// Nötige Secrets (Supabase -> Edge Functions -> Secrets):
//   RESEND_API_KEY   (von resend.com)
//   MAIL_ABSENDER    z.B. "SchülerMatch <no-reply@schuelermatch.de>"
//   SITE_URL         z.B. "https://schuelermatch.de"
// SUPABASE_URL und SUPABASE_SERVICE_ROLE_KEY stellt Supabase automatisch bereit.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const RESEND_KEY = Deno.env.get('RESEND_API_KEY')!
const ABSENDER = Deno.env.get('MAIL_ABSENDER') ?? 'SchülerMatch <onboarding@resend.dev>'
const SITE_URL = Deno.env.get('SITE_URL') ?? 'https://schuelermatch.de'

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
)

// HTML-Escaping gegen Injection in E-Mail-Inhalte.
function esc(s: unknown): string {
  return String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function vorname(name: unknown): string {
  return esc(String(name ?? '').split(' ')[0] || 'Hallo')
}

// abmeldeLink nur bei Mails an Firmen (2.12.2026,
// supabase/firma-mails-abmelden.sql): Sofort-Mail und zurueckgezogene
// Zusage. Die Mails an Schueler sind einmalige Ereignisse (Zusage,
// Absage, Freischaltung), keine Serie.
function rahmen(inhalt: string, abmeldeLink: string | null = null): string {
  const abmelden = abmeldeLink
    ? ` Keine Lust mehr auf diese Mails? <a href="${abmeldeLink}" style="color:#00795c">Mit einem Klick abbestellen</a> – ohne Anmeldung.`
    : ''
  return `<div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;color:#161a1f">
    <div style="height:4px;background-color:#00795c;background-image:linear-gradient(120deg,#00c896,#2b2f8f);border-radius:4px"></div>
    <div style="padding:24px 4px">${inhalt}</div>
    <p style="font-size:12px;color:#9aa0a8;border-top:1px solid #e7e3da;padding-top:14px">
      Du bekommst diese E-Mail von SchülerMatch. Einstellungen änderst du in deinem Dashboard.${abmelden}
    </p>
  </div>`
}

// Abmelde-Kennung der Firma holen, fehlende anlegen. Klappt das nicht,
// geht die Mail trotzdem raus - nur ohne Link.
async function abmeldeLink(firmaId: string | null | undefined): Promise<string | null> {
  if (!firmaId) return null
  const { error: anlegen } = await supabase
    .from('firma_mail_token')
    .upsert({ firma_id: firmaId }, { onConflict: 'firma_id', ignoreDuplicates: true })
  if (anlegen) console.error('Abmelde-Kennung anlegen:', anlegen)
  const { data, error } = await supabase
    .from('firma_mail_token')
    .select('token')
    .eq('firma_id', firmaId)
    .maybeSingle()
  if (error || !data?.token) {
    if (error) console.error('Abmelde-Kennung lesen:', error)
    return null
  }
  return `${SITE_URL}/firma-mails-aus.html?token=${data.token}`
}

async function sendeMail(an: string | null | undefined, betreff: string, inhalt: string, abmeldeLink: string | null = null): Promise<boolean> {
  if (!an) return false
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: ABSENDER, to: an, subject: betreff, html: rahmen(inhalt, abmeldeLink),
      ...(abmeldeLink ? { headers: { 'List-Unsubscribe': `<${abmeldeLink}>` } } : {}),
    }),
  })
  if (!res.ok) console.error('Resend-Fehler:', res.status, await res.text())
  return res.ok
}

Deno.serve(async (req) => {
  try {
    const payload = await req.json()

    // --- Profil-Aenderungen ---
    if (payload.table === 'profiles') {
      const id = payload.record?.id
      if (!id) return new Response('no id', { status: 200 })

      // Autoritative Daten aus der DB laden – NIEMALS der Payload vertrauen.
      const { data: p } = await supabase
        .from('profiles')
        .select('email, name, verifiziert, firma_status')
        .eq('id', id)
        .single()
      if (!p) return new Response('not found', { status: 200 })

      // Schüler wurde verifiziert (Kante aus old_record, Zustand aus DB)
      if (!payload.old_record?.verifiziert && p.verifiziert === true) {
        await sendeMail(
          p.email,
          'Du bist jetzt verifiziert! ✓',
          `<h2 style="font-family:sans-serif">Deine Verifizierung ist durch ✓</h2>
           <p>Hallo ${vorname(p.name)}, wir haben deine Unterlagen geprüft – du bist ab sofort
           als Schüler verifiziert.</p>
           <p>Das heißt: Du kannst dich auf alle Jobs bewerben, für die du alt genug bist.
           Arbeitgeber bekommen ausschließlich Bewerbungen von verifizierten
           Schülern zu sehen – deine zählt jetzt dazu.</p>
           <p>Übrigens: Dein hochgeladenes Dokument haben wir nach der Prüfung
           direkt wieder gelöscht.</p>
           <p><a href="${SITE_URL}/dashboard-schueler.html"
             style="display:inline-block;background-color:#00795c;background-image:linear-gradient(120deg,#00795c,#2b2f8f);color:#fff;padding:11px 20px;border-radius:10px;text-decoration:none">
             Jetzt Jobs entdecken</a></p>`,
        )
      }
      // Firma wurde freigegeben
      if (payload.old_record?.firma_status !== 'freigegeben' && p.firma_status === 'freigegeben') {
        await sendeMail(
          p.email,
          'Dein Konto ist freigeschaltet ✓',
          `<h2 style="font-family:sans-serif">Willkommen bei SchülerMatch ✓</h2>
           <p>Hallo ${esc(p.name)}, wir haben dein Konto geprüft und freigeschaltet.</p>
           <p>Deine Anzeigen sind ab sofort für Schüler sichtbar. Neue Jobs, die du postest,
           gehen künftig direkt online.</p>
           <p><a href="${SITE_URL}/dashboard-firma.html"
             style="display:inline-block;background-color:#00795c;background-image:linear-gradient(120deg,#00795c,#2b2f8f);color:#fff;padding:11px 20px;border-radius:10px;text-decoration:none">
             Zum Firmen-Dashboard</a></p>`,
        )
      }
      return new Response('ok', { status: 200 })
    }

    if (payload.table !== 'bewerbungen') return new Response('ignored', { status: 200 })

    const id = payload.record?.id
    if (!id) return new Response('no id', { status: 200 })

    // Bewerbung mit Job, Firma und Schüler nachladen (Service-Role liest alles)
    const { data: b, error } = await supabase
      .from('bewerbungen')
      // '*' statt fester Spalten (13.9.2026): So kommt `absage_grund` mit,
      // sobald supabase/bewerbung-stand.sql eingespielt ist – und eine
      // fehlende Spalte bricht die Abfrage nicht ab (dann gäbe es gar keine Mail).
      .select('*, job:job_id(titel, firma:firma_id(id, name, email, benachrichtigung)), schueler:schueler_id(name, email)')
      .eq('id', id)
      .single()
    if (error || !b) return new Response('lookup failed', { status: 200 })

    // Seit 20.10.2026 (bewerbung-bleibt.sql) kann die Anzeige geloescht sein;
    // dann steht ihr Titel noch als Kopie in `job_titel`.
    const jobTitel = esc(b.job?.titel ?? b.job_titel ?? 'einen Job')
    const firma = b.job?.firma
    const schueler = b.schueler

    if (payload.type === 'INSERT') {
      // Neue Bewerbung -> Firma nur benachrichtigen, wenn sie "sofort" will
      if (firma?.benachrichtigung === 'sofort') {
        await sendeMail(
          firma.email,
          `Neue Bewerbung für „${jobTitel}"`,
          `<h2 style="font-family:sans-serif">Neue Bewerbung 🎉</h2>
           <p><b>${esc(schueler?.name ?? 'Ein Schüler')}</b> hat sich auf deine Anzeige
           <b>„${jobTitel}"</b> beworben.</p>
           <p><a href="${SITE_URL}/dashboard-firma.html?ansicht=bewerbungen"
             style="display:inline-block;background:#2b2f8f;color:#fff;padding:11px 20px;border-radius:10px;text-decoration:none">
             Bewerbung ansehen</a></p>`,
          await abmeldeLink(firma.id),
        )
      }
    } else if (payload.type === 'UPDATE') {
      const alt = payload.old_record?.status
      const neu = b.status
      // 2.12.2026 (bewerbung-zurueckziehen.sql): Zieht ein Schueler eine
      // ZUSAGE zurueck, plant die Firma vielleicht schon mit ihm - sie
      // bekommt eine Mail, ausser sie hat Mails ganz ausgeschaltet. Eine
      // offene Bewerbung verschwindet nur still aus "Offen".
      if (alt === 'angenommen' && neu === 'zurueckgezogen') {
        if (firma?.email && firma.benachrichtigung !== 'aus') {
          await sendeMail(
            firma.email,
            `Zusage zurückgezogen: „${jobTitel}"`,
            `<h2 style="font-family:sans-serif">Eine Zusage wurde zurückgezogen</h2>
             <p><b>${esc(schueler?.name ?? 'Ein Schüler')}</b> hat die Bewerbung auf
             <b>„${jobTitel}"</b> zurückgezogen, obwohl du schon zugesagt hattest.
             Du musst dich nicht mehr melden.</p>
             <p>Hast du noch andere Bewerbungen auf die Anzeige? Dann lohnt sich ein Blick.</p>
             <p><a href="${SITE_URL}/dashboard-firma.html?ansicht=bewerbungen"
               style="display:inline-block;background:#2b2f8f;color:#fff;padding:11px 20px;border-radius:10px;text-decoration:none">
               Zu den Bewerbungen</a></p>`,
            await abmeldeLink(firma.id),
          )
        }
      } else if (alt !== neu && (neu === 'angenommen' || neu === 'abgelehnt')) {
        if (neu === 'angenommen') {
          await sendeMail(
            schueler?.email,
            `Gute Nachrichten zu „${jobTitel}"! 🎉`,
            `<h2 style="font-family:sans-serif">Du hast eine Zusage! 🎉</h2>
             <p>Hallo ${vorname(schueler?.name)}, <b>${esc(firma?.name ?? 'die Firma')}</b> hat deine Bewerbung
             für <b>„${jobTitel}"</b> angenommen.</p>
             <p>Die Firma meldet sich jetzt bei dir – ${b.telefon
               ? 'per Telefon unter der Nummer, die du bei der Bewerbung angegeben hast, oder per E-Mail.'
               : 'per E-Mail an diese Adresse.'}
             Sag deinen Eltern Bescheid, bevor du zusagst oder zu einem Treffen gehst.</p>
             <p><a href="${SITE_URL}/dashboard-schueler.html?ansicht=bewerbungen"
               style="display:inline-block;background-color:#00795c;background-image:linear-gradient(120deg,#00795c,#2b2f8f);color:#fff;padding:11px 20px;border-radius:10px;text-decoration:none">
               Zu deiner Bewerbung</a></p>`,
          )
        } else {
          await sendeMail(
            schueler?.email,
            `Deine Bewerbung für „${jobTitel}"`,
            `<h2 style="font-family:sans-serif">Diesmal hat es nicht geklappt</h2>
             <p>Hallo ${vorname(schueler?.name)}, danke für deine Bewerbung für <b>„${jobTitel}"</b>.
             Diesmal hat es nicht gepasst – das sagt nichts über dich aus.</p>
             ${b.absage_grund
               ? '<p>Die Firma hat dazu einen Grund angegeben. Du findest ihn in deinen Bewerbungen – er hilft dir bei der nächsten.</p>'
               : ''}
             <p>Bleib dran, dein nächster Job wartet schon!</p>
             <p><a href="${SITE_URL}/dashboard-schueler.html?ansicht=bewerbungen"
               style="display:inline-block;background:#2b2f8f;color:#fff;padding:11px 20px;border-radius:10px;text-decoration:none">
               Zu deinen Bewerbungen</a></p>`,
          )
        }
      }
    }

    return new Response('ok', { status: 200 })
  } catch (e) {
    console.error(e)
    return new Response('error', { status: 200 }) // 200 -> Webhook wiederholt nicht endlos
  }
})
