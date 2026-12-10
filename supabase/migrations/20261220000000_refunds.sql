-- Manual refunds. Every Stripe refund is recorded here; orders carry the running total.

alter table public.orders
  add column if not exists delivery_fee    numeric(10,2),
  add column if not exists refunded_amount numeric(10,2) not null default 0,
  add column if not exists refund_status   text check (refund_status in ('partial', 'full')),
  -- "#E470A1" as staff and customers see it: the last 6 characters of the id.
  add column if not exists short_ref text generated always as (upper(right(id::text, 6))) stored;

create index if not exists orders_short_ref_idx on public.orders (short_ref);

create table if not exists public.refunds (
  id                  uuid primary key default gen_random_uuid(),
  order_id            uuid not null references public.orders(id) on delete cascade,
  idempotency_key     text not null unique,
  stripe_refund_id    text unique,
  amount_pence        integer not null check (amount_pence > 0),
  refund_type         text not null check (refund_type in ('full', 'items', 'delivery', 'custom')),
  refunded_items_json jsonb not null default '[]'::jsonb,
  reason              text not null,
  note                text,
  issued_by_staff_id  uuid,
  issued_by_email     text,
  -- pending: claimed, Stripe not yet answered. succeeded / failed as Stripe reports.
  status              text not null default 'pending' check (status in ('pending', 'succeeded', 'failed')),
  error               text,
  created_at          timestamptz not null default now()
);

create index if not exists refunds_order_id_idx on public.refunds (order_id);
create index if not exists refunds_created_at_idx on public.refunds (created_at desc);

alter table public.refunds enable row level security;
grant all on public.refunds to service_role;

-- Claims a refund under a row lock on the order, so two requests can never refund more
-- than was paid between them. Pending refunds count against the balance until Stripe
-- answers. The same idempotency key returns the row it already made.
create or replace function public.claim_refund(
  p_order_id uuid, p_key text, p_amount_pence integer, p_type text,
  p_items jsonb, p_reason text, p_note text, p_staff_id uuid, p_staff_email text
) returns public.refunds
language plpgsql security definer set search_path = public as $$
declare
  v_total integer;
  v_used  integer;
  v_row   public.refunds;
begin
  select * into v_row from public.refunds where idempotency_key = p_key;
  if found then return v_row; end if;

  select round(total_amount * 100)::integer into v_total from public.orders where id = p_order_id for update;
  if not found then raise exception 'RF404: order not found'; end if;

  select coalesce(sum(amount_pence), 0) into v_used
    from public.refunds where order_id = p_order_id and status in ('pending', 'succeeded');

  if p_amount_pence <= 0 or p_amount_pence > v_total - v_used then
    raise exception 'RF409: refund exceeds the remaining balance (% pence left)', v_total - v_used;
  end if;

  insert into public.refunds (order_id, idempotency_key, amount_pence, refund_type, refunded_items_json, reason, note, issued_by_staff_id, issued_by_email)
  values (p_order_id, p_key, p_amount_pence, p_type, coalesce(p_items, '[]'::jsonb), p_reason, p_note, p_staff_id, p_staff_email)
  returning * into v_row;
  return v_row;
end $$;

-- Records Stripe's answer and recomputes the order's refunded total in one step.
create or replace function public.finalize_refund(
  p_refund_id uuid, p_status text, p_stripe_refund_id text, p_error text
) returns public.refunds
language plpgsql security definer set search_path = public as $$
declare
  v_row   public.refunds;
  v_total integer;
  v_done  integer;
begin
  update public.refunds
     set status = p_status, stripe_refund_id = coalesce(p_stripe_refund_id, stripe_refund_id), error = p_error
   where id = p_refund_id
  returning * into v_row;
  if not found then raise exception 'RF404: refund not found'; end if;

  select round(total_amount * 100)::integer into v_total from public.orders where id = v_row.order_id for update;
  select coalesce(sum(amount_pence), 0) into v_done
    from public.refunds where order_id = v_row.order_id and status = 'succeeded';

  update public.orders
     set refunded_amount = v_done / 100.0,
         refund_status = case when v_done = 0 then null when v_done >= v_total then 'full' else 'partial' end
   where id = v_row.order_id;
  return v_row;
end $$;

revoke execute on function public.claim_refund(uuid, text, integer, text, jsonb, text, text, uuid, text) from public, anon, authenticated;
revoke execute on function public.finalize_refund(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.claim_refund(uuid, text, integer, text, jsonb, text, text, uuid, text) to service_role;
grant execute on function public.finalize_refund(uuid, text, text, text) to service_role;
