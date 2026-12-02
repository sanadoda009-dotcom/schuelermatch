-- Geburtsdatum statt Alter (2.12.2026)
--
-- VORHER: Schueler gaben bei der Registrierung ihr ALTER an (13–20). Nach
-- der Verifizierung war es eingefroren (alter-nach-verifizierung-fest.sql)
-- - und blieb dann fuer immer gleich. Nach jedem Geburtstag haette der
-- Betreiber die Zahl von Hand aendern muessen. Und an genau dieser Zahl
-- haengt, worauf sich jemand bewerben darf (bewerben-nur-alt-genug.sql).
--
-- JETZT:
--   * Schueler geben ihr Geburtsdatum an. Es liegt in einer EIGENEN Tabelle
--     `geburtsdaten`: Lesen duerfen es nur der Schueler selbst und der
--     Betreiber. Firmen sehen weiterhin nur `profiles.alter_jahre` - sie
--     duerfen Bewerber-Profile lesen ("Firma sieht Profil von Bewerbern"),
--     eine neue Spalte dort waere also fuer jede Firma sichtbar gewesen.
--   * `profiles.alter_jahre` bleibt die Zahl, mit der alles rechnet
--     (Bewerben, Filter, Job-Alarm, Lebenslauf). Sie wird aus dem Datum
--     abgeleitet: beim Eintragen, bei jeder Profilaenderung (Schutz-Trigger)
--     und jede Nacht fuer alle, die Geburtstag hatten (cron).
--   * Nach der Verifizierung ist das Datum fest. Wer schon verifiziert ist
--     und noch kein Datum hat, darf es EINMAL eintragen - aber nur passend
--     zum geprueften Alter (oder ein Jahr aelter, falls seitdem Geburtstag
--     war). Sonst koennte sich ein 14-Jaehriger auf 18 setzen.
--
-- Korrektur durch den Betreiber im SQL-Editor:
--   select public.geburtsdatum_setzen('2010-03-12', '<profil-id>');

-- 1) Die Tabelle ---------------------------------------------------------
create table if not exists public.geburtsdaten (
  profil_id    uuid primary key references public.profiles(id) on delete cascade,
  geburtsdatum date not null,
  gesetzt_am   timestamptz not null default now()
);

alter table public.geburtsdaten enable row level security;
revoke all on public.geburtsdaten from anon, authenticated;
grant select on public.geburtsdaten to authenticated;

drop policy if exists "Eigenes Geburtsdatum lesen" on public.geburtsdaten;
create policy "Eigenes Geburtsdatum lesen" on public.geburtsdaten
  for select to authenticated using (profil_id = auth.uid());

drop policy if exists "Admin liest Geburtsdaten" on public.geburtsdaten;
create policy "Admin liest Geburtsdaten" on public.geburtsdaten
  for select to authenticated using (ist_admin());
-- Kein INSERT/UPDATE/DELETE: Geschrieben wird nur ueber
-- geburtsdatum_setzen() und handle_new_user(), geloescht mit dem Konto.

-- 2) Alter an einem Tag (deutsche Zeit) ----------------------------------
-- Cron laeuft in UTC. Um 23:10 UTC ist in Deutschland schon der naechste
-- Tag - mit current_date bekaeme ein Geburtstagskind sein neues Alter
-- einen Tag zu spaet.
create or replace function public.alter_am(
  p_datum date,
  p_heute date default (now() at time zone 'Europe/Berlin')::date)
returns int
language sql
stable
set search_path to 'public'
as $$
  select extract(year from age(p_heute, p_datum))::int
$$;

-- 3) Eintragen -----------------------------------------------------------
create or replace function public.geburtsdatum_setzen(p_datum date, p_profil uuid default null)
returns int
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  -- Ohne Anmeldung = SQL-Editor des Betreibers.
  v_betreiber boolean := auth.uid() is null or ist_admin();
  v_id        uuid := coalesce(p_profil, auth.uid());
  v_profil    record;
  v_alt       date;
  v_alter     int;
