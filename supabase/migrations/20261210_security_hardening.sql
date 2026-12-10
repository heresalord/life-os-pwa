-- =============================================================================
-- Kairo security / Supabase hardening (2026-12-10)
--
-- Deploy order: apply this migration BEFORE deploying the updated Edge
-- Functions (send-email / send-push / send-notifications / recover-account)
-- and client, because:
--   * recover-account fails closed without the rate-limit / claim RPCs below;
--   * sharing and push-token registration are RPC-only after this migration;
--   * dispatch_email() starts sending the dedicated internal-secret header
--     when the `email_internal_secret` Vault/config value is present.
--
-- Operator steps that cannot be done in SQL (separate approval required):
--   1. Rotate every secret that was ever committed (signing keystore/passwords,
--      VAPID private key, service-role key if it was stored in
--      internal_app_config) and purge them from Git history.
--   2. Create Vault secrets: email_function_url, email_internal_secret,
--      edge_function_base_url, internal_edge_secret. Set the matching
--      INTERNAL_EMAIL_SECRET / INTERNAL_EDGE_SECRET Edge Function env vars.
--      Until email_internal_secret exists, dispatch_email falls back to the
--      legacy service-role bearer and send-email accepts that bearer only
--      when INTERNAL_EMAIL_SECRET is unset. Once the internal secret is set
--      on both sides, the service-role bearer is no longer accepted by
--      send-email, and email_service_key can be deleted from Vault/config.
--   3. Verify live ACLs/policies after applying (see audit query at the end).
--
-- This migration is written to be re-runnable where practical. It does not
-- rewrite earlier migrations.
-- =============================================================================


-- ---------------------------------------------------------------------------
-- 0. Locale column used by localized email/push copy.
--    (Present in generated types but missing from versioned migrations.)
-- ---------------------------------------------------------------------------
alter table public.user_settings
  add column if not exists locale text;

update public.user_settings
set locale = case
  when locale ilike 'fr%' then 'fr'
  when locale ilike 'en%' then 'en'
  else null
end
where locale is not null and locale not in ('en', 'fr');

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'user_settings_locale_check'
      and conrelid = 'public.user_settings'::regclass
  ) then
    alter table public.user_settings
      add constraint user_settings_locale_check
      check (locale is null or locale in ('en', 'fr'));
  end if;
end $$;

