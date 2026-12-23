-- Which ways of ordering the shop offers: both, delivery only, collection only, or neither.
-- is_accepting_orders stays as the on/off flag older code reads; the settings API keeps the two
-- in step, and a shop paused by either one is paused.
alter table public.store_settings
  add column if not exists order_mode text not null default 'both'
    constraint store_settings_order_mode_check
    check (order_mode in ('both', 'delivery_only', 'collection_only', 'disabled'));
