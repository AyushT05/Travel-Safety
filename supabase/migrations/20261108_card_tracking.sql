-- 20261108_card_tracking.sql   (safe to re-run)
--
-- WHAT THIS FIXES (issue 1: "user view is bugged / cannot track a particular traveller")
--
-- Root causes found in the code + SQL you shared:
--   1. public.tracked_traveler_info (the view regular users read their travel cards from) had NO `id` and NO
--      `created_at` column. The dashboard does `.order("created_at")` on it (the query errors, so the card list
--      is empty -> "0 cards / 0 live") and filters devices by `card.id` (always undefined).
--   2. The dashboard's "Manage IDs" box still wrote profiles.tracked_ids, but (a) profiles INSERT/UPDATE was revoked
--      from `authenticated` (migration 15) and (b) locations / alerts / safety_assessments RLS no longer looks at
--      tracked_ids at all (it needs an approved tracking_requests row, which nothing in the dashboard creates).
--      So nothing the user typed could ever grant access.
--
-- NEW MODEL: a regular user tracks a TRAVEL CARD (one trip), by pasting the card's ID.
--   * The traveller shares the Card ID from the mobile app (Travel Cards -> "Share card ID").
--   * Access lasts only while that trip is running (status not completed/cancelled and end_date >= today IST).
--     A traveller who starts a new trip gets a new card ID, so old trackers lose access automatically.
--   * ADMIN ACCESS IS NOT TOUCHED: every policy below keeps `public.is_admin(...)` exactly as before.
--
-- The old user-id based tracking (profiles.tracked_ids and tracking_requests) stops granting access.

begin;

-- ---------------------------------------------------------------- 1. who tracks which card
create table if not exists public.card_trackers (
  id             uuid primary key default gen_random_uuid(),
  requester_id   uuid not null references auth.users(id) on delete cascade,
  travel_card_id uuid not null references public.travel_cards(id) on delete cascade,
  created_at     timestamptz not null default now(),
  unique (requester_id, travel_card_id)
);
create index if not exists card_trackers_card_idx on public.card_trackers (travel_card_id);

alter table public.card_trackers enable row level security;
revoke all on public.card_trackers from anon, authenticated;
grant select on public.card_trackers to authenticated;   -- writes only through the functions below

drop policy if exists card_trackers_select on public.card_trackers;
create policy card_trackers_select on public.card_trackers
  for select to authenticated
  using (
    requester_id = (select auth.uid())
    or public.is_admin((select auth.uid()))
    or exists (select 1 from public.travel_cards c
               where c.id = card_trackers.travel_card_id and c.user_id = (select auth.uid()))
  );

-- ---------------------------------------------------------------- 2. the cards I may currently see
-- Uncorrelated + STABLE, so Postgres evaluates it ONCE per query instead of once per location row.
create or replace function public.my_trackable_card_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select t.travel_card_id
  from public.card_trackers t
  join public.travel_cards c on c.id = t.travel_card_id
  where t.requester_id = (select auth.uid())
    and coalesce(c.status, 'active') not in ('completed', 'cancelled')
    and c.end_date >= (now() at time zone 'Asia/Kolkata')::date
$$;
revoke all on function public.my_trackable_card_ids() from public, anon;
grant execute on function public.my_trackable_card_ids() to authenticated, service_role;

