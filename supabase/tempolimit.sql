-- Tempolimit gegen Spam: Bewerbungen, Anzeigen, Meldungen (28.11.2026)
--
-- WARUM
-- Bisher konnte ein Konto ueber die API (mit dem oeffentlichen anon-Key)
-- in Sekunden tausende Zeilen anlegen. Bei Bewerbungen ist das doppelt
-- teuer: An jedem INSERT haengt `bewerbung_mail_insert` -> Resend. Der
-- Freitarif endet bei 100 Mails am Tag - ein einziger Spammer haette den
-- Versand fuer ALLE lahmgelegt, auch Zusagen und Bestaetigungsmails.
-- Doppelbewerbungen verhindert bewerbung-grenzen.sql schon; Bewerbungen
-- auf viele VERSCHIEDENE Anzeigen nicht.
--
-- WIE
-- Ein BEFORE-INSERT-Trigger zaehlt, wie viele Zeilen dasselbe Konto in der
-- letzten Stunde und den letzten 24 Stunden angelegt hat. Grenzen:
--
--   bewerbungen  15 / Stunde   40 / Tag    (schueler_id)
--   jobs         10 / Stunde   20 / Tag    (firma_id)
--   meldungen     5 / Stunde   20 / Tag    (melder_id)
--
-- Ein echter Schueler bewirbt sich vielleicht auf fuenf Jobs am Abend;
-- eine Firma stellt selten mehr als drei Anzeigen am Tag ein. Die Grenzen
-- liegen weit darueber und treffen nur Skripte.
--
-- EINZELHEITEN
-- * `erstellt_am` wird hier auf now() gesetzt. Sonst koennte man es beim
--   Einfuegen in die Vergangenheit legen und so am Zaehler vorbei.
-- * pg_advisory_xact_lock je Konto und Tabelle: Zehn gleichzeitige Anfragen
--   zaehlen sonst alle "0" und kommen gemeinsam durch.
-- * Ohne angemeldeten Nutzer (auth.uid() ist null: Edge Functions mit
--   Service-Key, SQL-Editor) greift das Limit nicht. Gaeste koennen ohnehin
--   nichts einfuegen - das regelt RLS.
-- * Die Meldung enthaelt "too many"; js/zustand.js -> verstaendlich() macht
--   daraus "Zu viele Versuche in kurzer Zeit ...".

create or replace function public.drossel_einfuegen()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  spalte     text := tg_argv[0];
  pro_stunde int  := tg_argv[1]::int;
  pro_tag    int  := tg_argv[2]::int;
  wer        uuid;
  stunde     int;
  tag        int;
begin
  new.erstellt_am := now();
  if auth.uid() is null then
    return new;
  end if;

  execute format('select ($1).%I', spalte) into wer using new;
  if wer is null then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtext(tg_table_name || ':' || wer::text));

  execute format(
    'select count(*) filter (where erstellt_am > now() - interval ''1 hour''),
            count(*)
       from public.%I
      where %I = $1 and erstellt_am > now() - interval ''24 hours''',
    tg_table_name, spalte)
  into stunde, tag using wer;

  if stunde >= pro_stunde or tag >= pro_tag then
    raise exception 'too many % in kurzer Zeit (Tempolimit)', tg_table_name
      using errcode = 'P0001',
            hint = format('Hoechstens %s pro Stunde und %s pro Tag.', pro_stunde, pro_tag);
  end if;
  return new;
end;
$$;

-- Nur der Trigger ruft sie auf.
revoke all on function public.drossel_einfuegen() from public, anon, authenticated;

drop trigger if exists trg_drossel_bewerbung on public.bewerbungen;
create trigger trg_drossel_bewerbung
  before insert on public.bewerbungen
  for each row execute function public.drossel_einfuegen('schueler_id', '15', '40');

drop trigger if exists trg_drossel_job on public.jobs;
create trigger trg_drossel_job
  before insert on public.jobs
  for each row execute function public.drossel_einfuegen('firma_id', '10', '20');

drop trigger if exists trg_drossel_meldung on public.meldungen;
create trigger trg_drossel_meldung
  before insert on public.meldungen
  for each row execute function public.drossel_einfuegen('melder_id', '5', '20');

-- Damit das Zaehlen auch bei vielen Zeilen schnell bleibt.
create index if not exists bewerbungen_schueler_erstellt_idx on public.bewerbungen (schueler_id, erstellt_am);
create index if not exists jobs_firma_erstellt_idx          on public.jobs (firma_id, erstellt_am);
create index if not exists meldungen_melder_erstellt_idx    on public.meldungen (melder_id, erstellt_am);
