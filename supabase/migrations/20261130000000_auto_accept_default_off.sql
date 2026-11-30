-- Auto-accept now defaults OFF.
--
-- With auto-accept ON, checkout captures the card immediately and the order goes
-- straight to `preparing`, so the Kitchen Display's Incoming column never shows
-- anything and staff lose the chance to review an order before food is cooked and
-- charged. OFF authorises the card instead (manual capture) and every order lands in
-- `pending_approval` for an explicit Accept or Reject.
--
-- The original column default (20261128000001) stays as it is: this migration is
-- forward-only and brings existing installs in line.

alter table store_settings
  alter column auto_accept_orders set default false;

-- New shops are created with the review step on.
update store_settings set auto_accept_orders = false where auto_accept_orders is distinct from false and id = 1;

comment on column store_settings.auto_accept_orders is
  'When true, checkout captures immediately and orders skip review. When false (default), the card is only authorised and the kitchen accepts or rejects each order.';
