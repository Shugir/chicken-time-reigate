-- Voucher checkout wiring (Phase 2). Additive, apart from replacing reinstate_voucher.

-- Failed-code limiter: 5 per key per 10 minutes. It lives in the database because the
-- site runs on many short-lived servers that share no memory. Rows are pruned as they age.
create table public.voucher_attempts (
  id          bigint generated always as identity primary key,
  attempt_id  uuid not null,
  attempt_key text not null,
  created_at  timestamptz not null default now()
);
create index voucher_attempts_key_idx     on public.voucher_attempts (attempt_key, created_at);
create index voucher_attempts_attempt_idx on public.voucher_attempts (attempt_id);
create index voucher_attempts_created_idx on public.voucher_attempts (created_at);

alter table public.voucher_attempts enable row level security;
revoke all on table public.voucher_attempts from anon, authenticated;
grant all on table public.voucher_attempts to service_role;

-- Counts the attempt before the code is looked up, so a burst of parallel guesses cannot
-- all slip through one check. Returns null when any key is over its limit. The caller
-- clears the attempt when the code turns out to be a genuine one.
create function public.begin_voucher_attempt(p_keys text[]) returns uuid
language plpgsql set search_path = public, pg_temp as $$
declare
  v_key text;
  v_id  uuid := gen_random_uuid();
begin
  for v_key in select distinct k from unnest(p_keys) k order by k loop
    perform pg_advisory_xact_lock(hashtext('voucher_attempt:' || v_key));
  end loop;
  delete from voucher_attempts where created_at < now() - interval '10 minutes';
  if exists (
    select 1 from voucher_attempts where attempt_key = any(p_keys)
     group by attempt_key having count(*) >= 5
  ) then
    return null;
  end if;
  insert into voucher_attempts (attempt_id, attempt_key) select distinct v_id, k from unnest(p_keys) k;
  return v_id;
end $$;

create function public.clear_voucher_attempt(p_attempt_id uuid) returns void
language sql set search_path = public, pg_temp as $$
  delete from voucher_attempts where attempt_id = p_attempt_id;
$$;

-- As before, and now also closes a hold whose payment report has not arrived yet, so a
-- late commit cannot spend a voucher that staff have already given back.
create or replace function public.reinstate_voucher(p_order_id uuid)
returns public.voucher_redemptions
language plpgsql set search_path = public, pg_temp as $$
declare
  v_voucher_id uuid;
  v_before     voucher_redemption_state;
  v_row        voucher_redemptions%rowtype;
begin
  select voucher_id into v_voucher_id from voucher_redemptions where order_id = p_order_id;
  if not found then return null; end if;
  perform 1 from vouchers where id = v_voucher_id for update;
  select state into v_before from voucher_redemptions where order_id = p_order_id for update;
  if v_before = 'refunded' then return null; end if;

  update voucher_redemptions set state = 'refunded' where order_id = p_order_id returning * into v_row;
  update vouchers
     set uses_count     = uses_count     - (v_before = 'redeemed')::int,
         reserved_count = reserved_count - (v_before = 'reserved')::int
   where id = v_voucher_id;
  return v_row;
end $$;

revoke execute on function
  public.begin_voucher_attempt(text[]), public.clear_voucher_attempt(uuid), public.reinstate_voucher(uuid)
from public, anon, authenticated;
grant execute on function
  public.begin_voucher_attempt(text[]), public.clear_voucher_attempt(uuid), public.reinstate_voucher(uuid)
to service_role;
