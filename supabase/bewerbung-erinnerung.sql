-- Erinnerung an unbeantwortete Bewerbungen (2.12.2026)
--
-- Liegt eine Bewerbung mehr als 5 Tage unbeantwortet, erinnert die
-- taegliche Sammelmail (supabase/functions/mail-digest) die Firma daran -
-- hoechstens EINMAL pro Bewerbung. Dafuer merkt sie sich hier, wann.
--
-- Bewerbungen von vor dem 2.12.2026 werden nie erinnert (ERINNERUNG_AB in
-- der Edge Function) - sonst kaeme am ersten Tag eine Mail ueber laengst
-- Vergessenes.

alter table public.bewerbungen add column if not exists erinnert_am timestamptz;

-- Die Abfrage der Sammelmail: offen, nie erinnert, aelter als 5 Tage.
create index if not exists bewerbungen_offen_erinnerung_idx
  on public.bewerbungen (erstellt_am)
  where status = 'ausstehend' and erinnert_am is null;

-- ------------------------------------------------------------
-- Schutz-Trigger: erinnert_am setzt NUR die Edge Function.
--
-- Koennte ein Nutzer die Spalte zuruecksetzen, loeste er damit erneut
-- Erinnerungs-Mails an die Firma aus. Neueste Fassung der Funktion - sie
-- ersetzt die aus chat-abschaffen.sql GANZ (alle alten Zeilen bleiben).
-- tests/spalten-schutz.spec.js zeigt auf diese Datei.
-- ------------------------------------------------------------
create or replace function public.schuetze_bewerbung_felder()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then return new; end if;
  new.id                   := old.id;
  new.job_id               := old.job_id;
  new.schueler_id          := old.schueler_id;
  new.motivationsschreiben := old.motivationsschreiben;
  new.zeugnis_url          := old.zeugnis_url;
  new.lebenslauf_url       := old.lebenslauf_url;
  new.erstellt_am          := old.erstellt_am;
  -- 20.10.2026
  new.job_titel            := old.job_titel;
  new.angesehen_am         := coalesce(old.angesehen_am, new.angesehen_am);
  -- 22.11.2026: Die Rueckrufnummer gehoert zur Bewerbung des Schuelers
  new.telefon              := old.telefon;
  -- 2.12.2026: Erinnerung - nur die Edge Function (ohne auth.uid())
  new.erinnert_am          := old.erinnert_am;
  return new;
end $$;

-- ============================================================
-- PROBE NACH DEM ANWENDEN
--
--   select count(*) from public.bewerbungen where erinnert_am is not null;   -- 0
-- ============================================================
