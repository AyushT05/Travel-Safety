-- Run in the Supabase SQL editor.  Replace the date window / trial markers as needed.

-- (A) Silence Forensics: export for 02_silence_confusion.py
select id, travel_card_id, started_at, ended_at, mode_probs, label, label_source from silence_events order by started_at;

-- (B) Radio Twin: export for 03_coverage_holdout.py
select user_id, travel_card_id, lat, lon, accuracy, recorded_at, received_at, network_type, cellular_generation
from locations where network_type is not null and lat is not null;

-- (C) SOS end-to-end latency (online trials). observed_at = moment the traveller pressed SOS (device clock), created_at = server insert.
select source,
       count(*)                                                                        as n,
       percentile_cont(0.5)  within group (order by extract(epoch from created_at - observed_at)) as p50_s,
       percentile_cont(0.95) within group (order by extract(epoch from created_at - observed_at)) as p95_s,
       max(extract(epoch from created_at - observed_at))                               as max_s
from alerts where type = 'panic' and observed_at is not null and created_at > now() - interval '30 days'
group by source;

-- (D) SOS -> incident created (server-side processing latency, includes Render cold start)
select count(*) n,
       percentile_cont(0.5)  within group (order by extract(epoch from i.opened_at - a.created_at)) as p50_s,
       percentile_cont(0.95) within group (order by extract(epoch from i.opened_at - a.created_at)) as p95_s
from incidents i join alerts a on a.id = i.alert_id where i.kind = 'panic';

-- (E) Template brief vs LLM brief: how often does the LLM path fail validation and fall back?
select brief_source, count(*) n, count(brief_error) with_error from incidents where brief_source is not null group by 1;

-- (F) Offline recovery for ONE trial trip (airplane-mode test). Put the trial card id and the walk window.
--   expected = walk_seconds / 5  (one fix every 5 s; adjust to your recording interval)
select count(*)                                          as stored_fixes,
       count(distinct event_id)                          as distinct_events,
       count(*) filter (where received_at - recorded_at > interval '2 minutes') as uploaded_late,
       min(recorded_at) first_fix, max(recorded_at) last_fix,
       percentile_cont(0.5) within group (order by extract(epoch from received_at - recorded_at)) as median_upload_delay_s
from locations where travel_card_id = '<TRIAL_CARD_ID>' and recorded_at between '<START>' and '<END>';

-- (G) Out-of-order check: current_positions must never be older than the newest fix of the trip
select cp.user_id, cp.observed_at as projected, max(l.observed_at) as newest_fix
from current_positions cp join locations l on l.user_id = cp.user_id and l.travel_card_id = '<TRIAL_CARD_ID>'
group by 1, 2 having cp.observed_at < max(l.observed_at);

-- (H) SMS fallback delivery (trials with data switched off). alerts.source = 'sms'
select count(*) n, percentile_cont(0.5) within group (order by extract(epoch from created_at - observed_at)) p50_s,
       percentile_cont(0.95) within group (order by extract(epoch from created_at - observed_at)) p95_s
from alerts where source = 'sms' and type = 'panic' and observed_at is not null;
select status, count(*) from sms_panic_log group by 1;   -- processed / failed / rejected

-- (I) False-alarm burden: incidents per trip-day by level, and admin dismissal reasons
select level, count(*) from incidents group by 1;
select reason, count(*) from incident_actions where action = 'dismiss' group by 1;
