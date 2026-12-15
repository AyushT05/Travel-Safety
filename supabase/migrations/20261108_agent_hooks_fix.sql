-- 20261108_agent_hooks_fix.sql   (safe to re-run)
--
-- ISSUE 4: an SOS never shows up in Incidents with an AI summary.
--
-- Bug found in the SQL you shared (20261018_incidents.sql, last section):
--     jsonb_build_object('Content-Type', 'application/json', 'X-Webhook-Secret' 'd8f2...')
--                                                                              ^ missing comma
-- Inside the cron $cron$ ... $cron$ body that is only text, so the job was SCHEDULED fine and then FAILED WITH A
-- SYNTAX ERROR EVERY MINUTE. /agent/tick never ran, which is also the safety net that recovers an SOS whose
-- instant webhook was lost (Render asleep, timeout...). So one lost webhook = no incident, ever.
--
-- BEFORE RUNNING: replace the two placeholders below
--     <RENDER_URL>      e.g. https://travel-safety-hmmlearn.onrender.com    (no trailing slash)
--     <WEBHOOK_SECRET>  the SAME value as WEBHOOK_SECRET in the Render service's environment
-- Do not commit the real secret to git. (The secrets in the files you uploaded to me should be rotated.)

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- 1. instant hook: panic alert inserted -> tell the agent
create or replace function public.notify_agent_panic()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(
    url     := '<RENDER_URL>/agent/panic',
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Webhook-Secret', '<WEBHOOK_SECRET>'),
    body    := jsonb_build_object('alert_id', NEW.id),
    timeout_milliseconds := 60000          -- a sleeping free Render instance needs ~50 s to wake
  );
  return NEW;
exception when others then
  return NEW;                              -- never let the agent hook block an SOS insert
end;
$$;

drop trigger if exists alerts_panic_agent_hook on public.alerts;
create trigger alerts_panic_agent_hook after insert on public.alerts
  for each row when (NEW.type = 'panic') execute function public.notify_agent_panic();

-- 2. every-minute tick (trip risk + recovery of any SOS that has no incident yet)
do $$
declare j record;
begin
  for j in select jobid from cron.job where jobname = 'safetrail-agent-tick' loop
    perform cron.unschedule(j.jobid);
  end loop;
  perform cron.schedule('safetrail-agent-tick', '* * * * *', $cron$
    select net.http_post(
      url     := '<RENDER_URL>/agent/tick',
      headers := jsonb_build_object('Content-Type', 'application/json', 'X-Webhook-Secret', '<WEBHOOK_SECRET>'),
      body    := '{}'::jsonb,
      timeout_milliseconds := 55000
    );
  $cron$);
end $$;

-- ------------------------------------------------------------------------------------------------------------
-- DIAGNOSTICS (run these one at a time after an SOS test; they tell you which link is broken)
-- ------------------------------------------------------------------------------------------------------------
-- a) Does the cron job succeed now?  (look at status / return_message; "syntax error" = old bug still there)
--    select start_time, status, return_message from cron.job_run_details
--     where jobid = (select jobid from cron.job where jobname = 'safetrail-agent-tick') order by start_time desc limit 5;
--
-- b) What did Render answer to the webhooks?  401 = secret mismatch, 503 = WEBHOOK_SECRET missing on Render,
--    500 = agent error (see Render logs), timed out = Render was asleep.
--    select created, status_code, timed_out, left(content::text, 200) from net._http_response order by created desc limit 10;
--
-- c) Was an incident created for the SOS?
--    select id, kind, level, brief_source, brief_error, opened_at from public.incidents order by opened_at desc limit 5;
--    brief_source = 'llm'  -> the AI wrote the summary.   'template' + brief_error -> the model call failed (see error).
--
-- d) Are the tables the agent needs present?  (20261101_trip_insights_and_notifications.sql is NOT in the SQL file
--    you shared; if this returns fewer than 3 rows, run it from the hmmlearn repo's supabase_migrations folder)
--    select table_name from information_schema.tables where table_schema = 'public'
--     and table_name in ('incidents', 'trip_insights', 'user_notifications');
