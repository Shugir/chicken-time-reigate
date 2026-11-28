-- Part 2 of 2: columns and index for kitchen manual acceptance.
--
-- auto_accept_orders ON (the default) keeps today's behaviour exactly: payment is
-- captured at checkout and the order goes straight to `preparing`.
--
-- auto_accept_orders OFF authorises the card instead of capturing it. The order
-- lands in `pending_approval` (added in 20261128000000_kitchen_acceptance.sql),
-- appears in the Kitchen Display's Incoming column, and staff either Accept
-- (capture) or Reject (cancel the hold, or refund if it was already taken).
--
-- The order_status enum has no `rejected` member, so a rejection reuses the
-- existing `cancelled` state and explains itself in rejection_reason:
--   pending           checkout created, card NOT authorised (abandoned cart)
--   pending_approval  card authorised, money held, waiting for the shop
--   cancelled         shop declined (rejection_reason says why); hold released

alter table store_settings
  add column if not exists auto_accept_orders boolean not null default true;

alter table orders
  add column if not exists stripe_payment_intent_id text,
  add column if not exists rejection_reason         text,
  add column if not exists accepted_at              timestamptz;

-- The kitchen queries the incoming queue by status on every poll.
create index if not exists orders_pending_approval_idx
  on orders (created_at)
  where status = 'pending_approval';

comment on column store_settings.auto_accept_orders is
  'When false, checkout authorises the card (manual capture) and the kitchen accepts or rejects each order.';
comment on column orders.stripe_payment_intent_id is
  'PaymentIntent to capture on accept or cancel on reject when the order was authorised, not charged.';
comment on column orders.rejection_reason is
  'Why the shop rejected the order. Shown to the customer on /track and /account.';
comment on column orders.accepted_at is
  'When the kitchen accepted a manually-captured order, so acceptance time is not confused with created_at.';
