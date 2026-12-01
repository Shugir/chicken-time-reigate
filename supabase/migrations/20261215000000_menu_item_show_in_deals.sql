-- Per-group "show this Customer options group inside a deal" flag.
--
-- Keys are the customizer-layout group keys ('item', 'drinks', 'sides', 'fries', 'dips',
-- 'add_ons', 'other'). Only the groups an employee has actually toggled are stored; an
-- absent key means "use the default", which is resolved in
-- lib/deals/deal-customisation-filter.ts:
--   item            -> ON  (heat, what's in it, extra ingredients are about the product)
--   drinks..other   -> OFF (a deal already supplies its own drink / side / fries slots)
--
-- Additive and nullable-free: every existing row gets '{}' and behaves exactly as today.
alter table public.menu_items
  add column if not exists show_in_deals jsonb not null default '{}'::jsonb;

alter table public.menu_items
  drop constraint if exists menu_items_show_in_deals_is_object;
alter table public.menu_items
  add constraint menu_items_show_in_deals_is_object check (jsonb_typeof(show_in_deals) = 'object');
