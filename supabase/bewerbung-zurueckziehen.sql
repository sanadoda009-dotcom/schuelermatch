-- Bewerbung zurueckziehen (2.12.2026)
--
-- VORHER: Wer sich beworben hatte, kam nicht mehr zurueck. Hatte ein
-- Schueler inzwischen etwas anderes gefunden - oder merkte er nach der
-- Zusage, dass es doch nicht passt -, konnte er es der Firma nicht sagen:
-- Er hat ihre Kontaktdaten nicht, die Firma meldet sich bei IHM. Die Firma
-- rief dann jemanden an, der laengst abgesagt hatte.
--
-- JETZT:
--   * Neuer Status `zurueckgezogen`. Zurueckziehen darf NUR der Schueler
--     selbst, und nur solange die Bewerbung offen oder angenommen ist -
--     nach einer Absage gibt es nichts mehr zurueckzuziehen.
--   * Es geht nur ueber die Funktion `bewerbung_zurueckziehen(id)`
--     (wie geburtsdatum_setzen). Eine UPDATE-Regel fuer Schueler gibt
--     es weiter nicht; sonst koennten sie ihr Anschreiben nachtraeglich
--     aendern.
--   * Der Schutz-Trigger macht den Status endgueltig: Eine zurueckgezogene
--     Bewerbung kann auch die Firma nicht mehr annehmen oder ablehnen. Und
--     die Firma kann umgekehrt nichts "zurueckziehen" - das waere eine
--     Absage ohne Absage-Mail.
--   * Die Rueckrufnummer wird dabei geloescht, und das Zeugnis kann die
--     Firma nicht mehr oeffnen. Den NAMEN sieht sie weiter - sonst wuesste
--     sie bei einer Zusage nicht, wer abgesagt hat.
--   * Bewusst endgueltig: Ein Schueler kann sich auf dieselbe Anzeige
--     nicht noch einmal bewerben (Eindeutigkeit job_id + schueler_id).
--     Das steht vor dem zweiten Klick da.
--
-- Mail: mail-ereignis schreibt der Firma nur, wenn eine ZUSAGE
-- zurueckgezogen wird - dann plant sie vielleicht schon mit dem Schueler.
-- Eine offene Bewerbung verschwindet einfach aus "Offen".

-- 1) Status und Zeitpunkt ------------------------------------------------
alter table public.bewerbungen
  add column if not exists zurueckgezogen_am timestamptz;

alter table public.bewerbungen
  drop constraint if exists bewerbungen_status_check;
alter table public.bewerbungen
  add constraint bewerbungen_status_check
  check (status is null or status in ('ausstehend', 'angenommen', 'abgelehnt', 'zurueckgezogen'));

-- 2) Schutz-Trigger: volle Fassung --------------------------------------
-- Vorgaenger: bewerbung-inhalt-schuetzen.sql / bewerbung-erinnerung.sql
-- (live ausgelesen am 2.12.2026). Neu ist nur der Block "2.12.2026".
create or replace function public.schuetze_bewerbung_felder()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if auth.uid() is null then return new; end if;
  new.id                   := old.id;
  new.job_id               := old.job_id;
  new.schueler_id          := old.schueler_id;
  new.motivationsschreiben := old.motivationsschreiben;
  new.zeugnis_url          := old.zeugnis_url;
  new.lebenslauf_url       := old.lebenslauf_url;
  new.erstellt_am          := old.erstellt_am;
  new.job_titel            := old.job_titel;
  new.angesehen_am         := coalesce(old.angesehen_am, new.angesehen_am);
  new.telefon              := old.telefon;
  new.erinnert_am          := old.erinnert_am;
  -- 2.12.2026: Zurueckgezogen ist endgueltig, und zurueckziehen darf nur
  -- der Schueler selbst (ueber bewerbung_zurueckziehen).
  new.zurueckgezogen_am    := old.zurueckgezogen_am;
  if old.status = 'zurueckgezogen' then
    new.status         := old.status;
    new.entschieden_am := old.entschieden_am;
    new.absage_grund   := old.absage_grund;
  elsif new.status = 'zurueckgezogen' then
    if auth.uid() = old.schueler_id
       and coalesce(old.status, 'ausstehend') in ('ausstehend', 'angenommen') then
      new.zurueckgezogen_am := now();
      new.telefon           := null;
    else
      new.status := old.status;
    end if;
  end if;
  return new;
end $function$;

-- 3) Zurueckziehen -------------------------------------------------------
create or replace function public.bewerbung_zurueckziehen(p_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_b record;
begin
  if auth.uid() is null then
    raise exception 'Bitte melde dich an.' using errcode = '42501';
  end if;
  select id, schueler_id, job_id, status into v_b
    from public.bewerbungen where id = p_id for update;
  if not found or v_b.schueler_id <> auth.uid() then
    raise exception 'Diese Bewerbung gibt es nicht.' using errcode = '42501';
  end if;
  if v_b.status = 'zurueckgezogen' then
    return;
  end if;
  if v_b.status = 'abgelehnt' then
    raise exception 'Die Firma hat schon abgesagt – da gibt es nichts mehr zurückzuziehen.' using errcode = '22023';
  end if;
  if v_b.job_id is null then
    raise exception 'Die Anzeige gibt es nicht mehr – die Firma sieht deine Bewerbung ohnehin nicht mehr.' using errcode = '22023';
  end if;
  update public.bewerbungen set status = 'zurueckgezogen' where id = p_id;
end $$;

revoke all on function public.bewerbung_zurueckziehen(uuid) from public, anon;
grant execute on function public.bewerbung_zurueckziehen(uuid) to authenticated;

-- 4) Zeugnis nicht mehr fuer die Firma ------------------------------------
-- Wie bisher (rls-stand.sql), nur ohne zurueckgezogene Bewerbungen.
drop policy if exists "Firma sieht Zeugnis von Bewerbern" on storage.objects;
create policy "Firma sieht Zeugnis von Bewerbern" on storage.objects
  for select using (
    bucket_id = 'zeugnisse' and exists (
      select 1 from public.bewerbungen b
      join public.jobs j on j.id = b.job_id
      where b.schueler_id::text = (storage.foldername(objects.name))[1]
        and b.job_id::text = (storage.foldername(objects.name))[2]
        and j.firma_id = auth.uid()
        and b.status is distinct from 'zurueckgezogen'));

-- NACHHER PRUEFEN:
--   select pg_get_constraintdef(oid) from pg_constraint
--    where conname = 'bewerbungen_status_check';            -- vier Werte
--   select proname from pg_proc where proname = 'bewerbung_zurueckziehen';