begin
  if v_id is null then
    raise exception 'Bitte melde dich an.' using errcode = '42501';
  end if;
  if v_id <> auth.uid() and not v_betreiber then
    raise exception 'Das darfst nur du selbst eintragen.' using errcode = '42501';
  end if;

  select id, role, verifiziert, alter_jahre into v_profil from public.profiles where id = v_id;
  if not found or v_profil.role <> 'schueler' then
    raise exception 'Ein Geburtsdatum gibt es nur bei Schülerkonten.' using errcode = '22023';
  end if;
  if p_datum is null then
    raise exception 'Bitte gib dein Geburtsdatum an.' using errcode = '22023';
  end if;

  v_alter := public.alter_am(p_datum);
  if p_datum > (now() at time zone 'Europe/Berlin')::date or v_alter < 13 then
    raise exception 'SchülerMatch ist ab 13 Jahren. Jünger darf man in Deutschland leider noch nicht arbeiten.' using errcode = '22023';
  end if;
  if v_alter > 20 then
    raise exception 'SchülerMatch ist für Schüler bis 20 Jahre.' using errcode = '22023';
  end if;

  if not v_betreiber and v_profil.verifiziert is true then
    select geburtsdatum into v_alt from public.geburtsdaten where profil_id = v_id;
    if v_alt is not null then
      if v_alt = p_datum then
        return public.alter_am(v_alt);
      end if;
      raise exception 'Dein Geburtsdatum haben wir bei der Verifizierung geprüft – es lässt sich nicht mehr ändern. Ist etwas falsch? Schreib uns.' using errcode = '42501';
    end if;
    if v_alter < v_profil.alter_jahre or v_alter > v_profil.alter_jahre + 1 then
      raise exception 'Das Datum passt nicht zu deinem geprüften Alter (% Jahre). Ist etwas falsch? Schreib uns.', v_profil.alter_jahre using errcode = '22023';
    end if;
  end if;

  insert into public.geburtsdaten (profil_id, geburtsdatum)
  values (v_id, p_datum)
  on conflict (profil_id) do update set geburtsdatum = excluded.geburtsdatum, gesetzt_am = now();

  -- Der Schutz-Trigger rechnet das Alter ohnehin aus dem Datum - hier
  -- trotzdem gesetzt, weil er fuer den Betreiber gar nicht greift.
  update public.profiles set alter_jahre = v_alter where id = v_id;
  return v_alter;
end $$;

revoke all on function public.geburtsdatum_setzen(date, uuid) from public, anon;
grant execute on function public.geburtsdatum_setzen(date, uuid) to authenticated;

-- 4) Registrierung -------------------------------------------------------
-- register.html schickt `geburtsdatum` (JJJJ-MM-TT) und - fuer aeltere,
-- noch zwischengespeicherte Seiten - weiterhin `alter_jahre`. Steht ein
-- gueltiges Datum da, gilt das daraus berechnete Alter, nicht die
-- mitgeschickte Zahl. Liegt es ausserhalb 13–20, lehnt chk_alter_jahre
-- die ganze Registrierung ab - wie bisher bei einem falschen Alter.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_role text;
  v_alter int;
  v_geb date;
begin
  -- Rolle absichern: nur 'schueler' oder 'firma', sonst 'schueler'
  v_role := lower(coalesce(new.raw_user_meta_data->>'role', 'schueler'));
  if v_role not in ('schueler', 'firma') then
    v_role := 'schueler';
  end if;

  -- Alter defensiv parsen (ungueltige Eingabe -> NULL statt Absturz)
  begin
    v_alter := nullif(new.raw_user_meta_data->>'alter_jahre', '')::int;
  exception when others then
    v_alter := null;
  end;

  -- 2.12.2026: Geburtsdatum
  if v_role = 'schueler' then
    begin
      v_geb := nullif(new.raw_user_meta_data->>'geburtsdatum', '')::date;
    exception when others then
      v_geb := null;
    end;
    if v_geb is not null then
      v_alter := public.alter_am(v_geb);
    end if;
  end if;

  insert into public.profiles (id, role, name, email, alter_jahre, ort)
  values (
    new.id,
    v_role,
    new.raw_user_meta_data->>'name',
    new.email,
    v_alter,
    new.raw_user_meta_data->>'ort'
  );

  if v_geb is not null then
    insert into public.geburtsdaten (profil_id, geburtsdatum) values (new.id, v_geb);
  end if;
  return new;
