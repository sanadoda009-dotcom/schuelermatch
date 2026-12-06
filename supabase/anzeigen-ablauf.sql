-- Anzeigen laufen nach 60 Tagen ab (2.12.2026)
--
-- WARUM
-- Eine Firma stellt im Maerz "Eisverkauf" ein, findet jemanden und
-- vergisst die Anzeige. Im Juli bewerben sich darauf noch zwanzig
-- Schueler - und hoeren nie etwas. Die Seite wirkt voll, ist aber voller
-- vergebener Jobs. Das kostet Vertrauen bei genau denen, um die es geht.
--
-- WIE
-- `bestaetigt_am` sagt, wann die Firma zuletzt "der Job ist noch frei"
-- gesagt hat. Nach 60 Tagen ohne Bestaetigung sehen Schueler die Anzeige
-- nicht mehr - das regelt die Lese-Regel selbst, also ueberall gleich
-- (Jobboerse, Firmenseite, Merkliste, Job-Finder). Die Firma sieht sie
-- weiter in "Meine Anzeigen", mit dem Knopf "Noch aktuell - 60 Tage
-- verlaengern" (js/job-ablauf.js, js/dashboard-firma.js).
--
-- Bestaetigt wird durch:
--   - Anlegen der Anzeige,
--   - den Knopf "verlaengern" (schreibt bestaetigt_am),
--   - Speichern nach dem Bearbeiten (schickt bestaetigt_am mit),
--   - Wieder-Aktivieren einer pausierten Anzeige.
--
-- Die Datenbank setzt dabei IMMER selbst "jetzt": Eine Firma kann sich
-- kein Datum in der Zukunft eintragen und so den Ablauf umgehen.
--
-- Bestehende Anzeigen bekommen beim Einspielen "jetzt" - es verschwindet
-- also nichts von heute auf morgen.

alter table public.jobs add column if not exists bestaetigt_am timestamptz not null default now();
create index if not exists jobs_bestaetigt_am_idx on public.jobs (bestaetigt_am);

create or replace function public.job_bestaetigung_setzen()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.bestaetigt_am := now();
    return new;
  end if;
  -- SQL-Editor und Edge Functions (auth.uid() ist NULL) duerfen frei setzen.
  if auth.uid() is null then return new; end if;
  if new.bestaetigt_am is distinct from old.bestaetigt_am
     or (new.aktiv is true and old.aktiv is not true) then
    new.bestaetigt_am := now();
  end if;
  return new;
end $$;

-- Supabase gibt anon/authenticated eigene Rechte - "from public" allein
-- reicht nicht (Advisor 6.12.2026). Als Trigger laeuft sie trotzdem.
revoke execute on function public.job_bestaetigung_setzen() from public, anon, authenticated;

drop trigger if exists trg_job_bestaetigung on public.jobs;
create trigger trg_job_bestaetigung
  before insert or update on public.jobs
  for each row execute function public.job_bestaetigung_setzen();

-- Die oeffentliche Lese-Regel bekommt die 60 Tage dazu. Die Regeln
-- "Firma liest eigene Jobs" und "Admin liest alle Jobs" bleiben, wie
-- sie sind - Firma und Admin sehen abgelaufene Anzeigen weiter.
drop policy if exists "Jobs öffentlich lesen" on public.jobs;
create policy "Jobs öffentlich lesen" on public.jobs
  for select
  using (aktiv = true and firma_freigegeben(firma_id) and bestaetigt_am > now() - interval '60 days');


-- ============================================================
-- PROBE NACH DEM ANWENDEN
--
--   select count(*) filter (where bestaetigt_am is null) from public.jobs;   -- 0
--   select qual from pg_policies where tablename = 'jobs' and policyname = 'Jobs öffentlich lesen';
--     -> enthaelt "60 days"
-- ============================================================
