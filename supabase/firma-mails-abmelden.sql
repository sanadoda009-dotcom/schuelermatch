-- Ein-Klick-Abmeldung fuer die Mails an Firmen (2.12.2026)
--
-- WARUM
-- Die Sammelmail ("3 neue Bewerbungen") und die Sofort-Mail ("Neue
-- Bewerbung fuer ...") sagten bisher nur: "Im Firmenprofil kannst du
-- umstellen". Dafuer muss man sich anmelden. Wer genervt ist, klickt
-- stattdessen auf "Spam" - und das schadet der Zustellung ALLER Mails von
-- SchuelerMatch, auch der an Schueler.
--
-- WIE
-- Wie beim Job-Alarm (job-alarm.sql): Jede Firma bekommt eine zufaellige
-- Kennung. Der Link in der Mail fuehrt zu firma-mails-aus.html?token=...,
-- die Seite ruft `firma_mails_abmelden(token)` auf, und die stellt
-- `profiles.benachrichtigung` auf 'aus' - dieselbe Einstellung wie
-- "Keine E-Mails" im Firmenprofil. Wieder einschalten geht dort.
--
-- Die Kennungen liegen in einer EIGENEN Tabelle, nicht in `profiles`:
-- Firmenprofile sind teilweise oeffentlich (firma-oeffentlich.sql), und
-- eine Spalte zu viel in einer Abfrage wuerde reichen, um jedem den
-- Abmelde-Schluessel jeder Firma zu zeigen. Diese Tabelle hat RLS an und
-- KEINE Regel - lesen kann sie nur die Edge Function.

create table if not exists public.firma_mail_token (
  firma_id     uuid primary key references public.profiles(id) on delete cascade,
  token        uuid not null default gen_random_uuid(),
  erstellt_am  timestamptz not null default now()
);

create unique index if not exists firma_mail_token_token_idx on public.firma_mail_token (token);

alter table public.firma_mail_token enable row level security;
revoke all on table public.firma_mail_token from anon, authenticated;


-- ------------------------------------------------------------
-- Abmelden per Kennung, ohne Anmeldung.
--
-- SECURITY DEFINER, weil der Aufrufer nicht angemeldet ist. Die Funktion
-- kann NUR die Mails abschalten - sie liest nichts aus und gibt nichts
-- zurueck. Auch bei einer unbekannten Kennung kommt "ok": Sonst liesse
-- sich durch Ausprobieren herausfinden, welche Kennungen echt sind.
--
-- auth.uid() ist hier NULL; der Schutz-Trigger auf `profiles`
-- (schutz-trigger.sql) laesst das durch. Geaendert wird ausschliesslich
-- `benachrichtigung`, und nur bei Firmen.
-- ------------------------------------------------------------
create or replace function public.firma_mails_abmelden(p_token uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.profiles p
     set benachrichtigung = 'aus'
    from public.firma_mail_token t
   where t.token = p_token
     and p.id = t.firma_id
     and p.role = 'firma';
$$;

revoke all on function public.firma_mails_abmelden(uuid) from public;
-- Bewusst fuer anon freigegeben: Der Link in der Mail muss ohne Anmeldung gehen.
grant execute on function public.firma_mails_abmelden(uuid) to anon, authenticated;


-- ============================================================
-- PROBE NACH DEM ANWENDEN
--
--   select relrowsecurity from pg_class where oid = 'public.firma_mail_token'::regclass;  -- true
--   select count(*) from pg_policies where tablename = 'firma_mail_token';                -- 0
--   select has_table_privilege('anon', 'public.firma_mail_token', 'select');              -- false
--   select has_function_privilege('anon', 'public.firma_mails_abmelden(uuid)', 'execute'); -- true
-- ============================================================
