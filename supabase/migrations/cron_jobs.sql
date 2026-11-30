CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Note: Replace YOUR_SUPABASE_PROJECT and YOUR_SERVICE_ROLE_KEY with actual values
-- (or read from Supabase Vault, as in 20261006_phase_c0_email_delivery.sql).
-- Never use the public anon key for send-push / send-notifications.

-- Schedule morning push (8 AM GMT)
SELECT cron.schedule(
  'morning-push',
  '0 8 * * *',
  $$
    SELECT net.http_post(
        url:='https://YOUR_SUPABASE_PROJECT.functions.supabase.co/send-push',
        headers:='{"Authorization": "Bearer YOUR_SERVICE_ROLE_KEY"}'::jsonb,
        body:='{"type":"morning"}'::jsonb
    ) as request_id;
  $$
);

-- Schedule night push (8 PM GMT)
SELECT cron.schedule(
  'night-push',
  '0 20 * * *',
  $$
    SELECT net.http_post(
        url:='https://YOUR_SUPABASE_PROJECT.functions.supabase.co/send-push',
        headers:='{"Authorization": "Bearer YOUR_SERVICE_ROLE_KEY"}'::jsonb,
        body:='{"type":"night"}'::jsonb
    ) as request_id;
  $$
);

-- Daily 30-day soft-delete tombstone purge (3:00 AM UTC)
SELECT cron.schedule(
  'purge-expired-tombstones',
  '0 3 * * *',
  $$
    SELECT public.purge_expired_tombstones();
  $$
);