end;
$function$;

-- 5) Schutz-Trigger: das Alter folgt dem Datum ---------------------------
-- Volle Fassung (Vorgaenger: gewerbe-nachweis.sql). Neu ist nur der
-- Block "2.12.2026"; alles andere ist unveraendert.
create or replace function public.schuetze_profil_felder()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_geb date;
begin
  if auth.uid() is null or ist_admin() then
    return new;
  end if;
  new.ist_admin    := old.ist_admin;
  new.verifiziert  := old.verifiziert;
  new.firma_status := old.firma_status;
  new.role         := old.role;
  -- 4.9.2026: Die Adresse, an die `mail-ereignis` verschickt.
  new.email        := old.email;
  -- 2.12.2026: Gibt es ein Geburtsdatum, kommt das Alter IMMER daraus -
  -- eine von Hand geschickte Zahl wird ueberschrieben.
  select g.geburtsdatum into v_geb from public.geburtsdaten g where g.profil_id = old.id;
  if v_geb is not null then
    new.alter_jahre := least(20, public.alter_am(v_geb));
  -- 20.10.2026: Das geprueft Alter bleibt, was geprueft wurde.
  elsif old.verifiziert is true then
    new.alter_jahre := old.alter_jahre;
  end if;
  -- 20.10.2026: Der geprueft Firmenname bleibt, was geprueft wurde.
  if old.role = 'firma' and old.firma_status = 'freigegeben' then
    new.name := old.name;
  end if;
  -- 20.10.2026: Dokumente nur aus dem eigenen Ordner.
  if new.schuelerausweis_url is not null
     and split_part(new.schuelerausweis_url, '/', 1) <> new.id::text then
    new.schuelerausweis_url := old.schuelerausweis_url;
  end if;
  if new.schulbestaetigung_url is not null
     and split_part(new.schulbestaetigung_url, '/', 1) <> new.id::text then
    new.schulbestaetigung_url := old.schulbestaetigung_url;
  end if;
  -- 22.11.2026: Das Abzeichen vergibt nur der Betreiber, der Nachweis
  -- liegt nur im eigenen Ordner.
  new.gewerbe_geprueft := old.gewerbe_geprueft;
  if new.gewerbe_url is not null
     and split_part(new.gewerbe_url, '/', 1) <> new.id::text then
    new.gewerbe_url := old.gewerbe_url;
  end if;
  return new;
end $function$;

-- 6) Jede Nacht: Geburtstagskinder werden ein Jahr aelter ----------------
-- least(20, ...): chk_alter_jahre erlaubt hoechstens 20. Ohne die Kappe
-- liesse EIN 21. Geburtstag den ganzen Lauf scheitern.
create or replace function public.alter_nachtragen()
returns int
language sql
security definer
set search_path to 'public'
as $$
  with neu as (
    update public.profiles p
       set alter_jahre = least(20, public.alter_am(g.geburtsdatum))
      from public.geburtsdaten g
     where g.profil_id = p.id
       and p.alter_jahre is distinct from least(20, public.alter_am(g.geburtsdatum))
    returning 1
  )
  select count(*)::int from neu
$$;

revoke all on function public.alter_nachtragen() from public, anon, authenticated;

-- 23:10 UTC = 0:10 Uhr im Winter, 1:10 Uhr im Sommer - immer nach
-- Mitternacht in Deutschland.
select cron.schedule('alter-nachtragen-taeglich', '10 23 * * *', 'select public.alter_nachtragen()');
