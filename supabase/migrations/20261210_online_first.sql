-- Online-first refactor (2026-12-10): Kairo no longer keeps a local
-- database or offline outbox; the client writes directly to Supabase.
-- This migration adds the one atomic primitive the online client needs
-- for transaction edit/delete balance corrections. Creating a wallet
-- transaction and transferring between wallets already have atomic RPCs
-- (record_wallet_transaction / transfer_between_wallets in the security
-- hardening migration).

create or replace function public.apply_wallet_delta(
  p_wallet_id uuid,
  p_delta numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_wallet public.wallets%rowtype;
begin
  if v_me is null then
    raise exception 'Authentication required';
  end if;
  if p_wallet_id is null or p_delta is null or abs(p_delta) > 999999999999.99 then
    raise exception 'Invalid wallet delta';
  end if;

  update public.wallets
  set balance = round(coalesce(balance, 0) + round(p_delta, 2), 2),
      updated_at = now()
  where id = p_wallet_id and user_id = v_me and deleted_at is null
  returning * into v_wallet;

  if not found then
    raise exception 'Wallet not found';
  end if;

  return jsonb_build_object('wallet', to_jsonb(v_wallet));
end;
$$;

revoke execute on function public.apply_wallet_delta(uuid, numeric) from public, anon;
grant execute on function public.apply_wallet_delta(uuid, numeric) to authenticated, service_role;
