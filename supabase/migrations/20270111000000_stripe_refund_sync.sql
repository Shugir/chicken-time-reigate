-- Refunds reported by Stripe (webhook refund.* events), wherever they were made: the Stripe
-- dashboard, the Refunds page, or the kitchen rejecting a charged order.

-- As before, with two changes. The order is locked before the refund, the same way round as
-- record_stripe_refund, so the two cannot deadlock. And a refund Stripe has reported as failed
-- stays failed: Stripe never revives one, so a later "succeeded" is only old news.
create or replace function public.finalize_refund(
  p_refund_id uuid, p_status text, p_stripe_refund_id text, p_error text
) returns public.refunds
language plpgsql security definer set search_path = public as $$
declare
  v_row   public.refunds;
  v_total integer;
  v_done  integer;
begin
  select round(o.total_amount * 100)::integer into v_total
    from public.orders o where o.id = (select order_id from public.refunds where id = p_refund_id) for update;
  if not found then raise exception 'RF404: refund not found'; end if;

  update public.refunds
     set status = p_status, stripe_refund_id = coalesce(p_stripe_refund_id, stripe_refund_id), error = p_error
   where id = p_refund_id and not (status = 'failed' and stripe_refund_id is not null);
  select * into v_row from public.refunds where id = p_refund_id;

  select coalesce(sum(amount_pence), 0) into v_done
    from public.refunds where order_id = v_row.order_id and status = 'succeeded';

  update public.orders
     set refunded_amount = v_done / 100.0,
         refund_status = case when v_done = 0 then null when v_done >= v_total then 'full' else 'partial' end
   where id = v_row.order_id;
  return v_row;
end $$;

-- One row per Stripe refund, however often and in whatever order it is reported. p_key is the
-- idempotency key of a refund made on the Refunds page, whose row may not have Stripe's id yet.
-- No balance check: Stripe has already moved the money.
create or replace function public.record_stripe_refund(
  p_order_id uuid, p_stripe_refund_id text, p_key text, p_amount_pence integer, p_status text, p_error text,
  p_reason text, p_note text, p_issued_by text, p_created_at timestamptz
) returns public.refunds
language plpgsql security definer set search_path = public as $$
declare
  v_total integer;
  v_id    uuid;
begin
  select round(total_amount * 100)::integer into v_total from public.orders where id = p_order_id for update;
  if not found then raise exception 'RF404: order not found'; end if;

  select id into v_id from public.refunds where stripe_refund_id = p_stripe_refund_id;
  if v_id is null then
    select id into v_id from public.refunds
     where idempotency_key = p_key and order_id = p_order_id and stripe_refund_id is null;
  end if;
  if v_id is null then
    insert into public.refunds (order_id, idempotency_key, amount_pence, refund_type, reason, note, issued_by_email, created_at)
    values (p_order_id, 'stripe:' || p_stripe_refund_id, p_amount_pence,
            case when p_amount_pence >= v_total then 'full' else 'custom' end, p_reason, p_note, p_issued_by, p_created_at)
    returning id into v_id;
  end if;
  return public.finalize_refund(v_id, p_status, p_stripe_refund_id, p_error);
end $$;

revoke execute on function public.record_stripe_refund(uuid, text, text, integer, text, text, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.record_stripe_refund(uuid, text, text, integer, text, text, text, text, text, timestamptz) to service_role;