-- ---------------------------------------------------------------- 3. add / remove a tracked card
create or replace function public.track_travel_card(p_card_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select id, user_id, status, end_date into c from public.travel_cards where id = p_card_id;
  -- One generic message for "does not exist", "finished" and "yours": never confirm that an ID exists.
  if not found
     or c.user_id = auth.uid()
     or coalesce(c.status, 'active') in ('completed', 'cancelled')
     or c.end_date < (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'That travel card ID was not found, or its trip has finished';
  end if;
  insert into public.card_trackers (requester_id, travel_card_id)
  values (auth.uid(), p_card_id)
  on conflict (requester_id, travel_card_id) do nothing;
  return jsonb_build_object('ok', true, 'travel_card_id', p_card_id);
end;
$$;

create or replace function public.untrack_travel_card(p_card_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.card_trackers where requester_id = auth.uid() and travel_card_id = p_card_id;
$$;

-- The traveller (card owner) can remove a tracker at any time.
create or replace function public.revoke_card_tracker(p_tracker_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.card_trackers t
  using public.travel_cards c
  where t.id = p_tracker_id and c.id = t.travel_card_id and c.user_id = auth.uid();
$$;

revoke all on function public.track_travel_card(uuid)   from public, anon;
revoke all on function public.untrack_travel_card(uuid) from public, anon;
revoke all on function public.revoke_card_tracker(uuid) from public, anon;
grant execute on function public.track_travel_card(uuid)   to authenticated;
grant execute on function public.untrack_travel_card(uuid) to authenticated;
grant execute on function public.revoke_card_tracker(uuid) to authenticated;

-- The old "track a person by user id" request flow can no longer be started.
revoke execute on function public.request_tracking(uuid) from authenticated;

-- ---------------------------------------------------------------- 4. data policies (admin branch unchanged)
drop policy if exists "select own admin or approved tracking" on public.locations;
drop policy if exists "select own admin or card tracking"     on public.locations;
create policy "select own admin or card tracking" on public.locations
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.is_admin((select auth.uid()))
    or (travel_card_id is not null and travel_card_id in (select public.my_trackable_card_ids()))
  );

drop policy if exists "select own admin or approved tracking alert" on public.alerts;
drop policy if exists "select own admin or card tracking alert"     on public.alerts;
create policy "select own admin or card tracking alert" on public.alerts
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.is_admin((select auth.uid()))
    or (travel_card_id is not null and travel_card_id in (select public.my_trackable_card_ids()))
  );

drop policy if exists safety_assessments_select on public.safety_assessments;
create policy safety_assessments_select on public.safety_assessments
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.is_admin((select auth.uid()))
    or (travel_card_id is not null and travel_card_id in (select public.my_trackable_card_ids()))
  );

drop policy if exists current_positions_select on public.current_positions;
create policy current_positions_select on public.current_positions
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.is_admin((select auth.uid()))
    or (travel_card_id is not null and travel_card_id in (select public.my_trackable_card_ids()))
  );

drop policy if exists trip_activity_state_select on public.trip_activity_state;
create policy trip_activity_state_select on public.trip_activity_state
  for select to authenticated
  using (
    exists (
      select 1 from public.travel_cards tc
      where tc.id::text = trip_activity_state.trip_id
        and (
          tc.user_id = (select auth.uid())
          or public.is_admin((select auth.uid()))
          or tc.id in (select public.my_trackable_card_ids())
        )
    )
  );

-- ---------------------------------------------------------------- 5. views
-- New columns are appended at the END (CREATE OR REPLACE VIEW requires that). `id` and `created_at` are the ones
-- the dashboard was missing. planned_route / place_details let a tracker see the route and the deviation line.
create or replace view public.tracked_traveler_info as
select
  tc.user_id,
  tc.full_name,
  tc.start_date,
  tc.end_date,
  tc.places,
  tc.status,
  tc.transport_mode,
  tc.return_date,
  tc.eta_plan,
  tc.id,
  tc.created_at,
  tc.place_details,
  tc.planned_route
from public.travel_cards tc
where
  tc.user_id = (select auth.uid())
  or public.is_admin((select auth.uid()))
  or tc.id in (select public.my_trackable_card_ids());

grant select on public.tracked_traveler_info to authenticated;

create or replace view public.tracked_safety_info as
select
  sa.id, sa.user_id, sa.travel_card_id, sa.lat, sa.lon, sa.safety_status, sa.risk_score, sa.risk_factors,
  sa.nearest_police_km, sa.nearest_hospital_km, sa.nearest_fire_km, sa.isolation_score,
  sa.hazard_zones, sa.matched_unsafe_zones, sa.heading_warning, sa.assessed_at,
  sa.weather, sa.network, sa.infrastructure_evidence, sa.time_context, sa.score_breakdown, sa.confidence, sa.data_quality
from public.safety_assessments sa
where sa.user_id = (select auth.uid())
   or public.is_admin((select auth.uid()))
   or sa.travel_card_id in (select public.my_trackable_card_ids());

grant select on public.tracked_safety_info to authenticated, service_role;

commit;

notify pgrst, 'reload schema';

-- ---------------------------------------------------------------- optional: carry old tracking over
-- Nothing to migrate automatically: the old ids were USER ids, and access is now per trip. Ask each traveller to share
-- the Card ID of the trip you want to follow.
