-- Scheduled jobs. No secrets or project URLs live in job definitions:
-- dispatch_edge_function() reads edge_function_base_url and
-- internal_edge_secret from Supabase Vault (or internal_app_config).
--
-- Operator setup (once, with real values, outside Git):
--   select vault.create_secret(
--     'https://<project-ref>.supabase.co/functions/v1',
--     'edge_function_base_url');
--   select vault.create_secret('<internal-edge-secret>', 'internal_edge_secret');
-- and set the same secret as INTERNAL_EDGE_SECRET on the Edge Functions.
--
-- send-notifications decides per user, in their timezone, whether a
-- morning/evening/task/streak reminder is due, so it runs hourly.
-- (The previous morning/night jobs posted {type: morning|night} to
-- send-push, which requires explicit target users and therefore no-opped.)

create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobname)
    from cron.job
    where jobname in (
      'morning-push', 'night-push',
      'kairo-hourly-notifications', 'purge-expired-tombstones'
    );

    perform cron.schedule(
      'kairo-hourly-notifications',
      '5 * * * *',
      $job$select public.dispatch_edge_function('send-notifications', '{}'::jsonb);$job$
    );

    perform cron.schedule(
      'purge-expired-tombstones',
      '0 3 * * *',
      $job$select public.purge_expired_tombstones();$job$
    );
  end if;
exception when others then
  raise notice 'Skipping pg_cron scheduling: %', sqlerrm;
end $$;
