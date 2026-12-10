-- Kairo MCP: agent grants, audit log, idempotency keys, rate limiting.
--
-- Model: Supabase Auth is the OAuth 2.1 authorization server (it issues the
-- access token and carries a `client_id` claim). Supabase's own OAuth scopes
-- are OIDC scopes (openid/email/profile/phone), so Kairo-level permission
-- groups live here, keyed by (user_id, client_id), chosen by the user on the
-- /oauth/consent page before approveAuthorization() and enforced by the MCP
-- Edge Function on every tool call. Revocation = revoked_at set here AND
-- supabase.auth.oauth.revokeGrant() in Auth; the Edge Function re-reads this
-- table per request, so revocation takes effect immediately even for
-- already-issued access tokens.
--
-- IMPORTANT RLS nuance: an OAuth access token acts as the user (role
-- `authenticated`) and could otherwise call PostgREST directly. Policies
-- below therefore forbid grant *mutation* when the JWT carries a client_id
-- claim (i.e. the caller is an agent, not a first-party Kairo session), so
-- an agent cannot widen or un-revoke its own grant. Verify on staging that
-- first-party session JWTs have no client_id claim before enabling.
-- Domain-table policies are NOT changed here (see docs/mcp/SECURITY.md for
-- the direct-PostgREST limitation and the agent_scope_allows() helper
-- provided for a follow-up hardening migration).

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- agent_grants
-- ---------------------------------------------------------------------------
create table if not exists public.agent_grants (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  client_id   text not null check (char_length(client_id) between 1 and 200),
  client_name text check (client_name is null or char_length(client_name) <= 200),
  scopes      text[] not null default '{}',
  granted_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  revoked_at  timestamptz,
  expires_at  timestamptz,
  last_used_at timestamptz,
  unique (user_id, client_id),
  constraint agent_grants_scopes_valid check (
    scopes <@ array[
      'tasks:read','tasks:write','inbox:read','inbox:write',
      'notes:read','notes:write','agenda:read','agenda:write',
      'goals:read','goals:write','daily:read','daily:write',
      'finance:read','finance:write','books:read','books:write',
      'projects:read','projects:write'
    ]::text[]
  )
);

create index if not exists agent_grants_user_idx on public.agent_grants(user_id);

-- ---------------------------------------------------------------------------
-- agent_audit_log (append-only for clients; summaries only, never content)
-- ---------------------------------------------------------------------------
create table if not exists public.agent_audit_log (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  client_id   text not null check (char_length(client_id) between 1 and 200),
  tool        text not null check (char_length(tool) <= 100),
  action      text not null check (action in ('read','write')),
  status      text not null check (status in ('ok','error','denied','replayed')),
  error_code  text check (error_code is null or char_length(error_code) <= 100),
  entity_type text check (entity_type is null or char_length(entity_type) <= 50),
  entity_id   uuid,
  summary     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

create index if not exists agent_audit_log_user_created_idx
  on public.agent_audit_log(user_id, created_at desc);
create index if not exists agent_audit_log_user_client_idx
  on public.agent_audit_log(user_id, client_id, created_at desc);

-- ---------------------------------------------------------------------------
-- agent_idempotency_keys (stored response is the tool result envelope)
-- ---------------------------------------------------------------------------
create table if not exists public.agent_idempotency_keys (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  client_id       text not null check (char_length(client_id) between 1 and 200),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 200),
  tool            text not null check (char_length(tool) <= 100),
  request_hash    text not null check (char_length(request_hash) = 64),
  response        jsonb not null,
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null default (now() + interval '7 days'),
  unique (user_id, client_id, idempotency_key)
);

create index if not exists agent_idempotency_expires_idx
  on public.agent_idempotency_keys(expires_at);

-- ---------------------------------------------------------------------------
-- agent_rate_limits (fixed-window buckets, written only via the RPC below)
-- ---------------------------------------------------------------------------
create table if not exists public.agent_rate_limits (
  user_id      uuid not null references auth.users(id) on delete cascade,
  client_id    text not null check (char_length(client_id) between 1 and 200),
  tool         text not null check (char_length(tool) <= 100),
  window_start timestamptz not null,
  count        integer not null default 0 check (count >= 0),
  primary key (user_id, client_id, tool, window_start)
);

create index if not exists agent_rate_limits_window_idx
  on public.agent_rate_limits(window_start);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.agent_grants enable row level security;
alter table public.agent_audit_log enable row level security;
alter table public.agent_idempotency_keys enable row level security;
alter table public.agent_rate_limits enable row level security;

