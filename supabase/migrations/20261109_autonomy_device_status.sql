-- 20261109_autonomy_device_status.sql   (safe to re-run)
--
--  1. Phone battery + network telemetry on every location fix          (feature 2)
--  2. device_events: explicit "tracking stopped", "battery critical"   (benign explanations for silence)
--  3. Autonomous agent: cases, audit log, contact attempts, E-FIR drafts, admin RPCs   (feature 1)
--  4. travel_cards.voice_sos_enabled (the keyword itself NEVER leaves the phone)        (feature 3)
--
-- RUN ORDER: run this BEFORE shipping the new mobile build. The new app uploads the new location columns, and the
-- upload would be rejected by an older schema.

begin;

-- ------------------------------------------------------------------ 1. device status on locations
alter table public.locations
  add column if not exists battery_level     smallint check (battery_level between 0 and 100),
  add column if not exists battery_charging  boolean,
  add column if not exists battery_saver     boolean,
  add column if not exists network_type      text,      -- wifi | cellular | none | other
  add column if not exists cellular_generation text,    -- 2g | 3g | 4g | 5g
  add column if not exists signal_bars       smallint check (signal_bars between 0 and 4);

-- same first seven columns as before; the new ones are appended (CREATE OR REPLACE VIEW requires that)
create or replace view public.latest_locations_by_card
with (security_invoker = true) as
select distinct on (user_id, travel_card_id)
  user_id, travel_card_id, lat, lon, accuracy, speed, recorded_at,
  battery_level, battery_charging, battery_saver, network_type, cellular_generation, signal_bars
from public.locations
order by user_id, travel_card_id, recorded_at desc, id desc;
grant select on public.latest_locations_by_card to authenticated;

-- ------------------------------------------------------------------ 2. device_events
create table if not exists public.device_events (
  id             bigint generated always as identity primary key,
  user_id        uuid not null references auth.users(id) on delete cascade,
  travel_card_id uuid references public.travel_cards(id) on delete cascade,
  kind           text not null check (kind in ('tracking_started', 'tracking_stopped', 'battery_low', 'battery_critical',
                                               'voice_sos_armed', 'voice_sos_disarmed', 'voice_sos_triggered')),
  data           jsonb not null default '{}'::jsonb,
  at             timestamptz not null default now()
);
create index if not exists device_events_card_idx on public.device_events (travel_card_id, at desc);
alter table public.device_events enable row level security;
revoke all on public.device_events from anon;
grant select, insert on public.device_events to authenticated;
drop policy if exists device_events_insert_own on public.device_events;
create policy device_events_insert_own on public.device_events for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists device_events_select on public.device_events;
create policy device_events_select on public.device_events for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin((select auth.uid())));

-- ------------------------------------------------------------------ 4. voice SOS flag (keyword stays on the phone)
alter table public.travel_cards add column if not exists voice_sos_enabled boolean not null default false;

-- ------------------------------------------------------------------ alerts: allow the agent as a source
alter table public.alerts drop constraint if exists alerts_source_check;
alter table public.alerts add constraint alerts_source_check
  check (source in ('app', 'sms', 'manual', 'system', 'auto_sos', 'voice'));

-- ------------------------------------------------------------------ 3. agent cases
create table if not exists public.agent_cases (
  id               uuid primary key default gen_random_uuid(),
  travel_card_id   uuid not null references public.travel_cards(id) on delete cascade,
  user_id          uuid not null references auth.users(id) on delete cascade,
  stage            text not null check (stage in ('watching', 'checkin', 'contacting', 'sos_pending', 'sos_triggered',
                                                  'resolved', 'dismissed')),
  mode             text not null default 'shadow' check (mode in ('shadow', 'assist', 'full')),
  opened_at        timestamptz not null default now(),
  stage_entered_at timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  resolved_at      timestamptz,
  resolution       text,
  concern          integer not null default 0,
  streak           integer not null default 0,         -- consecutive ticks the gates held (debounce)
  evidence         jsonb not null default '{}'::jsonb, -- latest assessment: danger signals, vetoes, last known, device state
  gates            jsonb not null default '{}'::jsonb, -- which verification gates currently pass
  sos_alert_id     bigint references public.alerts(id) on delete set null,
  summary          text
);
-- one OPEN case per trip
create unique index if not exists agent_cases_one_open_per_trip on public.agent_cases (travel_card_id)
  where stage not in ('resolved', 'dismissed');
