-- ============================================================================
-- Server-side Recovery Key Storage + 30-day Tombstone Purge
-- ============================================================================

-- 1. user_recovery_keys: holds SHA-256 recovery key hash server-side only.
--    No client SELECT/INSERT/UPDATE/DELETE policies; access is solely via
--    SECURITY DEFINER RPCs and the recover-account Edge Function (service_role).
create table if not exists public.user_recovery_keys (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  key_hash    text not null,
  verified_at timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table public.user_recovery_keys enable row level security;

create or replace function public.set_recovery_key_hash(p_hash text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;
  if p_hash is null or p_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid recovery key hash format';
  end if;

  insert into public.user_recovery_keys (user_id, key_hash, verified_at, updated_at)
  values (v_user_id, lower(p_hash), now(), now())
  on conflict (user_id) do update
    set key_hash    = excluded.key_hash,
        verified_at = now(),
        updated_at  = now();
end;
$$;

revoke all on function public.set_recovery_key_hash(text) from public, anon;
grant execute on function public.set_recovery_key_hash(text) to authenticated, service_role;

create or replace function public.has_recovery_key()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.user_recovery_keys where user_id = auth.uid()
  );
$$;

revoke all on function public.has_recovery_key() from public, anon;
grant execute on function public.has_recovery_key() to authenticated, service_role;

-- Helper for recover-account Edge Function (service_role only)
create or replace function public.get_user_id_by_email(p_email text)
returns uuid
language sql
security definer
stable
set search_path = auth, public
as $$
  select id from auth.users where lower(email) = lower(trim(p_email)) limit 1;
$$;

revoke all on function public.get_user_id_by_email(text) from public, anon, authenticated;
grant execute on function public.get_user_id_by_email(text) to service_role;

-- 2. 30-day soft-delete tombstone purge (called by pg_cron daily)
create or replace function public.purge_expired_tombstones()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  t text;
  synced_tables text[] := array[
    'notes',
    'inbox_items',
    'tasks',
    'recurring_tasks',
    'transactions',
    'wallets',
    'budgets',
    'savings_goals',
    'debts',
    'goals',
    'goal_events',
    'habit_logs',
    'milestones',
    'books',
    'quotes',
    'reading_goals',
    'agenda_blocks',
    'daily_records',
    'projects',
    'user_settings'
  ];
begin
  foreach t in array synced_tables loop
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = t and column_name = 'deleted_at'
    ) then
      execute format(
        'delete from public.%I where deleted_at is not null and deleted_at < now() - interval ''30 days'';',
        t
      );
    end if;
  end loop;
end;
$$;

revoke all on function public.purge_expired_tombstones() from public, anon, authenticated;
grant execute on function public.purge_expired_tombstones() to service_role;

-- Schedule daily 30-day tombstone purge if pg_cron is installed
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('purge-expired-tombstones')
    where exists (select 1 from cron.job where jobname = 'purge-expired-tombstones');

    perform cron.schedule(
      'purge-expired-tombstones',
      '0 3 * * *',
      'SELECT public.purge_expired_tombstones();'
    );
  end if;
exception when others then
  raise notice 'Skipping pg_cron scheduling for purge-expired-tombstones: %', sqlerrm;
end $$;
