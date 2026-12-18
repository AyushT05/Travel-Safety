-- Dashboard read access for Silence Forensics / Radio Twin, plus the per-trip coverage outlook the phone downloads.
-- Run AFTER 20261218_offline_fall_silence_groundwork.sql and 20261219_silence_forensics_radio_twin.sql. Safe to re-run.

-- 1. Admins (police / tourism control room) can read the diagnoses, search regions and corridor advisories.
drop policy if exists silence_events_admin_read on public.silence_events;
create policy silence_events_admin_read on public.silence_events
  for select to authenticated using (public.is_admin((select auth.uid())));

drop policy if exists corridor_outages_admin_read on public.corridor_outages;
create policy corridor_outages_admin_read on public.corridor_outages
  for select to authenticated using (public.is_admin((select auth.uid())));

-- 2. Where along each trip's planned route the signal is expected to be weak. Written by the Render agent (service role);
--    the traveller's phone reads ONLY its own row and keeps a copy, so the "weak signal ahead" warning works offline.
create table if not exists public.trip_coverage_outlook (
  travel_card_id  uuid primary key references public.travel_cards(id) on delete cascade,
  user_id         uuid,
  segments        jsonb not null default '[]'::jsonb,   -- [{state, start_m, end_m, enter:[lat,lon], exit:[lat,lon]}]
  total_m         integer,
  known_share     numeric,                              -- fraction of the route with enough observations to say anything
  updated_at      timestamptz not null default now()
);
alter table public.trip_coverage_outlook enable row level security;

drop policy if exists trip_coverage_outlook_read on public.trip_coverage_outlook;
create policy trip_coverage_outlook_read on public.trip_coverage_outlook
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin((select auth.uid())));

-- 3. Live updates on the dashboard.
do $$
declare t text;
begin
  foreach t in array array['silence_events', 'corridor_outages'] loop
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