create index if not exists agent_cases_updated_idx on public.agent_cases (updated_at desc);

-- every action the agent took (or, in shadow mode, WOULD have taken) with the reason: the audit trail
create table if not exists public.agent_actions (
  id             bigint generated always as identity primary key,
  case_id        uuid references public.agent_cases(id) on delete cascade,
  travel_card_id uuid references public.travel_cards(id) on delete cascade,
  at             timestamptz not null default now(),
  kind           text not null,      -- checkin_push | sms_traveller | sms_contact | call_contact | sos_auto | sos_pending |
                                     -- sos_shadow | efir_drafted | efir_sent | case_resolved | followup_sms | admin_*
  target         text,               -- who/what (name, role, role+last4), never a full phone number
  status         text not null,      -- sent | failed | skipped | shadow
  detail         jsonb not null default '{}'::jsonb
);
create index if not exists agent_actions_case_idx on public.agent_actions (case_id, at);

-- verification messages to the traveller / emergency contacts, and what came back
create table if not exists public.agent_contact_attempts (
  id             bigint generated always as identity primary key,
  case_id        uuid references public.agent_cases(id) on delete cascade,
  travel_card_id uuid references public.travel_cards(id) on delete cascade,
  role           text not null check (role in ('traveller', 'contact', 'companion')),
  name           text,
  phone          text not null,
  phone_last10   text not null,
  channel        text not null check (channel in ('sms', 'call')),
  sent_at        timestamptz not null default now(),
  expires_at     timestamptz not null,
  reply          text,
  reply_class    text check (reply_class in ('safe', 'worried', 'unknown')),
  replied_at     timestamptz
);
create index if not exists agent_attempts_phone_idx on public.agent_contact_attempts (phone_last10, sent_at desc);
create index if not exists agent_attempts_case_idx on public.agent_contact_attempts (case_id);

