-- Offline SOS, fall detection and Silence Forensics groundwork. Safe to run more than once.

-- 1. device_events: new breadcrumb kinds + idempotent delivery from the phone's offline outbox.
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.device_events'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%kind%'
  loop
    execute format('alter table public.device_events drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.device_events
  add constraint device_events_kind_check check (kind in (
    'tracking_started', 'tracking_stopped', 'battery_low', 'battery_critical',
    'voice_sos_armed', 'voice_sos_disarmed', 'voice_sos_triggered',
    'fall_detected', 'fall_cancelled', 'app_started'
  ));

alter table public.device_events add column if not exists event_id uuid;
-- not partial: PostgREST upserts (ON CONFLICT (event_id)) cannot use a partial index; NULLs never collide in a unique index
create unique index if not exists device_events_event_id_uidx on public.device_events (event_id);

-- 2. alerts.source: allow 'fall' (automatic SOS from the fall detector). The app retries without `source` if this has not run yet.
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.alerts'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%source%'
  loop
    execute format('alter table public.alerts drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.alerts
  add constraint alerts_source_check check (source in ('app', 'sms', 'manual', 'system', 'auto_sos', 'voice', 'fall'));

-- 3. Silence Forensics: one row per silence (gap in a traveller's stream), self-labelled when the phone reconnects.
create table if not exists public.silence_events (
  id              uuid primary key default gen_random_uuid(),
  travel_card_id  uuid not null references public.travel_cards(id) on delete cascade,
  started_at      timestamptz not null,
  ended_at        timestamptz,
  features        jsonb not null default '{}'::jsonb,   -- battery, slope, network transition, last speed, HSMM state ...
  mode_probs      jsonb,                                -- {battery, coverage_hole, app_killed, abrupt_cut, fall_like}
  label           text check (label in ('battery_death', 'coverage_hole', 'app_killed', 'deliberate_stop', 'unresolved')),
  label_source    text check (label_source in ('backfill', 'battery', 'process_restart', 'tracking_stopped', 'manual')),
  region          jsonb,                                -- GeoJSON search region (50% / 90% contours)
  created_at      timestamptz not null default now()
);
create index if not exists silence_events_card_idx on public.silence_events (travel_card_id, started_at desc);
-- Service role (the Render agent) writes; no client policy yet. Add an admin SELECT policy when the dashboard layer is built.
alter table public.silence_events enable row level security;