-- Canonical share-code hash helper. Codes are normalized to uppercase
-- alphanumerics only, so "SHARE-AB12", "share ab12" and "SHAREAB12" match.
-- Only the SHA-256 hash is ever stored.
create or replace function public.kairo_share_code_hash(p_code text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select encode(
    sha256(convert_to(regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g'), 'UTF8')),
    'hex'
  );
$$;

-- Safe relative action URL check shared by notify() payloads.
create or replace function public.kairo_is_safe_action_url(p_url text)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select p_url is not null
     and char_length(p_url) between 1 and 512
     and p_url like '/%'
     and p_url not like '//%'
     and position('\' in p_url) = 0
     and p_url !~ '[[:cntrl:][:space:]]'
     and (
       p_url = '/'
       or split_part(split_part(p_url, '?', 1), '#', 1) ~
          '^/(projects|tasks|friends|finance|messages|notes|books|goals|day|settings|inbox|agenda|profile|more|trash)(/.*)?$'
     );
$$;

-- ---------------------------------------------------------------------------
-- 1. Rate-limit + audit tables (service-role / SECURITY DEFINER only).
--    No client policies: RLS is enabled and all privileges are revoked.
-- ---------------------------------------------------------------------------
create table if not exists public.internal_app_config (
  key text primary key,
  value text not null,
  updated_at timestamptz default now()
);
alter table public.internal_app_config enable row level security;

create table if not exists public.security_rate_limit_events (
  id         uuid primary key default gen_random_uuid(),
  bucket     text not null check (char_length(bucket) between 1 and 200),
  created_at timestamptz not null default now()
);
create index if not exists security_rate_limit_events_bucket_idx
  on public.security_rate_limit_events (bucket, created_at desc);
alter table public.security_rate_limit_events enable row level security;
revoke all on table public.security_rate_limit_events from public, anon, authenticated;
grant select, insert, update, delete on table public.security_rate_limit_events to service_role;

create table if not exists public.security_audit_events (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid references auth.users(id) on delete set null,
  event_type text not null check (char_length(event_type) between 1 and 100),
  metadata   jsonb not null default '{}'::jsonb
             check (jsonb_typeof(metadata) = 'object' and pg_column_size(metadata) <= 4096),
  created_at timestamptz not null default now()
);
create index if not exists security_audit_events_user_idx
  on public.security_audit_events (user_id, created_at desc);
create index if not exists security_audit_events_type_idx
  on public.security_audit_events (event_type, created_at desc);
alter table public.security_audit_events enable row level security;
revoke all on table public.security_audit_events from public, anon, authenticated;
grant select, insert on table public.security_audit_events to service_role;

create or replace function public.record_security_audit_event(
  p_user_id uuid,
  p_event_type text,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_event_type is null or p_event_type !~ '^[a-z0-9_.]{3,100}$' then
    raise exception 'Invalid audit event type';
  end if;
  insert into public.security_audit_events (user_id, event_type, metadata)
  values (
    p_user_id,
    p_event_type,
    case
      when p_metadata is not null
       and jsonb_typeof(p_metadata) = 'object'
       and pg_column_size(p_metadata) <= 4096
      then p_metadata
      else '{}'::jsonb
    end
  );
end;
$$;

-- Internal rate-limit check. Inserts the attempt first, then counts, so the
-- attempt is recorded even when the caller is told to back off. Callers must
-- NOT raise after calling this in the same transaction if they want the
-- attempt to persist (an exception would roll the insert back).
create or replace function public.kairo_rate_limit_hit(
  p_bucket text,
  p_limit int,
  p_window interval
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count int;
begin
  insert into public.security_rate_limit_events (bucket) values (p_bucket);
  select count(*) into v_count
  from public.security_rate_limit_events
  where bucket = p_bucket
    and created_at > now() - p_window;
  return v_count <= p_limit;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Sharing redesign: hashed, expiring, recipient-bound, single-use codes.
--    Direct table writes are removed; create/redeem/revoke are RPC-only.
-- ---------------------------------------------------------------------------
alter table public.shared_items
  add column if not exists code_hash  text,
  add column if not exists expires_at timestamptz,
  add column if not exists redeemed_at timestamptz,
  add column if not exists revoked_at  timestamptz;

-- Status lifecycle: pending -> accepted | revoked | expired.
do $$
declare r record;
begin
  for r in
    select conname from pg_constraint
    where conrelid = 'public.shared_items'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.shared_items drop constraint %I', r.conname);
  end loop;
end $$;
alter table public.shared_items
  add constraint shared_items_status_check
  check (status in ('pending', 'accepted', 'revoked', 'expired'));

-- Migrate legacy plaintext codes to hashes and give pending legacy codes at
-- most 24h more (they were short and non-expiring). Plaintext is then erased.
update public.shared_items
set code_hash  = public.kairo_share_code_hash(code),
    expires_at = least(coalesce(created_at, now()) + interval '7 days',
                       now() + interval '24 hours')
where status = 'pending'
  and code is not null
  and code_hash is null;

update public.shared_items
set expires_at = coalesce(expires_at, now() + interval '24 hours')
where status = 'pending';

-- Accepted shares no longer need a redeemable secret.
update public.shared_items
set code_hash = null,
    redeemed_at = coalesce(redeemed_at, created_at)
where status = 'accepted';

alter table public.shared_items alter column code drop not null;
update public.shared_items set code = null where code is not null;

create unique index if not exists shared_items_code_hash_uidx
  on public.shared_items (code_hash) where code_hash is not null;
create index if not exists shared_items_recipient_status_idx
  on public.shared_items (shared_with_id, status);
create index if not exists shared_items_sender_created_idx
  on public.shared_items (shared_by, created_at desc);
create index if not exists shared_items_item_status_idx
  on public.shared_items (item_type, item_id, status);

-- RLS: sender or bound recipient may read; pending invites are also visible
-- to the invited email so the UI can list them. Nobody writes directly.
-- Column privileges below keep code/code_hash unreadable by clients even
-- though the row is visible.
alter table public.shared_items enable row level security;
do $$
declare r record;
begin
  for r in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'shared_items'
  loop
    execute format('drop policy if exists %I on public.shared_items', r.policyname);
  end loop;
end $$;

create policy "select_own_or_recipient" on public.shared_items
  for select using (
    auth.uid() = shared_by
    or auth.uid() = shared_with_id
    or lower(shared_with_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
-- Deliberately no INSERT/UPDATE/DELETE policies.

revoke all on table public.shared_items from public, anon, authenticated;
grant select (
  id, shared_by, shared_with_email, shared_with_id, item_type, item_id,
  status, created_at, expires_at, redeemed_at, revoked_at
) on table public.shared_items to authenticated;
grant select, insert, update, delete on table public.shared_items to service_role;

-- Ownership-verifying share creation. Returns the plaintext code exactly
-- once; only its hash is stored. Default expiry 7 days, max 30 days.
create or replace function public.create_share_code(
  p_item_type text,
  p_item_id uuid,
  p_recipient_email text,
  p_expires_in_hours int default 168
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_email text := lower(trim(coalesce(p_recipient_email, '')));
  v_my_email text;
  v_recipient_id uuid;
  v_code text;
  v_row public.shared_items%rowtype;
  v_hours int := least(greatest(coalesce(p_expires_in_hours, 168), 1), 720);
begin
  if v_me is null then
    raise exception 'Authentication required';
  end if;
  if p_item_type not in ('project', 'task', 'inbox') or p_item_id is null then
    raise exception 'Invalid share target';
  end if;
  if char_length(v_email) > 254
     or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Invalid recipient email';
  end if;

  select lower(email) into v_my_email from auth.users where id = v_me;
  if v_email = v_my_email then
    raise exception 'Cannot share with yourself';
  end if;

  -- The caller must own the item being shared (and it must not be deleted).
  if p_item_type = 'project' then
    if not exists (select 1 from public.projects
                   where id = p_item_id and user_id = v_me and deleted_at is null) then
      raise exception 'Item not found';
    end if;
  elsif p_item_type = 'task' then
    if not exists (select 1 from public.tasks
                   where id = p_item_id and user_id = v_me and deleted_at is null) then
      raise exception 'Item not found';
    end if;
  else
    if not exists (select 1 from public.inbox_items
                   where id = p_item_id and user_id = v_me and deleted_at is null) then
      raise exception 'Item not found';
    end if;
  end if;

  -- Abuse cap: at most 20 shares created per hour per sender.
  if (select count(*) from public.shared_items
      where shared_by = v_me and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Too many shares created; try again later';
  end if;

  select id into v_recipient_id
  from auth.users where lower(email) = v_email limit 1;

  -- One active invite per (item, recipient): supersede older pending ones.
  update public.shared_items
  set status = 'revoked', revoked_at = now(), code_hash = null
  where shared_by = v_me
    and item_type = p_item_type
    and item_id = p_item_id
    and lower(shared_with_email) = v_email
    and status = 'pending';

  -- 48 hex chars from two UUIDs ~= 192 bits of entropy.
  v_code := 'SHARE-' || upper(substr(
    replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 1, 48));

  insert into public.shared_items (
    shared_by, shared_with_email, shared_with_id, item_type, item_id,
    code, code_hash, status, expires_at
  ) values (
    v_me, v_email, v_recipient_id, p_item_type, p_item_id,
    null, public.kairo_share_code_hash(v_code), 'pending',
    now() + make_interval(hours => v_hours)
  )
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'code', v_code,
    'item_type', v_row.item_type,
    'item_id', v_row.item_id,
    'shared_with_email', v_row.shared_with_email,
    'status', v_row.status,
    'expires_at', v_row.expires_at,
    'created_at', v_row.created_at
  );
end;
$$;

-- Atomic, recipient-bound, single-use redemption.
-- Returns {ok:false,error:'invalid_or_expired'} instead of raising so the
-- rate-limit attempt recorded above is committed rather than rolled back.
create or replace function public.redeem_share_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_my_email text;
  v_row public.shared_items%rowtype;
begin
  if v_me is null then
    raise exception 'Authentication required';
  end if;

  -- At most 10 redemption attempts per user per 15 minutes.
  if not public.kairo_rate_limit_hit(
       'share_redeem:' || v_me::text, 10, interval '15 minutes') then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  select lower(email) into v_my_email from auth.users where id = v_me;

  update public.shared_items s
  set status = 'accepted',
      shared_with_id = v_me,
      redeemed_at = now(),
      code_hash = null
  where s.code_hash = public.kairo_share_code_hash(p_code)
    and s.status = 'pending'
    and s.expires_at > now()
    and s.shared_by <> v_me
    and lower(s.shared_with_email) = v_my_email
  returning s.* into v_row;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'invalid_or_expired');
  end if;

  return jsonb_build_object(
    'ok', true,
    'id', v_row.id,
    'shared_by', v_row.shared_by,
    'shared_with_email', v_row.shared_with_email,
    'shared_with_id', v_row.shared_with_id,
    'item_type', v_row.item_type,
    'item_id', v_row.item_id,
    'code', null,
    'status', v_row.status,
    'created_at', v_row.created_at,
    'expires_at', v_row.expires_at,
    'redeemed_at', v_row.redeemed_at
  );
end;
$$;

-- Sender revokes an invite/grant; recipient may leave an accepted share.
create or replace function public.revoke_share_code(p_share_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_updated int;
begin
  if v_me is null then
    raise exception 'Authentication required';
  end if;
  update public.shared_items
  set status = 'revoked', revoked_at = now(), code_hash = null
  where id = p_share_id
    and status in ('pending', 'accepted')
    and (shared_by = v_me or shared_with_id = v_me);
  get diagnostics v_updated = row_count;
  return v_updated > 0;
end;
$$;

-- Shared-access policies: only the bound recipient id counts after
-- redemption (email matching alone no longer grants item access), and the
-- share must still be accepted (revocation takes effect immediately).
do $$
declare r record;
begin
  for r in
    select policyname, tablename from pg_policies
    where schemaname = 'public'
      and tablename in ('projects', 'tasks', 'inbox_items')
      and policyname in ('select_shared', 'update_shared',
                         'Users access own or shared projects',
                         'Users access own or shared tasks',
                         'Users access own or shared inbox items')
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

create policy "select_shared" on public.projects
  for select using (
    exists (
      select 1 from public.shared_items s
      where s.item_type = 'project'
        and s.item_id = projects.id
        and s.status = 'accepted'
        and s.shared_with_id = auth.uid()
    )
  );
create policy "update_shared" on public.projects
  for update using (
    exists (
      select 1 from public.shared_items s
      where s.item_type = 'project'
        and s.item_id = projects.id
        and s.status = 'accepted'
        and s.shared_with_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.shared_items s
      where s.item_type = 'project'
        and s.item_id = projects.id
        and s.status = 'accepted'
        and s.shared_with_id = auth.uid()
    )
  );
create policy "select_shared" on public.tasks
  for select using (
    exists (
      select 1 from public.shared_items s
      where s.item_type = 'task'
        and s.item_id = tasks.id
        and s.status = 'accepted'
        and s.shared_with_id = auth.uid()
    )
    or exists (
      select 1 from public.shared_items s
      where s.item_type = 'project'
        and s.item_id = tasks.project_id
        and s.status = 'accepted'
        and s.shared_with_id = auth.uid()
    )
  );
create policy "select_shared" on public.inbox_items
  for select using (
    exists (
      select 1 from public.shared_items s
      where s.item_type = 'inbox'
        and s.item_id = inbox_items.id
        and s.status = 'accepted'
        and s.shared_with_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- 3. Ownership columns are immutable for client writers.
--    Prevents a share recipient (or the owner) from transferring a row to
--    another user_id via a direct UPDATE that RLS column-blindness allows.
--    Service-role / definer maintenance (auth.uid() is null) is unaffected,
--    except that SECURITY DEFINER RPCs still run with the caller's uid, so
--    RPCs must not attempt ownership changes either.
-- ---------------------------------------------------------------------------
create or replace function public.kairo_guard_ownership_columns()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null then
    if new.id is distinct from old.id then
      raise exception 'Row identity cannot be changed';
    end if;
    if tg_table_name = 'user_profiles' then
      -- id check above covers profiles (keyed by id, not user_id).
      null;
    elsif new.user_id is distinct from old.user_id then
      raise exception 'Row ownership cannot be transferred';
    end if;
    -- A share recipient may edit a shared project but may not archive,
    -- soft-delete, or re-date the owner's row.
    if tg_table_name = 'projects' and auth.uid() <> old.user_id then
      if new.deleted_at is distinct from old.deleted_at
         or new.archived is distinct from old.archived
         or new.created_at is distinct from old.created_at then
        raise exception 'Share recipients cannot archive or delete this project';
      end if;
    end if;
  end if;
  return new;
end;
$$;

do $$
declare
  t text;
  owned_tables text[] := array[
    'notes','inbox_items','tasks','recurring_tasks','transactions','wallets',
    'budgets','savings_goals','debts','goals','goal_events','habit_logs',
    'milestones','books','quotes','reading_goals','agenda_blocks',
    'daily_records','projects','user_settings','user_profiles',
    'notifications','devices','fcm_tokens',
    'push_subscriptions','note_versions'
  ];
begin
  foreach t in array owned_tables loop
    if exists (
      select 1 from information_schema.tables
      where table_schema = 'public' and table_name = t
    ) then
      execute format('drop trigger if exists trg_guard_ownership on public.%I', t);
      execute format(
        'create trigger trg_guard_ownership before update on public.%I '
        'for each row execute function public.kairo_guard_ownership_columns()', t);
    end if;
  end loop;
end $$;

-- notification_preferences has no id column; guard its user_id separately.
create or replace function public.kairo_guard_user_id_column()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null and new.user_id is distinct from old.user_id then
    raise exception 'Row ownership cannot be transferred';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_ownership on public.notification_preferences;
create trigger trg_guard_ownership
  before update on public.notification_preferences
  for each row execute function public.kairo_guard_user_id_column();

-- ---------------------------------------------------------------------------
-- 4. Parent-ownership integrity for child tables.
--    RLS only checked the child's user_id; a client could attach rows to
--    another user's goal/book/wallet/project. These triggers enforce that
--    referenced parents belong to the same user (or, for tasks/goals in a
--    shared project, that the writer holds an accepted share).
-- ---------------------------------------------------------------------------
create or replace function public.kairo_assert_parent_ownership()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_ok boolean;
begin
  if tg_table_name in ('goal_events', 'habit_logs', 'milestones') then
    select exists (
      select 1 from public.goals g
      where g.id = new.goal_id and g.user_id = new.user_id
    ) into v_ok;
  elsif tg_table_name = 'quotes' then
    select exists (
      select 1 from public.books b
      where b.id = new.book_id and b.user_id = new.user_id
    ) into v_ok;
  elsif tg_table_name = 'transactions' then
    v_ok := true;
    if new.wallet_id is not null then
      select exists (
        select 1 from public.wallets w
        where w.id = new.wallet_id and w.user_id = new.user_id
      ) into v_ok;
    end if;
    if v_ok and new.transfer_to_wallet_id is not null then
      select exists (
        select 1 from public.wallets w
        where w.id = new.transfer_to_wallet_id and w.user_id = new.user_id
      ) into v_ok;
    end if;
  elsif tg_table_name in ('tasks', 'goals') then
    if new.project_id is null then
      v_ok := true;
    else
      select exists (
        select 1 from public.projects p
        where p.id = new.project_id
          and (
            p.user_id = new.user_id
            or exists (
              select 1 from public.shared_items s
              where s.item_type = 'project'
                and s.item_id = p.id
                and s.status = 'accepted'
                and s.shared_with_id = new.user_id
            )
          )
      ) into v_ok;
    end if;
  elsif tg_table_name = 'note_versions' then
    select exists (
      select 1 from public.notes n
      where n.id = new.note_id and n.user_id = new.user_id
    ) into v_ok;
  else
    v_ok := true;
  end if;

  if not coalesce(v_ok, false) then
    raise exception 'Referenced parent does not belong to the row owner';
  end if;
  return new;
end;
$$;

do $$
declare
  t text;
  child_tables text[] := array[
    'goal_events','habit_logs','milestones','quotes','transactions',
    'tasks','goals','note_versions'
  ];
begin
  foreach t in array child_tables loop
    if exists (
      select 1 from information_schema.tables
      where table_schema = 'public' and table_name = t
    ) then
      execute format('drop trigger if exists trg_parent_ownership on public.%I', t);
      execute format(
        'create trigger trg_parent_ownership before insert or update on public.%I '
        'for each row execute function public.kairo_assert_parent_ownership()', t);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Note versions: parent-scoped policies, pruning scoped to owner,
--    and a direct-insert flood cap.
-- ---------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'note_versions'
  loop
    execute format('drop policy if exists %I on public.note_versions', r.policyname);
  end loop;
end $$;

create policy "select_own_note_versions" on public.note_versions
  for select using (
    auth.uid() = user_id
    and exists (
      select 1 from public.notes n
      where n.id = note_versions.note_id and n.user_id = auth.uid()
    )
  );
create policy "insert_own_note_versions" on public.note_versions
  for insert with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.notes n
      where n.id = note_versions.note_id and n.user_id = auth.uid()
    )
  );
create policy "delete_own_note_versions" on public.note_versions
  for delete using (auth.uid() = user_id);
-- No UPDATE policy: versions are immutable snapshots.

create or replace function public.kairo_note_version_flood_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if coalesce(current_setting('kairo.system_note_version', true), '') = '1' then
    return new;
  end if;
  if char_length(coalesce(new.title, '')) > 500
     or char_length(coalesce(new.content, '')) > 200000 then
    raise exception 'Note version snapshot too large';
  end if;
  -- The automatic snapshot trigger writes at most once per 5 minutes per
  -- note; direct client inserts get the same hourly ceiling per user.
  if auth.uid() is not null and (
    select count(*) from public.note_versions
    where user_id = new.user_id
      and created_at > now() - interval '1 hour'
  ) >= 120 then
    raise exception 'Too many note versions; try again later';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_note_version_flood_guard on public.note_versions;
create trigger trg_note_version_flood_guard
  before insert on public.note_versions
  for each row execute function public.kairo_note_version_flood_guard();

-- Pruning is scoped to (note_id, user_id) so one user's versions can never
-- prune another user's, even if legacy polluted rows exist.
create or replace function public.record_note_version()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_last_snapshot timestamptz;
begin
  if (old.content is not distinct from new.content)
     and (old.title is not distinct from new.title) then
    return new;
  end if;

  select created_at into v_last_snapshot
  from public.note_versions
  where note_id = new.id and user_id = new.user_id
  order by created_at desc
  limit 1;

  if v_last_snapshot is null or (now() - v_last_snapshot) > interval '5 minutes' then
    perform set_config('kairo.system_note_version', '1', true);
    insert into public.note_versions (note_id, user_id, title, content, created_at)
    values (old.id, old.user_id, left(old.title, 500),
            left(coalesce(old.content, ''), 200000), now());
    perform set_config('kairo.system_note_version', '', true);

    delete from public.note_versions
    where note_id = new.id
      and user_id = new.user_id
      and id not in (
        select id from public.note_versions
        where note_id = new.id and user_id = new.user_id
        order by created_at desc
        limit 30
      );
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Profile protected fields.
--    username / username_changed_at may only change through set_username()
--    (which sets a transaction-local flag the guard trigger honours).
--    Column privileges provide a second layer for direct PostgREST writes.
-- ---------------------------------------------------------------------------
create or replace function public.kairo_guard_profile_fields()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null
     and coalesce(current_setting('kairo.allow_username_change', true), '') <> '1' then
    if tg_op = 'INSERT' then
      if new.username is not null or new.username_changed_at is not null then
        raise exception 'Username must be set through the username flow';
      end if;
      new.created_at := now();
      new.updated_at := now();
    else
      if new.username is distinct from old.username
         or new.username_changed_at is distinct from old.username_changed_at
         or new.created_at is distinct from old.created_at then
        raise exception 'Protected profile fields cannot be changed directly';
      end if;
    end if;
  end if;

  if (tg_op = 'INSERT' or new.display_name is distinct from old.display_name)
     and new.display_name is not null and char_length(new.display_name) > 80 then
    raise exception 'Display name too long';
  end if;
  if (tg_op = 'INSERT' or new.avatar_url is distinct from old.avatar_url)
     and new.avatar_url is not null and (
    char_length(new.avatar_url) > 262144
    or not (new.avatar_url like 'https://%' or new.avatar_url like 'data:image/%')
  ) then
    raise exception 'Invalid avatar URL';
  end if;
  if (tg_op = 'INSERT' or new.timezone is distinct from old.timezone)
     and new.timezone is not null and char_length(new.timezone) > 64 then
    raise exception 'Invalid timezone';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_profile_fields on public.user_profiles;
create trigger trg_guard_profile_fields
  before insert or update on public.user_profiles
  for each row execute function public.kairo_guard_profile_fields();

revoke insert, update on table public.user_profiles from authenticated;
grant insert (id, display_name, avatar_url, timezone, onboarded)
  on table public.user_profiles to authenticated;
grant update (display_name, avatar_url, timezone, onboarded, updated_at)
  on table public.user_profiles to authenticated;

-- set_username: same rules as before (format, reserved, 30-day throttle,
-- uniqueness) plus profile-row creation and the guard-trigger flag.
create or replace function public.set_username(p_username text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_clean text := lower(trim(coalesce(p_username, '')));
  v_last_changed timestamptz;
begin
  if v_me is null then
    raise exception 'Authentication required';
  end if;
  if v_clean !~ '^[a-z0-9_]{3,20}$' then
    raise exception 'Username must be 3-20 characters long and contain only lowercase letters, numbers, and underscores';
  end if;
  if exists (select 1 from public.reserved_usernames
             where lower(username) = v_clean) then
    raise exception 'This username is reserved and cannot be claimed';
  end if;

  select username_changed_at into v_last_changed
  from public.user_profiles where id = v_me for update;

  if v_last_changed is not null
     and (now() - v_last_changed) < interval '30 days' then
    raise exception 'Usernames can only be changed once every 30 days';
  end if;
  if exists (select 1 from public.user_profiles
             where lower(username) = v_clean and id <> v_me) then
    raise exception 'Username is already taken';
  end if;

  perform set_config('kairo.allow_username_change', '1', true);
  insert into public.user_profiles (id, username, username_changed_at, updated_at)
  values (v_me, v_clean, now(), now())
  on conflict (id) do update
    set username = excluded.username,
        username_changed_at = excluded.username_changed_at,
        updated_at = excluded.updated_at;
  perform set_config('kairo.allow_username_change', '', true);

  return v_clean;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Messaging hardening.
-- ---------------------------------------------------------------------------

-- Attachment schema validator. Mirrors src/lib/attachmentUtils.ts snapshots:
--   {type:'note'|'task'|'inbox_item', schema_version:1, snapshot:{...}}
-- Unknown keys are rejected so snapshots cannot smuggle pin_hash / user_id.
create or replace function public.kairo_is_valid_message_attachment(p_attachment jsonb)
returns boolean
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_type text;
  v_snapshot jsonb;
  v_key text;
begin
  if p_attachment is null or jsonb_typeof(p_attachment) <> 'object' then
    return false;
  end if;
  if pg_column_size(p_attachment) > 102400 then
    return false;
  end if;
  for v_key in select jsonb_object_keys(p_attachment) loop
    if v_key not in ('type', 'schema_version', 'snapshot') then
      return false;
    end if;
  end loop;
  v_type := p_attachment ->> 'type';
  if v_type not in ('note', 'task', 'inbox_item') then
    return false;
  end if;
  if (p_attachment -> 'schema_version') is distinct from '1'::jsonb then
    return false;
  end if;
  v_snapshot := p_attachment -> 'snapshot';
  if v_snapshot is null or jsonb_typeof(v_snapshot) <> 'object' then
    return false;
  end if;
  if v_snapshot ? 'pin_hash' or v_snapshot ? 'user_id' or v_snapshot ? 'id' then
    return false;
  end if;

  if v_type = 'note' then
    for v_key in select jsonb_object_keys(v_snapshot) loop
      if v_key not in ('title', 'content', 'word_count', 'tags') then
        return false;
      end if;
    end loop;
    if jsonb_typeof(v_snapshot -> 'title') is distinct from 'string'
       or char_length(v_snapshot ->> 'title') > 500
       or jsonb_typeof(v_snapshot -> 'content') is distinct from 'string'
       or char_length(v_snapshot ->> 'content') > 50000 then
      return false;
    end if;
    if v_snapshot ? 'word_count'
       and jsonb_typeof(v_snapshot -> 'word_count') <> 'number' then
      return false;
    end if;
    if v_snapshot ? 'tags' and (
      jsonb_typeof(v_snapshot -> 'tags') <> 'array'
      or jsonb_array_length(v_snapshot -> 'tags') > 20
    ) then
      return false;
    end if;
  elsif v_type = 'task' then
    for v_key in select jsonb_object_keys(v_snapshot) loop
      if v_key not in ('title', 'priority', 'date') then
        return false;
      end if;
    end loop;
    if jsonb_typeof(v_snapshot -> 'title') is distinct from 'string'
       or char_length(v_snapshot ->> 'title') > 500 then
      return false;
    end if;
    if v_snapshot ? 'priority'
       and jsonb_typeof(v_snapshot -> 'priority') not in ('number', 'null') then
      return false;
    end if;
    if v_snapshot ? 'date'
       and jsonb_typeof(v_snapshot -> 'date') not in ('string', 'null') then
      return false;
    end if;
  else -- inbox_item
    for v_key in select jsonb_object_keys(v_snapshot) loop
      if v_key not in ('text', 'type') then
        return false;
      end if;
    end loop;
    if jsonb_typeof(v_snapshot -> 'text') is distinct from 'string'
       or char_length(v_snapshot ->> 'text') > 4000 then
      return false;
    end if;
    if v_snapshot ? 'type'
       and jsonb_typeof(v_snapshot -> 'type') <> 'string' then
      return false;
    end if;
  end if;

  return true;
end;
$$;

alter table public.messages drop constraint if exists message_attachment_safety;
alter table public.messages
  add constraint message_attachment_safety
  check (
    attachment is null
    or public.kairo_is_valid_message_attachment(attachment)
  ) not valid;
-- NOT VALID: enforced for new/updated rows immediately; run
--   alter table public.messages validate constraint message_attachment_safety;
-- after cleaning any legacy rows that predate the snapshot schema.

-- send_message: idempotency is scoped to (sender, conversation, payload).
-- Reusing a UUID from another conversation/sender returns a generic error
-- and never the other row. System messages cannot be client-created.
create or replace function public.send_message(
  p_id uuid,
  p_conversation_id uuid,
  p_kind text,
  p_body text default null,
  p_attachment jsonb default null,
  p_reply_to uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_recipient uuid;
  v_existing public.messages%rowtype;
  v_result public.messages%rowtype;
begin
  if v_me is null then
    raise exception 'Authentication required';
  end if;
  if p_id is null or p_conversation_id is null then
    raise exception 'Invalid message';
  end if;
  if p_kind not in ('text', 'attachment') then
    raise exception 'Invalid message kind';
  end if;
  if p_body is not null and char_length(p_body) > 4000 then
    raise exception 'Message too long';
  end if;
  if p_kind = 'text' then
    if p_body is null or trim(p_body) = '' then
      raise exception 'Message body required';
    end if;
    if p_attachment is not null then
      raise exception 'Text messages cannot carry attachments';
    end if;
  else
    if not public.kairo_is_valid_message_attachment(p_attachment) then
      raise exception 'Invalid attachment';
    end if;
  end if;

  if not exists (
    select 1 from public.conversation_members
    where conversation_id = p_conversation_id and user_id = v_me
  ) then
    raise exception 'You are not a member of this conversation';
  end if;

  -- Idempotent replay: only the identical message from the same sender in
  -- the same conversation may be returned.
  select * into v_existing from public.messages where id = p_id;
  if found then
    if v_existing.sender_id = v_me
       and v_existing.conversation_id = p_conversation_id
       and v_existing.kind = p_kind
       and v_existing.body is not distinct from p_body
       and v_existing.attachment is not distinct from p_attachment
       and v_existing.reply_to is not distinct from p_reply_to then
      return to_jsonb(v_existing);
    end if;
    raise exception 'Message id already used';
  end if;

  if p_reply_to is not null and not exists (
    select 1 from public.messages
    where id = p_reply_to
      and conversation_id = p_conversation_id
      and deleted_at is null
  ) then
    raise exception 'Invalid reply target';
  end if;

  -- Direct conversations: friendship must still hold and no blocks.
  select user_id into v_recipient
  from public.conversation_members
  where conversation_id = p_conversation_id and user_id <> v_me
  limit 1;

  if v_recipient is not null then
    if not exists (
      select 1 from public.friendships
      where user_a = least(v_me, v_recipient)
        and user_b = greatest(v_me, v_recipient)
    ) then
      raise exception 'Sending disabled: recipient is no longer on your friends list';
    end if;
    if exists (
      select 1 from public.blocks
      where (blocker = v_me and blocked = v_recipient)
         or (blocker = v_recipient and blocked = v_me)
    ) then
      raise exception 'Sending disabled: user is blocked';
    end if;
  end if;

  -- Flood cap: 60 new messages per minute per sender.
  if (select count(*) from public.messages
      where sender_id = v_me
        and created_at > now() - interval '1 minute') >= 60 then
    raise exception 'Too many messages; try again later';
  end if;

  insert into public.messages (
    id, conversation_id, sender_id, kind, body, attachment, reply_to, created_at
  ) values (
    p_id, p_conversation_id, v_me, p_kind, p_body, p_attachment, p_reply_to, now()
  )
  on conflict (id) do nothing
  returning * into v_result;

  if v_result.id is null then
    -- Lost a concurrent insert race; apply the same replay rules.
    select * into v_existing from public.messages where id = p_id;
    if found
       and v_existing.sender_id = v_me
       and v_existing.conversation_id = p_conversation_id
       and v_existing.kind = p_kind
       and v_existing.body is not distinct from p_body
       and v_existing.attachment is not distinct from p_attachment
       and v_existing.reply_to is not distinct from p_reply_to then
      return to_jsonb(v_existing);
    end if;
    raise exception 'Message id already used';
  end if;

  update public.conversations
  set last_message_at = v_result.created_at
  where id = p_conversation_id;

  update public.conversation_members
  set hidden = false,
      last_read_at = case when user_id = v_me
                          then v_result.created_at else last_read_at end
  where conversation_id = p_conversation_id;

  return to_jsonb(v_result);
end;
$$;

-- Pagination is capped at 100 rows regardless of the requested limit.
create or replace function public.get_conversation_messages(
  p_conversation_id uuid,
  p_limit int default 50,
  p_before timestamptz default null
)
returns table (
  id uuid,
  conversation_id uuid,
  sender_id uuid,
  kind text,
  body text,
  attachment jsonb,
  reply_to uuid,
  created_at timestamptz,
  edited_at timestamptz,
  deleted_at timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100);
begin
  if v_me is null then
    raise exception 'Authentication required';
  end if;
  if not exists (
    select 1 from public.conversation_members
    where conversation_id = p_conversation_id and user_id = v_me
  ) then
    raise exception 'Access denied';
  end if;

  return query
  select m.id, m.conversation_id, m.sender_id, m.kind, m.body,
         m.attachment, m.reply_to, m.created_at, m.edited_at, m.deleted_at
  from public.messages m
  where m.conversation_id = p_conversation_id
    and (p_before is null or m.created_at < p_before)
  order by m.created_at desc, m.id desc
  limit v_limit;
end;
$$;

create or replace function public.edit_message(
  p_message_id uuid,
  p_new_body text
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_msg public.messages%rowtype;
begin
  if v_me is null then
    raise exception 'Authentication required';
  end if;
  if p_new_body is null or trim(p_new_body) = ''
     or char_length(p_new_body) > 4000 then
    raise exception 'Invalid message body';
  end if;

  select * into v_msg from public.messages where id = p_message_id;
  if not found or v_msg.sender_id <> v_me then
    raise exception 'Message not found';
  end if;
  if v_msg.kind <> 'text' or v_msg.deleted_at is not null then
    raise exception 'This message cannot be edited';
  end if;
  if (now() - v_msg.created_at) > interval '15 minutes' then
    raise exception 'Messages can only be edited within 15 minutes of sending';
  end if;

  update public.messages
  set body = p_new_body, edited_at = now()
  where id = p_message_id;
  return true;
end;
$$;

-- Unsend: generic error so message existence is not disclosed to
-- non-senders.
create or replace function public.unsend_message(p_message_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_updated int;
begin
  if v_me is null then
    raise exception 'Authentication required';
  end if;
  update public.messages
  set deleted_at = now(), body = null, attachment = null
  where id = p_message_id and sender_id = v_me and deleted_at is null;
  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    raise exception 'Message not found';
  end if;
  return true;
end;
$$;

-- Notification previews are generic (no message body) and localized from
-- the recipient's user_settings.locale.
create or replace function public.trigger_message_notification()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sender_name text;
  v_recipient record;
  v_locale text;
  v_body text;
begin
  if new.sender_id is null or new.kind = 'system' then
    return new;
  end if;

  select coalesce(nullif(trim(display_name), ''),
                  '@' || coalesce(username, 'Someone'))
  into v_sender_name
  from public.user_profiles
  where id = new.sender_id;
  v_sender_name := coalesce(v_sender_name, 'Someone');

  for v_recipient in
    select user_id, muted
    from public.conversation_members
    where conversation_id = new.conversation_id
      and user_id <> new.sender_id
  loop
    if not v_recipient.muted then
      select locale into v_locale
      from public.user_settings
      where user_id = v_recipient.user_id;
      if v_locale = 'fr' then
        v_body := case when new.kind = 'attachment'
                       then 'Vous a envoyé une pièce jointe'
                       else 'Vous a envoyé un message' end;
      else
        v_body := case when new.kind = 'attachment'
                       then 'Sent you an attachment'
                       else 'Sent you a message' end;
      end if;

      perform public.notify(
        v_recipient.user_id,
        'message.received',
        jsonb_build_object(
          'title', v_sender_name,
          'body', v_body,
          'sender_name', v_sender_name,
          'action_url', '/messages/' || new.conversation_id::text,
          'conversation_id', new.conversation_id,
          'message_id', new.id
        )
      );
    end if;
  end loop;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Finance: atomic balance/transfer RPCs.
--
-- Semantics (matching the existing client model):
--   * wallets.balance is a stored balance; income adds, expense subtracts,
--     adjustment adds its signed amount.
--   * A transfer is a paired expense (source) + income (destination), both
--     category='transfer', so reporting that excludes category='transfer'
--     is unaffected. Both wallets must share a currency: there is no FX
--     rate in the schema, so cross-currency transfers are rejected rather
--     than silently moving the same nominal amount.
--   * Idempotency keys make retries safe: replaying the same key returns
--     the original result without moving money twice.
--   * These RPCs are the supported write path for MCP/server callers. The
--     offline client still writes transactions+wallets via the outbox;
--     coordinator should migrate it to these RPCs when online.
-- ---------------------------------------------------------------------------
alter table public.transactions
  add column if not exists idempotency_key text,
  add column if not exists transfer_group_id uuid;

create unique index if not exists transactions_user_idempotency_uidx
  on public.transactions (user_id, idempotency_key)
  where idempotency_key is not null;

-- Signed adjustments must be representable; income/expense stay positive.
do $$
declare r record;
begin
  for r in
    select conname from pg_constraint
    where conrelid = 'public.transactions'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%amount%'
      and pg_get_constraintdef(oid) not ilike '%type%'
  loop
    execute format('alter table public.transactions drop constraint %I', r.conname);
  end loop;
  if not exists (
    select 1 from pg_constraint
    where conname = 'transactions_amount_sign_check'
      and conrelid = 'public.transactions'::regclass
  ) then
    alter table public.transactions
      add constraint transactions_amount_sign_check
      check (
        (type = 'adjustment' and amount <> 0)
        or (type in ('income', 'expense') and amount > 0)
      ) not valid;
  end if;
end $$;

create or replace function public.record_wallet_transaction(
  p_id uuid,
  p_wallet_id uuid,
  p_type text,
  p_amount numeric,
  p_category text,
  p_date date default current_date,
  p_description text default null,
  p_method text default 'card'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_wallet public.wallets%rowtype;
  v_existing public.transactions%rowtype;
  v_tx public.transactions%rowtype;
  v_amount numeric := round(coalesce(p_amount, 0), 2);
  v_diff numeric;
begin
  if v_me is null then
    raise exception 'Authentication required';
  end if;
  if p_id is null or p_wallet_id is null
     or p_type not in ('income', 'expense', 'adjustment')
     or p_category is null or trim(p_category) = ''
     or char_length(p_category) > 100
     or p_date is null then
    raise exception 'Invalid transaction';
  end if;
  if p_type = 'adjustment' then
    if v_amount = 0 or abs(v_amount) > 999999999.99 then
      raise exception 'Invalid amount';
    end if;
  elsif v_amount <= 0 or v_amount > 999999999.99 then
    raise exception 'Invalid amount';
  end if;

  select * into v_existing from public.transactions where id = p_id;
  if found then
    if v_existing.user_id = v_me then
      return jsonb_build_object('transaction', to_jsonb(v_existing), 'replayed', true);
    end if;
    raise exception 'Transaction id already used';
  end if;

  select * into v_wallet
  from public.wallets
  where id = p_wallet_id and user_id = v_me and deleted_at is null
  for update;
  if not found then
    raise exception 'Wallet not found';
  end if;

  v_diff := case p_type
              when 'income' then v_amount
              when 'expense' then -v_amount
              else v_amount
            end;

  insert into public.transactions (
    id, user_id, date, type, amount, category, method, description, wallet_id
  ) values (
    p_id, v_me, p_date, p_type, v_amount, trim(p_category),
    coalesce(nullif(trim(p_method), ''), 'card'),
    nullif(trim(coalesce(p_description, '')), ''),
    p_wallet_id
  )
  returning * into v_tx;

  update public.wallets
  set balance = coalesce(balance, 0) + v_diff, updated_at = now()
  where id = p_wallet_id
  returning * into v_wallet;

  return jsonb_build_object(
    'transaction', to_jsonb(v_tx),
    'wallet', to_jsonb(v_wallet),
    'replayed', false
  );
end;
$$;

create or replace function public.adjust_wallet_balance(
  p_wallet_id uuid,
  p_new_balance numeric,
  p_date date default current_date,
  p_description text default null,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_wallet public.wallets%rowtype;
  v_existing public.transactions%rowtype;
  v_tx public.transactions%rowtype;
  v_new numeric := round(coalesce(p_new_balance, 0), 2);
  v_diff numeric;
begin
  if v_me is null then
    raise exception 'Authentication required';
  end if;
  if p_wallet_id is null or abs(v_new) > 999999999999.99 then
    raise exception 'Invalid balance adjustment';
  end if;
  if p_idempotency_key is not null then
    if char_length(p_idempotency_key) > 200 then
      raise exception 'Invalid idempotency key';
    end if;
    select * into v_existing
    from public.transactions
    where user_id = v_me and idempotency_key = p_idempotency_key;
    if found then
      select * into v_wallet from public.wallets where id = p_wallet_id;
      return jsonb_build_object(
        'transaction', to_jsonb(v_existing),
        'wallet', to_jsonb(v_wallet),
        'replayed', true
      );
    end if;
  end if;

  select * into v_wallet
  from public.wallets
  where id = p_wallet_id and user_id = v_me and deleted_at is null
  for update;
  if not found then
    raise exception 'Wallet not found';
  end if;

  v_diff := v_new - coalesce(v_wallet.balance, 0);
  if v_diff = 0 then
    return jsonb_build_object(
      'transaction', null, 'wallet', to_jsonb(v_wallet), 'replayed', false);
  end if;

  insert into public.transactions (
    user_id, date, type, amount, category, method, description, wallet_id,
    idempotency_key
  ) values (
    v_me, coalesce(p_date, current_date), 'adjustment', v_diff, 'adjustment',
    'adjustment',
    coalesce(nullif(trim(coalesce(p_description, '')), ''),
             'Balance adjustment'),
    p_wallet_id, p_idempotency_key
  )
  returning * into v_tx;

  update public.wallets
  set balance = v_new, updated_at = now()
  where id = p_wallet_id
  returning * into v_wallet;

  return jsonb_build_object(
    'transaction', to_jsonb(v_tx),
    'wallet', to_jsonb(v_wallet),
    'replayed', false
  );
end;
$$;

create or replace function public.transfer_between_wallets(
  p_from_wallet_id uuid,
  p_to_wallet_id uuid,
  p_amount numeric,
  p_date date default current_date,
  p_description text default null,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_from public.wallets%rowtype;
  v_to public.wallets%rowtype;
  v_amount numeric := round(coalesce(p_amount, 0), 2);
  v_group uuid := gen_random_uuid();
  v_out public.transactions%rowtype;
  v_in public.transactions%rowtype;
  v_key_out text;
  v_key_in text;
begin
  if v_me is null then
    raise exception 'Authentication required';
  end if;
  if p_from_wallet_id is null or p_to_wallet_id is null
     or p_from_wallet_id = p_to_wallet_id
     or v_amount <= 0 or v_amount > 999999999.99 then
    raise exception 'Invalid transfer';
  end if;
  if p_idempotency_key is not null and char_length(p_idempotency_key) > 180 then
    raise exception 'Invalid idempotency key';
  end if;
  v_key_out := case when p_idempotency_key is null then null
                    else p_idempotency_key || ':out' end;
  v_key_in := case when p_idempotency_key is null then null
                   else p_idempotency_key || ':in' end;

  if v_key_out is not null then
    select * into v_out
    from public.transactions
    where user_id = v_me and idempotency_key = v_key_out;
    if found then
      select * into v_in
      from public.transactions
      where user_id = v_me and idempotency_key = v_key_in;
      select * into v_from from public.wallets where id = p_from_wallet_id;
      select * into v_to from public.wallets where id = p_to_wallet_id;
      return jsonb_build_object(
        'transfer_group_id', v_out.transfer_group_id,
        'outgoing', to_jsonb(v_out),
        'incoming', to_jsonb(v_in),
        'from_wallet', to_jsonb(v_from),
        'to_wallet', to_jsonb(v_to),
        'replayed', true
      );
    end if;
  end if;

  -- Lock both wallets in id order to avoid deadlocks between opposite
  -- concurrent transfers.
  perform 1 from public.wallets
  where id in (p_from_wallet_id, p_to_wallet_id)
    and user_id = v_me and deleted_at is null
  order by id
  for update;

  select * into v_from from public.wallets
  where id = p_from_wallet_id and user_id = v_me and deleted_at is null;
  select * into v_to from public.wallets
  where id = p_to_wallet_id and user_id = v_me and deleted_at is null;
  if v_from.id is null or v_to.id is null then
    raise exception 'Wallet not found';
  end if;
  if coalesce(v_from.archived, false) or coalesce(v_to.archived, false) then
    raise exception 'Cannot transfer to or from an archived wallet';
  end if;
  if upper(coalesce(v_from.currency, '')) <> upper(coalesce(v_to.currency, '')) then
    raise exception 'Cross-currency transfers are not supported';
  end if;

  insert into public.transactions (
    user_id, date, type, amount, category, method, description, wallet_id,
    transfer_to_wallet_id, idempotency_key, transfer_group_id
  ) values (
    v_me, coalesce(p_date, current_date), 'expense', v_amount, 'transfer',
    'transfer',
    coalesce(nullif(trim(coalesce(p_description, '')), ''),
             'Transfer to ' || v_to.name),
    p_from_wallet_id, p_to_wallet_id, v_key_out, v_group
  )
  returning * into v_out;

  insert into public.transactions (
    user_id, date, type, amount, category, method, description, wallet_id,
    transfer_to_wallet_id, idempotency_key, transfer_group_id
  ) values (
    v_me, coalesce(p_date, current_date), 'income', v_amount, 'transfer',
    'transfer',
    coalesce(nullif(trim(coalesce(p_description, '')), ''),
             'Transfer from ' || v_from.name),
    p_to_wallet_id, p_from_wallet_id, v_key_in, v_group
  )
  returning * into v_in;

  update public.wallets
  set balance = coalesce(balance, 0) - v_amount, updated_at = now()
  where id = p_from_wallet_id
  returning * into v_from;

  update public.wallets
  set balance = coalesce(balance, 0) + v_amount, updated_at = now()
  where id = p_to_wallet_id
  returning * into v_to;

  return jsonb_build_object(
    'transfer_group_id', v_group,
    'outgoing', to_jsonb(v_out),
    'incoming', to_jsonb(v_in),
    'from_wallet', to_jsonb(v_from),
    'to_wallet', to_jsonb(v_to),
    'replayed', false
  );
end;
$$;

-- Reconciliation report. wallets.balance includes an opening balance that
-- was never recorded as a transaction, so the ledger sum cannot by itself
-- prove the stored balance; implied_opening_balance is the difference.
-- This RPC never mutates balances.
create or replace function public.wallet_balance_reconciliation(p_wallet_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_wallet public.wallets%rowtype;
  v_ledger numeric;
  v_count bigint;
begin
  if v_me is null then
    raise exception 'Authentication required';
  end if;
  select * into v_wallet
  from public.wallets
  where id = p_wallet_id and user_id = v_me;
  if not found then
    raise exception 'Wallet not found';
  end if;

  select coalesce(sum(case type
                        when 'income' then amount
                        when 'expense' then -amount
                        else amount
                      end), 0),
         count(*)
  into v_ledger, v_count
  from public.transactions
  where wallet_id = p_wallet_id
    and user_id = v_me
    and deleted_at is null;

  return jsonb_build_object(
    'wallet_id', p_wallet_id,
    'currency', v_wallet.currency,
    'stored_balance', coalesce(v_wallet.balance, 0),
    'ledger_sum', v_ledger,
    'implied_opening_balance', coalesce(v_wallet.balance, 0) - v_ledger,
    'transaction_count', v_count
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. Natural-key upserts for daily_records (user_id, date) and
--    habit_logs (goal_id, date).
--
-- Semantics: the natural key is the identity. A second device creating the
-- same day/log converges on the existing row instead of violating the
-- unique constraint or creating a duplicate. Only keys present in the
-- patch are changed (daily_records); omitted fields keep existing values.
-- Upserting a tombstoned row resurrects it (deleted_at := null).
-- p_expected_updated_at, when given, is an optimistic-concurrency guard:
-- a mismatch raises 'conflict' instead of overwriting newer data.
-- ---------------------------------------------------------------------------
create unique index if not exists daily_records_user_date_uidx
  on public.daily_records (user_id, date);
create unique index if not exists habit_logs_goal_date_uidx
  on public.habit_logs (goal_id, date);

create or replace function public.upsert_daily_record(
  p_date date,
  p_patch jsonb,
  p_expected_updated_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_key text;
  v_row public.daily_records%rowtype;
  v_allowed text[] := array[
    'mood','intent','reflections','energy_am','energy_pm','gratitude',
    'win_of_day','went_well','do_differently','tomorrow_focus',
    'morning_complete','evening_complete','day_score','journal'
  ];
begin
  if v_me is null then
    raise exception 'Authentication required';
  end if;
  if p_date is null or p_patch is null or jsonb_typeof(p_patch) <> 'object'
     or pg_column_size(p_patch) > 65536 then
    raise exception 'Invalid daily record patch';
  end if;
  for v_key in select jsonb_object_keys(p_patch) loop
    if not (v_key = any (v_allowed)) then
      raise exception 'Unknown daily record field: %', v_key;
    end if;
  end loop;
  -- Range/type validation for the constrained fields.
  if (p_patch ? 'mood' and jsonb_typeof(p_patch -> 'mood') not in ('number', 'null'))
     or (p_patch ? 'energy_am' and jsonb_typeof(p_patch -> 'energy_am') not in ('number', 'null'))
     or (p_patch ? 'energy_pm' and jsonb_typeof(p_patch -> 'energy_pm') not in ('number', 'null'))
     or (p_patch ? 'day_score' and jsonb_typeof(p_patch -> 'day_score') not in ('number', 'null'))
     or (p_patch ? 'morning_complete' and jsonb_typeof(p_patch -> 'morning_complete') <> 'boolean')
     or (p_patch ? 'evening_complete' and jsonb_typeof(p_patch -> 'evening_complete') <> 'boolean')
     or (p_patch ? 'gratitude' and jsonb_typeof(p_patch -> 'gratitude') <> 'array')
     or (p_patch ? 'reflections' and jsonb_typeof(p_patch -> 'reflections') <> 'object') then
    raise exception 'Invalid daily record field type';
  end if;
  if coalesce((p_patch ->> 'mood')::numeric, 3) not between 1 and 5
     or coalesce((p_patch ->> 'energy_am')::numeric, 3) not between 1 and 5
     or coalesce((p_patch ->> 'energy_pm')::numeric, 3) not between 1 and 5
     or coalesce((p_patch ->> 'day_score')::numeric, 0) not between 0 and 100 then
    raise exception 'Daily record value out of range';
  end if;
  if char_length(coalesce(p_patch ->> 'journal', '')) > 50000
     or char_length(coalesce(p_patch ->> 'intent', '')) > 2000
     or char_length(coalesce(p_patch ->> 'win_of_day', '')) > 280 then
    raise exception 'Daily record text too long';
  end if;

  select * into v_row
  from public.daily_records
  where user_id = v_me and date = p_date
  for update;

  if found and p_expected_updated_at is not null
     and v_row.updated_at is distinct from p_expected_updated_at then
    raise exception 'conflict: daily record changed since it was read';
  end if;

  insert into public.daily_records (
    user_id, date, mood, intent, reflections, energy_am, energy_pm,
    gratitude, win_of_day, went_well, do_differently, tomorrow_focus,
    morning_complete, evening_complete, day_score, journal
  ) values (
    v_me, p_date,
    (p_patch ->> 'mood')::smallint,
    p_patch ->> 'intent',
    coalesce(p_patch -> 'reflections', '{}'::jsonb),
    (p_patch ->> 'energy_am')::smallint,
    (p_patch ->> 'energy_pm')::smallint,
    coalesce(p_patch -> 'gratitude', '[]'::jsonb),
    p_patch ->> 'win_of_day',
    p_patch ->> 'went_well',
    p_patch ->> 'do_differently',
    p_patch ->> 'tomorrow_focus',
    coalesce((p_patch ->> 'morning_complete')::boolean, false),
    coalesce((p_patch ->> 'evening_complete')::boolean, false),
    coalesce((p_patch ->> 'day_score')::smallint, 0),
    p_patch ->> 'journal'
  )
  on conflict (user_id, date) do update set
    mood             = case when p_patch ? 'mood'
                            then (p_patch ->> 'mood')::smallint
                            else public.daily_records.mood end,
    intent           = case when p_patch ? 'intent'
                            then p_patch ->> 'intent'
                            else public.daily_records.intent end,
    reflections      = case when p_patch ? 'reflections'
                            then p_patch -> 'reflections'
                            else public.daily_records.reflections end,
    energy_am        = case when p_patch ? 'energy_am'
                            then (p_patch ->> 'energy_am')::smallint
                            else public.daily_records.energy_am end,
    energy_pm        = case when p_patch ? 'energy_pm'
                            then (p_patch ->> 'energy_pm')::smallint
                            else public.daily_records.energy_pm end,
    gratitude        = case when p_patch ? 'gratitude'
                            then p_patch -> 'gratitude'
                            else public.daily_records.gratitude end,
    win_of_day       = case when p_patch ? 'win_of_day'
                            then p_patch ->> 'win_of_day'
                            else public.daily_records.win_of_day end,
    went_well        = case when p_patch ? 'went_well'
                            then p_patch ->> 'went_well'
                            else public.daily_records.went_well end,
    do_differently   = case when p_patch ? 'do_differently'
                            then p_patch ->> 'do_differently'
                            else public.daily_records.do_differently end,
    tomorrow_focus   = case when p_patch ? 'tomorrow_focus'
                            then p_patch ->> 'tomorrow_focus'
                            else public.daily_records.tomorrow_focus end,
    morning_complete = case when p_patch ? 'morning_complete'
                            then (p_patch ->> 'morning_complete')::boolean
                            else public.daily_records.morning_complete end,
    evening_complete = case when p_patch ? 'evening_complete'
                            then (p_patch ->> 'evening_complete')::boolean
                            else public.daily_records.evening_complete end,
    day_score        = case when p_patch ? 'day_score'
                            then (p_patch ->> 'day_score')::smallint
                            else public.daily_records.day_score end,
    journal          = case when p_patch ? 'journal'
                            then p_patch ->> 'journal'
                            else public.daily_records.journal end,
    deleted_at       = null,
    updated_at       = now()
  returning * into v_row;

  return to_jsonb(v_row);
end;
$$;

create or replace function public.upsert_habit_log(
  p_goal_id uuid,
  p_date date,
  p_value numeric,
  p_note text default null,
  p_expected_updated_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_row public.habit_logs%rowtype;
begin
  if v_me is null then
    raise exception 'Authentication required';
  end if;
  if p_goal_id is null or p_date is null or p_value is null
     or abs(p_value) > 999999999.99
     or char_length(coalesce(p_note, '')) > 2000 then
    raise exception 'Invalid habit log';
  end if;
  if not exists (
    select 1 from public.goals
    where id = p_goal_id and user_id = v_me and deleted_at is null
  ) then
    raise exception 'Goal not found';
  end if;

  select * into v_row
  from public.habit_logs
  where goal_id = p_goal_id and date = p_date
  for update;

  if found and v_row.user_id <> v_me then
    raise exception 'Goal not found';
  end if;
  if found and p_expected_updated_at is not null
     and v_row.updated_at is distinct from p_expected_updated_at then
    raise exception 'conflict: habit log changed since it was read';
  end if;

  insert into public.habit_logs (user_id, goal_id, date, value, note)
  values (v_me, p_goal_id, p_date, round(p_value, 2), nullif(trim(coalesce(p_note, '')), ''))
  on conflict (goal_id, date) do update set
    value      = excluded.value,
    note       = excluded.note,
    deleted_at = null,
    updated_at = now()
  returning * into v_row;

  return to_jsonb(v_row);
end;
$$;

-- ---------------------------------------------------------------------------
-- 10. Push token lifecycle: one account per token/endpoint.
--     Registering a token transfers it away from any previous account on
--     the same device, so a signed-out user's notifications cannot keep
--     arriving for the next account (and vice versa).
-- ---------------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null,
  keys jsonb not null,
  user_agent text,
  created_at timestamptz default now()
);
alter table public.push_subscriptions enable row level security;
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'push_subscriptions'
      and policyname = 'Users manage own push subscriptions'
  ) then
    create policy "Users manage own push subscriptions"
      on public.push_subscriptions
      for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;
end $$;

drop trigger if exists trg_guard_ownership on public.push_subscriptions;
create trigger trg_guard_ownership
  before update on public.push_subscriptions
  for each row execute function public.kairo_guard_ownership_columns();

-- Dedupe existing rows, keeping the most recently seen per token/endpoint.
delete from public.devices d
using public.devices newer
where d.push_token = newer.push_token
  and (coalesce(d.last_seen_at, d.created_at), d.id)
      < (coalesce(newer.last_seen_at, newer.created_at), newer.id);
create unique index if not exists devices_push_token_uidx
  on public.devices (push_token);

do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'push_subscriptions'
  ) then
    delete from public.push_subscriptions p
    using public.push_subscriptions newer
    where p.endpoint = newer.endpoint
      and (p.created_at, p.id) < (newer.created_at, newer.id);
    create unique index if not exists push_subscriptions_endpoint_uidx
      on public.push_subscriptions (endpoint);
  end if;
end $$;

create or replace function public.register_push_token(
  p_platform text,
  p_token text,
  p_device text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_token text := trim(coalesce(p_token, ''));
begin
  if v_me is null then
    raise exception 'Authentication required';
  end if;
  if p_platform not in ('ios', 'android', 'web', 'pwa')
     or char_length(v_token) not between 10 and 4096 then
    raise exception 'Invalid push token registration';
  end if;

  delete from public.devices
  where push_token = v_token and user_id <> v_me;
  if exists (select 1 from information_schema.tables
             where table_schema = 'public' and table_name = 'fcm_tokens') then
    delete from public.fcm_tokens
    where token = v_token and user_id <> v_me;
  end if;

  insert into public.devices (user_id, platform, push_token, last_seen_at)
  values (v_me, p_platform, v_token, now())
  on conflict (push_token) do update
    set user_id = excluded.user_id,
        platform = excluded.platform,
        last_seen_at = now();

  if p_platform in ('ios', 'android') then
    insert into public.fcm_tokens (user_id, token, device)
    values (v_me, v_token, coalesce(p_device, p_platform))
    on conflict (token) do update
      set user_id = excluded.user_id,
          device = excluded.device;
  end if;

  -- Cap registered devices per user (oldest pruned).
  delete from public.devices
  where user_id = v_me
    and id not in (
      select id from public.devices
      where user_id = v_me
      order by coalesce(last_seen_at, created_at) desc
      limit 20
    );

  return jsonb_build_object('ok', true, 'platform', p_platform);
end;
$$;

create or replace function public.register_web_push(
  p_endpoint text,
  p_keys jsonb,
  p_user_agent text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_endpoint text := trim(coalesce(p_endpoint, ''));
begin
  if v_me is null then
    raise exception 'Authentication required';
  end if;
  if v_endpoint !~ '^https://[^[:space:]]+$'
     or char_length(v_endpoint) > 2048
     or p_keys is null or jsonb_typeof(p_keys) <> 'object'
     or jsonb_typeof(p_keys -> 'p256dh') <> 'string'
     or jsonb_typeof(p_keys -> 'auth') <> 'string'
     or char_length(p_keys ->> 'p256dh') > 512
     or char_length(p_keys ->> 'auth') > 512 then
    raise exception 'Invalid web push subscription';
  end if;

  delete from public.push_subscriptions
  where endpoint = v_endpoint and user_id <> v_me;
  delete from public.devices
  where push_token = v_endpoint and user_id <> v_me;

  insert into public.push_subscriptions (user_id, endpoint, keys, user_agent)
  values (v_me, v_endpoint,
          jsonb_build_object('p256dh', p_keys ->> 'p256dh',
                             'auth',   p_keys ->> 'auth'),
          left(coalesce(p_user_agent, ''), 512))
  on conflict (endpoint) do update
    set user_id = excluded.user_id,
        keys = excluded.keys,
        user_agent = excluded.user_agent;

  insert into public.devices (user_id, platform, push_token, last_seen_at)
  values (v_me, 'web', v_endpoint, now())
  on conflict (push_token) do update
    set user_id = excluded.user_id, last_seen_at = now();

  return jsonb_build_object('ok', true);
end;
$$;

-- Removes the caller's registration for a token/endpoint from every table.
create or replace function public.unregister_push_token(p_token text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_token text := trim(coalesce(p_token, ''));
begin
  if v_me is null then
    raise exception 'Authentication required';
  end if;
  if v_token = '' then
    return false;
  end if;
  delete from public.devices where user_id = v_me and push_token = v_token;
  delete from public.fcm_tokens where user_id = v_me and token = v_token;
  if exists (select 1 from information_schema.tables
             where table_schema = 'public' and table_name = 'push_subscriptions') then
    delete from public.push_subscriptions
    where user_id = v_me and endpoint = v_token;
  end if;
  return true;
end;
$$;

-- Notifications: clients may read, mark read, and delete their own rows,
-- but may not fabricate notifications (insert is notify()/service only).
do $$
declare r record;
begin
  for r in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'notifications'
  loop
    execute format('drop policy if exists %I on public.notifications', r.policyname);
  end loop;
end $$;
create policy "select_own" on public.notifications
  for select using (auth.uid() = user_id);
create policy "update_own_read_state" on public.notifications
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "delete_own" on public.notifications
  for delete using (auth.uid() = user_id);
revoke insert, update on table public.notifications from authenticated;
grant update (read, read_at) on table public.notifications to authenticated;

-- ---------------------------------------------------------------------------
-- 11. notify() / dispatch_email() hardening.
--     * notify() is internal: authenticated EXECUTE is revoked in the ACL
--       sweep below. Triggers (definer) and service-role callers only.
--     * Payloads are size-capped; action_url must be a safe relative path;
--       title/body are length-capped; recipient locale is attached for
--       localized email rendering.
--     * dispatch_email sends the dedicated internal secret header when
--       configured, and never logs recipient addresses.
-- ---------------------------------------------------------------------------
create or replace function public.get_user_email(p_user_id uuid)
returns text
language sql
security definer
stable
set search_path = auth, public, pg_temp
as $$
  select email::text from auth.users where id = p_user_id;
$$;

create or replace function public.kairo_internal_config(p_key text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_value text;
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'vault' and table_name = 'decrypted_secrets'
  ) then
    begin
      execute 'select decrypted_secret from vault.decrypted_secrets '
              'where name = $1 limit 1'
        into v_value using p_key;
    exception when others then
      v_value := null;
    end;
  end if;
  if v_value is null and exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'internal_app_config'
  ) then
    select value into v_value
    from public.internal_app_config where key = p_key limit 1;
  end if;
  return nullif(trim(coalesce(v_value, '')), '');
end;
$$;

create or replace function public.dispatch_email(
  p_user_id uuid,
  p_type text,
  p_payload jsonb
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text;
  v_func_url text;
  v_internal_secret text;
  v_service_key text;
  v_headers jsonb;
  v_locale text;
  v_variables jsonb;
begin
  v_email := public.get_user_email(p_user_id);
  if v_email is null or v_email = '' then
    return;
  end if;

  v_func_url := public.kairo_internal_config('email_function_url');
  v_internal_secret := public.kairo_internal_config('email_internal_secret');
  v_service_key := public.kairo_internal_config('email_service_key');

  if v_func_url is null
     or (v_internal_secret is null and v_service_key is null) then
    raise warning '[dispatch_email] email dispatch not configured; skipping type %', p_type;
    return;
  end if;
  if v_func_url !~ '^https://' then
    raise warning '[dispatch_email] email function URL must be https; skipping type %', p_type;
    return;
  end if;

  select locale into v_locale
  from public.user_settings where user_id = p_user_id;

  v_variables := coalesce(p_payload, '{}'::jsonb)
                 || jsonb_build_object('locale', coalesce(v_locale, 'en'));

  v_headers := jsonb_build_object('Content-Type', 'application/json');
  if v_internal_secret is not null then
    v_headers := v_headers
      || jsonb_build_object('x-kairo-internal-secret', v_internal_secret);
  else
    -- Legacy transition path; remove email_service_key once the internal
    -- secret is configured on both sides.
    v_headers := v_headers
      || jsonb_build_object('Authorization', 'Bearer ' || v_service_key);
  end if;

  perform net.http_post(
    url := v_func_url,
    headers := v_headers,
    body := jsonb_build_object(
      'to', v_email,
      'event_type', p_type,
      'locale', coalesce(v_locale, 'en'),
      'variables', v_variables
    )
  );
exception when others then
  raise warning '[dispatch_email] dispatch failed for type %', p_type;
end;
$$;

create or replace function public.notify(
  p_user_id uuid,
  p_type text,
  p_payload jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  pref_in_app boolean;
  pref_email boolean;
  pref_push boolean;
  notif_id uuid := null;
  v_title text;
  v_body text;
  v_action_url text;
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
begin
  if p_user_id is null or p_type is null
     or p_type !~ '^[a-z0-9_.]{3,100}$'
     or jsonb_typeof(v_payload) <> 'object'
     or pg_column_size(v_payload) > 8192 then
    raise exception 'Invalid notification';
  end if;
  -- No auth.uid() check here: trigger-driven notifications legitimately
  -- target other users while auth.uid() is the actor. The control is
  -- EXECUTE revocation in the ACL sweep (authenticated cannot call this).

  select np.in_app, np.email, np.push
  into pref_in_app, pref_email, pref_push
  from public.notification_preferences np
  where np.user_id = p_user_id and np.event_type = p_type;

  if not found then
    select def_in_app, def_email, def_push
    into pref_in_app, pref_email, pref_push
    from public.get_notification_defaults(p_type);
  end if;

  v_title := left(coalesce(v_payload ->> 'title', 'Kairo'), 200);
  v_body := left(coalesce(v_payload ->> 'body', ''), 1000);
  v_action_url := v_payload ->> 'action_url';
  if not public.kairo_is_safe_action_url(v_action_url) then
    v_action_url := '/';
  end if;
  v_payload := v_payload || jsonb_build_object(
    'title', v_title, 'body', v_body, 'action_url', v_action_url);

  if coalesce(pref_in_app, true) then
    insert into public.notifications (
      user_id, title, body, type, action_url, payload, read, created_at
    ) values (
      p_user_id, v_title, v_body, p_type, v_action_url, v_payload, false, now()
    )
    returning id into notif_id;
  end if;

  if coalesce(pref_email, false) then
    perform public.dispatch_email(p_user_id, p_type, v_payload);
  end if;

  return notif_id;
end;
$$;

-- Share triggers: never put the share code (or its hash) in a notification
-- payload; include the template variables the email renderer allowlists.
create or replace function public.on_share_invited()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sender_name text := 'Someone';
begin
  if new.shared_with_id is not null and new.status = 'pending' then
    select coalesce(nullif(trim(display_name), ''), 'Someone')
    into v_sender_name
    from public.user_profiles
    where id = new.shared_by;

    perform public.notify(
      new.shared_with_id,
      'share.invited',
      jsonb_build_object(
        'title', 'New Invite Received',
        'body', v_sender_name || ' invited you to collaborate on a '
                || new.item_type || '.',
        'sender_name', v_sender_name,
        'item_type', new.item_type,
        'item_id', new.item_id,
        'shared_by', new.shared_by,
        'action_url', '/profile'
      )
    );
  end if;
  return new;
end;
$$;

create or replace function public.on_share_status_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_project_title text := 'Project';
  v_member_name text := 'A member';
begin
  if tg_op = 'UPDATE' and new.status = 'accepted'
     and old.status is distinct from 'accepted' then
    if new.shared_with_id is not null then
      select coalesce(nullif(trim(display_name), ''), 'A member')
      into v_member_name
      from public.user_profiles
      where id = new.shared_with_id;
    end if;

    if new.item_type = 'project' then
      select coalesce(name, 'Project') into v_project_title
      from public.projects where id = new.item_id;

      perform public.notify(
        new.shared_by,
        'project.member_joined',
        jsonb_build_object(
          'title', 'New Project Member',
          'body', v_member_name || ' joined "' || v_project_title || '".',
          'member_name', v_member_name,
          'project_name', v_project_title,
          'action_url', '/projects',
          'project_id', new.item_id,
          'member_id', new.shared_with_id
        )
      );
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.trigger_friend_request_notification()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sender record;
  v_receiver record;
  v_name text;
begin
  if tg_op = 'INSERT' and new.status = 'pending' then
    select username, display_name into v_sender
    from public.user_profiles where id = new.from_user;
    v_name := coalesce(nullif(trim(v_sender.display_name), ''),
                       '@' || coalesce(v_sender.username, 'someone'));
    perform public.notify(
      new.to_user,
      'friend.request_received',
      jsonb_build_object(
        'title', 'Friend Request',
        'body', v_name || ' sent you a friend request.',
        'sender_name', v_name,
        'action_url', '/friends?tab=requests',
        'sender_id', new.from_user,
        'request_id', new.id
      )
    );
  elsif tg_op = 'UPDATE' and old.status = 'pending' and new.status = 'accepted' then
    select username, display_name into v_receiver
    from public.user_profiles where id = new.to_user;
    v_name := coalesce(nullif(trim(v_receiver.display_name), ''),
                       '@' || coalesce(v_receiver.username, 'someone'));
    perform public.notify(
      new.from_user,
      'friend.request_accepted',
      jsonb_build_object(
        'title', 'Friend Request Accepted',
        'body', v_name || ' accepted your friend request.',
        'friend_name', v_name,
        'action_url', '/friends',
        'friend_id', new.to_user
      )
    );
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 12. Account recovery: DB-backed rate limiting, single-use claim, audit.
--     All RPCs are service-role only (enforced in the ACL sweep).
--     Buckets are SHA-256 hashes of email/IP computed by the Edge Function;
--     raw emails/IPs are never stored here.
-- ---------------------------------------------------------------------------
alter table public.user_recovery_keys
  add column if not exists claimed_at timestamptz,
  add column if not exists claim_token uuid;

-- Gate: records the attempt, then decides. Limits: 5 attempts / 15 min and
-- 20 / day per email hash; 20 / 15 min per IP hash.
create or replace function public.recovery_attempt_gate(
  p_email_hash text,
  p_ip_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email_bucket text;
  v_ip_bucket text;
  v_email_15 int;
  v_email_day int;
  v_ip_15 int;
begin
  if p_email_hash is null or p_email_hash !~ '^[a-f0-9]{64}$'
     or p_ip_hash is null or p_ip_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid recovery gate input';
  end if;
  v_email_bucket := 'recovery_email:' || p_email_hash;
  v_ip_bucket := 'recovery_ip:' || p_ip_hash;

  insert into public.security_rate_limit_events (bucket)
  values (v_email_bucket), (v_ip_bucket);

  select count(*) into v_email_15
  from public.security_rate_limit_events
  where bucket = v_email_bucket and created_at > now() - interval '15 minutes';
  select count(*) into v_email_day
  from public.security_rate_limit_events
  where bucket = v_email_bucket and created_at > now() - interval '1 day';
  select count(*) into v_ip_15
  from public.security_rate_limit_events
  where bucket = v_ip_bucket and created_at > now() - interval '15 minutes';

  -- Opportunistic cleanup of stale buckets.
  delete from public.security_rate_limit_events
  where created_at < now() - interval '30 days'
    and bucket in (v_email_bucket, v_ip_bucket);

  if v_email_15 > 5 or v_email_day > 20 or v_ip_15 > 20 then
    return jsonb_build_object(
      'allowed', false, 'retry_after_seconds', 900);
  end if;
  return jsonb_build_object('allowed', true, 'retry_after_seconds', 0);
end;
$$;

create or replace function public.recovery_attempt_clear(p_email_hash text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_email_hash ~ '^[a-f0-9]{64}$' then
    delete from public.security_rate_limit_events
    where bucket = 'recovery_email:' || p_email_hash;
  end if;
end;
$$;

-- Claim: atomically verify the phrase hash and reserve the key for one
-- password-reset attempt. A claim expires after 5 minutes so a crashed
-- Edge Function cannot permanently burn the phrase; finalize(success)
-- deletes the key (single-use), finalize(failure) releases the claim.
create or replace function public.claim_recovery_key(
  p_user_id uuid,
  p_key_hash text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_token uuid := gen_random_uuid();
  v_updated int;
begin
  if p_user_id is null or p_key_hash is null
     or p_key_hash !~ '^[a-f0-9]{64}$' then
    return null;
  end if;
  update public.user_recovery_keys
  set claimed_at = now(), claim_token = v_token
  where user_id = p_user_id
    and lower(key_hash) = lower(p_key_hash)
    and (claimed_at is null or claimed_at < now() - interval '5 minutes');
  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    return null;
  end if;
  return v_token;
end;
$$;

create or replace function public.finalize_recovery_key(
  p_user_id uuid,
  p_claim_token uuid,
  p_success boolean
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_updated int;
begin
  if p_success then
    delete from public.user_recovery_keys
    where user_id = p_user_id and claim_token = p_claim_token;
  else
    update public.user_recovery_keys
    set claimed_at = null, claim_token = null
    where user_id = p_user_id and claim_token = p_claim_token;
  end if;
  get diagnostics v_updated = row_count;
  return v_updated > 0;
end;
$$;

-- Setting a new recovery key clears any outstanding claim (rotation).
create or replace function public.set_recovery_key_hash(p_hash text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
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
  insert into public.user_recovery_keys (
    user_id, key_hash, verified_at, updated_at, claimed_at, claim_token
  ) values (v_user_id, lower(p_hash), now(), now(), null, null)
  on conflict (user_id) do update
    set key_hash = excluded.key_hash,
        verified_at = now(),
        updated_at = now(),
        claimed_at = null,
        claim_token = null;
end;
$$;

-- ---------------------------------------------------------------------------
-- 13. Scheduled Edge Function dispatch (for pg_cron; see cron_jobs.sql).
--     Reads the base URL + internal secret from Vault/internal config so
--     cron job definitions contain no secrets or project URLs.
-- ---------------------------------------------------------------------------
create or replace function public.dispatch_edge_function(
  p_function_name text,
  p_payload jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_base_url text;
  v_secret text;
begin
  if p_function_name not in ('send-notifications', 'send-push') then
    raise exception 'Function not allowlisted for scheduled dispatch';
  end if;
  v_base_url := public.kairo_internal_config('edge_function_base_url');
  v_secret := public.kairo_internal_config('internal_edge_secret');
  if v_base_url is null or v_secret is null then
    raise warning '[dispatch_edge_function] not configured; skipping %', p_function_name;
    return;
  end if;
  if v_base_url !~ '^https://' then
    raise warning '[dispatch_edge_function] base URL must be https; skipping %', p_function_name;
    return;
  end if;
  perform net.http_post(
    url := rtrim(v_base_url, '/') || '/' || p_function_name,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-kairo-internal-secret', v_secret
    ),
    body := coalesce(p_payload, '{}'::jsonb)
  );
exception when others then
  raise warning '[dispatch_edge_function] dispatch failed for %', p_function_name;
end;
$$;

-- ---------------------------------------------------------------------------
-- 14. Function ACL + search_path sweep.
--     Every public function: EXECUTE revoked from PUBLIC and anon.
--     SECURITY DEFINER functions get a pinned search_path.
--     Authenticated EXECUTE only for the client RPC allowlist below.
--     Everything else (email helpers, notify, recovery gate/claim, audit,
--     purge, trigger functions, dispatchers) is service-role only.
--     Trigger firing does not require EXECUTE for the invoking role.
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
  v_client_rpcs text[] := array[
    -- social
    'find_user_by_username','set_username','send_friend_request',
    'respond_friend_request','cancel_friend_request','remove_friend',
    'block_user','unblock_user','get_my_friends','get_my_friend_requests',
    'get_my_blocks',
    -- messaging
    'get_or_create_direct_conversation','send_message','get_my_conversations',
    'get_conversation_messages','mark_conversation_read','unsend_message',
    'edit_message','hide_conversation','mute_conversation',
    -- sync / recovery key status
    'upsert_note','set_recovery_key_hash','has_recovery_key',
    'delete_user_account',
    -- sharing
    'create_share_code','redeem_share_code','revoke_share_code',
    -- finance / natural-key upserts
    'record_wallet_transaction','adjust_wallet_balance',
    'transfer_between_wallets','wallet_balance_reconciliation',
    'upsert_daily_record','upsert_habit_log',
    -- push registration
    'register_push_token','register_web_push','unregister_push_token'
  ];
begin
  for r in
    select p.oid::regprocedure as sig, p.proname, p.prosecdef
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      -- Skip extension-owned functions (e.g. pgcrypto installed in public).
      and not exists (
        select 1 from pg_depend d
        where d.objid = p.oid and d.deptype = 'e'
      )
  loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to service_role', r.sig);
    if r.proname = any (v_client_rpcs) then
      execute format('grant execute on function %s to authenticated', r.sig);
    else
      execute format('revoke all on function %s from authenticated', r.sig);
    end if;
    if r.prosecdef then
      if r.proname in ('get_user_email', 'get_user_id_by_email') then
        execute format(
          'alter function %s set search_path = auth, public, pg_temp', r.sig);
      else
        execute format(
          'alter function %s set search_path = public, pg_temp', r.sig);
      end if;
    end if;
  end loop;
end $$;

-- Internal config / rate-limit / audit tables stay service-role only even
-- if default privileges change later.
revoke all on table public.internal_app_config from public, anon, authenticated;
grant select, insert, update, delete
  on table public.internal_app_config to service_role;
alter table public.internal_app_config enable row level security;


-- =============================================================================
-- Post-apply verification (run manually, expect no rows from the first two):
--
--   -- Definer functions executable by anon/public or missing search_path:
--   select p.proname, p.proacl, p.proconfig
--   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'public' and p.prosecdef
--     and (p.proacl::text like '%anon=%' or p.proacl::text like '%=X%'
--          or p.proconfig is null);
--
--   -- Policies on shared_items (expect only select_own_or_recipient):
--   select policyname, cmd from pg_policies
--   where schemaname = 'public' and tablename = 'shared_items';
--
--   -- Legacy plaintext share codes remaining (expect 0):
--   select count(*) from public.shared_items where code is not null;
-- =============================================================================