-- E-FIR drafts (a prepared report for the admin to verify; NOT an official FIR registration)
create table if not exists public.efir_drafts (
  id              uuid primary key default gen_random_uuid(),
  case_id         uuid references public.agent_cases(id) on delete set null,
  travel_card_id  uuid not null references public.travel_cards(id) on delete cascade,
  user_id         uuid not null references auth.users(id) on delete cascade,
  reason          text not null check (reason in ('prolonged_silence', 'auto_sos', 'manual')),
  status          text not null default 'draft' check (status in ('draft', 'reviewed', 'sent', 'dismissed')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  content         jsonb not null default '{}'::jsonb,  -- structured facts (traveller, trip, last known, timeline, contacts)
  narrative       text not null default '',            -- ready-to-send text the admin can edit
  police          jsonb not null default '[]'::jsonb,  -- nearest police stations [{name, phone, distance_km, lat, lon}]
  sent_to         jsonb,
  sent_at         timestamptz,
  sent_by         uuid references auth.users(id),
  admin_notes     text
);
create unique index if not exists efir_one_live_draft on public.efir_drafts (travel_card_id)
  where status in ('draft', 'reviewed');

-- ---- RLS: admins only. Travellers never read these (they can contain contact replies and police details).
do $$ declare t text; begin
  foreach t in array array['agent_cases', 'agent_actions', 'agent_contact_attempts', 'efir_drafts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_admin((select auth.uid())))',
                   t || '_admin_read', t);
  end loop;
end $$;

-- live updates on the dashboard
do $$ declare t text; begin
  foreach t in array array['agent_cases', 'agent_actions', 'efir_drafts'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ------------------------------------------------------------------ inbound replies (called by sms-panic)
-- A contact (or the traveller) answers the agent's SMS. Matches the newest unanswered attempt for that number.
create or replace function public.agent_record_contact_reply(p_from text, p_text text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_last10 text := right(regexp_replace(coalesce(p_from, ''), '\D', '', 'g'), 10);
  v_txt    text := upper(btrim(coalesce(p_text, '')));
  v_class  text;
  v_id     bigint;
  v_case   uuid;
begin
  if length(v_last10) < 10 then return jsonb_build_object('handled', false); end if;
  select id, case_id into v_id, v_case from public.agent_contact_attempts
   where phone_last10 = v_last10 and replied_at is null and expires_at > now() - interval '6 hours'
   order by sent_at desc limit 1;
  if v_id is null then return jsonb_build_object('handled', false); end if;

  v_class := case
    when v_txt ~ '^(1|OK|OKAY|YES|Y|SAFE|FINE|ALL GOOD|REACHED)\M' then 'safe'
    when v_txt ~ '^(2|3|NO|N|HELP|WORRIED|CALL|CANNOT|CANT|UNREACHABLE)\M' then 'worried'
    else 'unknown' end;

  update public.agent_contact_attempts
     set reply = left(coalesce(p_text, ''), 300), reply_class = v_class, replied_at = now()
   where id = v_id;
  insert into public.agent_actions (case_id, travel_card_id, kind, target, status, detail)
  select v_case, a.travel_card_id, 'reply_received', a.role || ' ' || coalesce(a.name, ''), 'sent',
         jsonb_build_object('class', v_class, 'text', left(coalesce(p_text, ''), 120))
    from public.agent_contact_attempts a where a.id = v_id;
  return jsonb_build_object('handled', true, 'class', v_class, 'case_id', v_case);
end;
$$;
revoke all on function public.agent_record_contact_reply(text, text) from public, anon, authenticated;
grant execute on function public.agent_record_contact_reply(text, text) to service_role;

-- ------------------------------------------------------------------ admin actions (JWT user must be an admin)
create or replace function public.agent_admin_resolve_case(p_case_id uuid, p_resolution text default 'admin_dismissed')
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin(auth.uid()) then raise exception 'admins only'; end if;
  update public.agent_cases
     set stage = case when p_resolution = 'traveller_ok' then 'resolved' else 'dismissed' end,
         resolved_at = now(), resolution = left(p_resolution, 80), updated_at = now()
   where id = p_case_id and stage not in ('resolved', 'dismissed');
  insert into public.agent_actions (case_id, travel_card_id, kind, status, detail)
  select id, travel_card_id, 'admin_resolved', 'sent', jsonb_build_object('resolution', p_resolution, 'by', auth.uid())
    from public.agent_cases where id = p_case_id;
end;
$$;

-- "Assist" mode: the agent prepared the SOS, a human confirms it. Creates the same alert an automatic SOS would.
create or replace function public.agent_admin_confirm_sos(p_case_id uuid)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.agent_cases%rowtype;
  lk jsonb;
  v_alert bigint;
begin
  if not public.is_admin(auth.uid()) then raise exception 'admins only'; end if;
  select * into c from public.agent_cases where id = p_case_id for update;
  if not found then raise exception 'case not found'; end if;
  if c.stage = 'sos_triggered' and c.sos_alert_id is not null then return c.sos_alert_id; end if;
  lk := c.evidence -> 'last_known';
  insert into public.alerts (user_id, travel_card_id, type, severity, status, source, lat, lon, message)
  values (c.user_id, c.travel_card_id, 'panic', 'critical', 'open', 'auto_sos',
          nullif(lk ->> 'lat', '')::double precision, nullif(lk ->> 'lon', '')::double precision,
          left('AUTOMATIC SOS confirmed by an administrator (not pressed by the traveller). ' || coalesce(c.summary, ''), 900))
  returning id into v_alert;
  update public.agent_cases set stage = 'sos_triggered', sos_alert_id = v_alert, updated_at = now(), stage_entered_at = now()
   where id = c.id;
  insert into public.agent_actions (case_id, travel_card_id, kind, status, detail)
  values (c.id, c.travel_card_id, 'admin_confirmed_sos', 'sent', jsonb_build_object('alert_id', v_alert, 'by', auth.uid()));
  return v_alert;
end;
$$;

create or replace function public.agent_admin_update_efir(p_id uuid, p_narrative text, p_status text, p_notes text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin(auth.uid()) then raise exception 'admins only'; end if;
  if p_status not in ('draft', 'reviewed', 'dismissed') then raise exception 'bad status'; end if;
  update public.efir_drafts
     set narrative = coalesce(p_narrative, narrative), status = p_status,
         admin_notes = coalesce(p_notes, admin_notes), updated_at = now()
   where id = p_id and status <> 'sent';
end;
$$;

do $$ declare f text; begin
  foreach f in array array['agent_admin_resolve_case(uuid, text)', 'agent_admin_confirm_sos(uuid)',
                           'agent_admin_update_efir(uuid, text, text, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;
notify pgrst, 'reload schema';