-- True when the caller is a first-party Kairo session rather than an OAuth
-- agent token (agent tokens carry a client_id claim).
create or replace function public.is_first_party_session()
returns boolean
language sql
stable
set search_path = public
as $$
  select coalesce(auth.jwt() ->> 'client_id', '') = ''
$$;

revoke all on function public.is_first_party_session() from public, anon;
grant execute on function public.is_first_party_session() to authenticated;

-- Grants: owner may read; only a first-party session may create/change/revoke.
drop policy if exists agent_grants_select_own on public.agent_grants;
create policy agent_grants_select_own on public.agent_grants
  for select using (auth.uid() = user_id);

drop policy if exists agent_grants_insert_own on public.agent_grants;
create policy agent_grants_insert_own on public.agent_grants
  for insert with check (auth.uid() = user_id and public.is_first_party_session());

drop policy if exists agent_grants_update_own on public.agent_grants;
create policy agent_grants_update_own on public.agent_grants
  for update using (auth.uid() = user_id and public.is_first_party_session())
  with check (auth.uid() = user_id and public.is_first_party_session());

-- No delete policy: revocation is revoked_at, history is kept.

-- Audit: owner reads; the MCP function (as the user) appends. No update/delete.
drop policy if exists agent_audit_select_own on public.agent_audit_log;
create policy agent_audit_select_own on public.agent_audit_log
  for select using (auth.uid() = user_id);

drop policy if exists agent_audit_insert_own on public.agent_audit_log;
create policy agent_audit_insert_own on public.agent_audit_log
  for insert with check (auth.uid() = user_id);

-- Idempotency: owner-scoped read/insert. No update/delete for clients.
drop policy if exists agent_idempotency_select_own on public.agent_idempotency_keys;
create policy agent_idempotency_select_own on public.agent_idempotency_keys
  for select using (auth.uid() = user_id);

drop policy if exists agent_idempotency_insert_own on public.agent_idempotency_keys;
create policy agent_idempotency_insert_own on public.agent_idempotency_keys
  for insert with check (auth.uid() = user_id);

-- Rate limits: no direct client access at all; RPC only (security definer).
-- (RLS enabled with no policies = deny for anon/authenticated.)

-- ---------------------------------------------------------------------------
-- Rate-limit RPC: atomic fixed-window counter keyed by user+client+tool.
-- Returns the count in the current window after incrementing; the caller
-- compares it with its limit. Fails closed in the Edge Function on error.
-- ---------------------------------------------------------------------------
create or replace function public.agent_check_rate_limit(
  p_client_id text,
  p_tool text,
  p_window_seconds integer default 60
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_window timestamptz;
  v_count integer;
begin
  if v_user is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_client_id is null or char_length(p_client_id) not between 1 and 200
     or p_tool is null or char_length(p_tool) > 100
     or p_window_seconds not between 1 and 3600 then
    raise exception 'invalid rate limit arguments' using errcode = '22023';
  end if;

  v_window := to_timestamp(
    floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds
  );

  insert into public.agent_rate_limits (user_id, client_id, tool, window_start, count)
  values (v_user, p_client_id, p_tool, v_window, 1)
  on conflict (user_id, client_id, tool, window_start)
  do update set count = public.agent_rate_limits.count + 1
  returning count into v_count;

  -- Opportunistic cleanup of this user's stale buckets (bounded, indexed).
  delete from public.agent_rate_limits
  where user_id = v_user and window_start < now() - interval '1 day';

  return v_count;
end;
$$;

revoke all on function public.agent_check_rate_limit(text, text, integer) from public, anon;
grant execute on function public.agent_check_rate_limit(text, text, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Helper for a follow-up hardening migration: may the *current* caller
-- (first-party session, or agent with an active grant) use this scope?
-- Not yet referenced by domain-table policies; see docs/mcp/SECURITY.md.
-- ---------------------------------------------------------------------------
create or replace function public.agent_scope_allows(p_scope text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_first_party_session()
    or exists (
      select 1
      from public.agent_grants g
      where g.user_id = auth.uid()
        and g.client_id = auth.jwt() ->> 'client_id'
        and g.revoked_at is null
        and (g.expires_at is null or g.expires_at > now())
        and (
          p_scope = any (g.scopes)
          or (p_scope like '%:read'
              and split_part(p_scope, ':', 1) || ':write' = any (g.scopes))
        )
    )
$$;

revoke all on function public.agent_scope_allows(text) from public, anon;
grant execute on function public.agent_scope_allows(text) to authenticated;

comment on table public.agent_grants is
  'Kairo MCP permission groups per (user, OAuth client_id). Enforced by the mcp Edge Function; mutation restricted to first-party sessions.';
comment on table public.agent_audit_log is
  'Append-only MCP tool-call audit. Summaries contain field names/ids only, never user content.';
