-- GO-LIVE CLEAN-UP: DRY RUN. One SELECT. It deletes and changes nothing.
-- Paste the whole file into the SQL Editor of the LIVE Supabase project and press Run.
-- Emails are shortened, so the result is safe to copy back.
--
-- Protected accounts: any auth user whose email OR id is in staff_permissions (every role), or
-- who is linked to a driver. Email matters: the app recognises staff by email, and
-- staff_permissions.user_id can be empty.
with
keep as materialized (
  select u.id from auth.users u
   where exists (select 1 from staff_permissions s where s.user_id = u.id or lower(trim(s.email)) = lower(trim(u.email)))
      or exists (select 1 from drivers d where d.user_id = u.id)
),
cust as materialized (select id from auth.users where id not in (select id from keep)),
report(ord, section, item, total, would_delete, note) as (
  -- 1. Rows that would go
  select 10, '1 DELETE', 'orders', count(*), count(*), 'all orders, guest and staff test orders included' from orders
  union all select 11, '1 DELETE', 'order_items', count(*), count(*), 'cascades from orders' from order_items
  union all select 12, '1 DELETE', 'refunds', count(*), count(*), 'cascades from orders' from refunds
  union all select 13, '1 DELETE', 'loyalty_transactions', count(*), count(*), 'points history, staff included' from loyalty_transactions
  union all select 14, '1 DELETE', 'unlocked_rewards', count(*), count(*), 'rewards bought with points' from unlocked_rewards
  union all select 15, '1 DELETE', 'voucher_redemptions', count(*), count(*), 'use of vouchers on test orders' from voucher_redemptions
  union all select 16, '1 DELETE', 'voucher_email_logs', count(*), count(*), 'the only email log table' from voucher_email_logs
  union all select 17, '1 DELETE', 'voucher_attempts', count(*), count(*), 'wrong-code counter' from voucher_attempts
  union all select 18, '1 DELETE', 'auth.users (customers)', count(*), count(*) filter (where id in (select id from cust)), 'logins; staff kept' from auth.users
  union all select 19, '1 DELETE', 'profiles', count(*), count(*) filter (where id in (select id from cust)), 'cascades from the login' from profiles
  union all select 20, '1 DELETE', 'customer_addresses', count(*), count(*) filter (where user_id in (select id from cust)), 'cascades from the login' from customer_addresses
  union all select 21, '1 DELETE', 'customer_marketing_preferences', count(*), count(*) filter (where user_id in (select id from cust)), 'cascades from the login' from customer_marketing_preferences
  union all select 22, '1 DELETE', 'customer_admin_actions', count(*), count(*) filter (where customer_id in (select id from cust)), 'cascades from the login' from customer_admin_actions
  union all select 23, '1 DELETE', 'item_presets', count(*), count(*) filter (where user_id in (select id from cust)), 'cascades from the login' from item_presets
  union all select 24, '1 DELETE', 'push_subscriptions', count(*), count(*) filter (where user_id in (select id from cust) or order_id is not null), 'staff device alerts kept' from push_subscriptions

  -- 2. Things to look at before saying yes
  union all select 30, '2 CHECK', 'orders paid with LIVE Stripe', count(*), count(*) filter (where stripe_session_id like 'cs\_live\_%'), 'must be 0: a live payment is a real order' from orders
  union all select 31, '2 CHECK', 'orders with no Stripe session', count(*), count(*) filter (where coalesce(stripe_session_id, '') = ''), 'make sure none is a real customer' from orders
  union all select 32, '2 CHECK', 'orders not finished', count(*), count(*) filter (where status::text not in ('delivered', 'completed', 'collected', 'cancelled', 'failed')), 'still open on a board' from orders
  union all select 33, '2 CHECK', 'newest order', null, null, max(created_at)::text from orders
  union all select 34, '2 CHECK', 'vouchers assigned to a customer', count(*), count(*) filter (where assigned_user_id in (select id from cust)), 'deleting the login ALSO deletes these' from vouchers
  union all select 35, '2 CHECK', 'vouchers used or held by test orders', count(*), 0, count(*) filter (where uses_count + reserved_count > 0) || ' would need the counter put back' from vouchers
  union all select 36, '2 CHECK', 'staff profiles holding points', count(*), 0, count(*) filter (where coalesce(loyalty_points, 0) <> 0 or coalesce(lifetime_points_earned, 0) <> 0) || ' would need points reset to 0' from profiles where id in (select id from keep)
  union all select 37, '2 CHECK', 'driver_payouts', count(*), 0, 'not in your request: kept' from driver_payouts
  union all select 38, '2 CHECK', 'expenses', count(*), 0, 'not in your request: kept' from expenses
  union all select 39, '2 CHECK', 'site visit statistics', count(*), 0, 'not in your request: kept' from site_page_views

  -- 3. Protected
  union all select 50, '3 KEEP', 'menu_items (products)', count(*), 0, '' from menu_items
  union all select 51, '3 KEEP', 'categories', count(*), 0, '' from categories
  union all select 52, '3 KEEP', 'deals', count(*), 0, '' from deals
  union all select 53, '3 KEEP', 'deal_sections', count(*), 0, '' from deal_sections
  union all select 54, '3 KEEP', 'deal_categories', count(*), 0, '' from deal_categories
  union all select 55, '3 KEEP', 'combo_discounts', count(*), 0, '' from combo_discounts
  union all select 56, '3 KEEP', 'promotions (promo codes, rewards)', count(*), 0, '' from promotions
  union all select 57, '3 KEEP', 'voucher_campaigns', count(*), 0, '' from voucher_campaigns
  union all select 58, '3 KEEP', 'voucher_booklets', count(*), 0, '' from voucher_booklets
  union all select 59, '3 KEEP', 'voucher_booklet_slots', count(*), 0, '' from voucher_booklet_slots
  union all select 60, '3 KEEP', 'voucher_batches', count(*), 0, '' from voucher_batches
  union all select 61, '3 KEEP', 'vouchers', count(*), count(*) filter (where assigned_user_id in (select id from cust)), 'see the CHECK row: assigned ones go with the login' from vouchers
  union all select 62, '3 KEEP', 'staff_permissions', count(*), count(*) filter (where user_id in (select id from cust)), 'must be 0' from staff_permissions
  union all select 63, '3 KEEP', 'drivers', count(*), count(*) filter (where user_id in (select id from cust)), 'must be 0' from drivers
  union all select 64, '3 KEEP', 'owner rows with a login', count(*), 0, count(*) filter (where exists (select 1 from auth.users u join keep k on k.id = u.id where u.id = s.user_id or lower(trim(u.email)) = lower(trim(s.email)))) || ' have a login, all protected' from staff_permissions s where role = 'owner'
  union all select 65, '3 KEEP', 'loyalty_tiers', count(*), 0, '' from loyalty_tiers
  union all select 66, '3 KEEP', 'loyalty_rates', count(*), 0, '' from loyalty_rates
  union all select 67, '3 KEEP', 'delivery_zones', count(*), 0, '' from delivery_zones
  union all select 68, '3 KEEP', 'store_settings', count(*), 0, '' from store_settings
  union all select 69, '3 KEEP', 'price_boosters', count(*), 0, '' from price_boosters
  union all select 70, '3 KEEP', 'homepage_settings', count(*), 0, '' from homepage_settings
  union all select 71, '3 KEEP', 'marketing_settings', count(*), 0, '' from marketing_settings
  union all select 72, '3 KEEP', 'marketing_campaigns', count(*), 0, '' from marketing_campaigns
  union all select 73, '3 KEEP', 'marketing_faqs', count(*), 0, '' from marketing_faqs

  -- 4. Anything on live that the migrations do not describe
  union all
  select 80, '4 UNEXPECTED', 'foreign key ' || conrelid::regclass || ' > ' || confrelid::regclass, null, null, 'on delete ' || confdeltype::text
    from pg_constraint
   where contype = 'f' and connamespace = 'public'::regnamespace
     and confrelid in ('orders'::regclass, 'order_items'::regclass, 'profiles'::regclass, 'auth.users'::regclass)
     and conrelid not in (select to_regclass(t) from unnest(array['orders', 'order_items', 'refunds', 'loyalty_transactions', 'unlocked_rewards',
       'voucher_redemptions', 'voucher_email_logs', 'voucher_batches', 'vouchers', 'profiles', 'customer_addresses', 'customer_marketing_preferences',
       'customer_admin_actions', 'item_presets', 'push_subscriptions', 'staff_permissions', 'drivers']) t where to_regclass(t) is not null)
  union all
  select 81, '4 UNEXPECTED', 'table ' || relname, null, null, 'not in the migrations'
    from pg_class
   where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')
     and relname <> all (array['orders', 'order_items', 'refunds', 'loyalty_transactions', 'unlocked_rewards', 'voucher_redemptions', 'voucher_email_logs',
       'voucher_attempts', 'profiles', 'customer_addresses', 'customer_marketing_preferences', 'customer_admin_actions', 'item_presets', 'push_subscriptions',
       'vouchers', 'voucher_campaigns', 'voucher_booklets', 'voucher_booklet_slots', 'voucher_batches', 'driver_payouts', 'expenses', 'site_page_views',
       'site_visitors', 'site_visit_salts', 'menu_items', 'categories', 'deals', 'deal_sections', 'deal_categories', 'combo_discounts', 'promotions',
       'staff_permissions', 'drivers', 'loyalty_tiers', 'loyalty_rates', 'delivery_zones', 'store_settings', 'price_boosters', 'homepage_settings',
       'marketing_settings', 'marketing_campaigns', 'marketing_faqs', 'saved_report_templates'])
  union all
  select 82, '4 UNEXPECTED', 'delete trigger ' || tgname || ' on ' || tgrelid::regclass, null, null, 'runs when rows are deleted'
    from pg_trigger
   where not tgisinternal and tgtype & 8 > 0 and tgrelid in ('orders'::regclass, 'order_items'::regclass, 'profiles'::regclass,
     'loyalty_transactions'::regclass, 'vouchers'::regclass, 'auth.users'::regclass)

  -- 5. Every login, one line each
  union all
  select 90, case when u.id in (select id from keep) then '5 ACCOUNT KEPT' else '6 ACCOUNT DELETED' end,
         left(u.email, 3) || '***@' || split_part(u.email, '@', 2),
         (select count(*) from orders o where o.user_id = u.id),
         case when u.id in (select id from keep) then 0 else 1 end,
         coalesce((select string_agg(distinct s.role, ', ') from staff_permissions s where s.user_id = u.id or lower(trim(s.email)) = lower(trim(u.email))),
                  case when u.id in (select id from keep) then 'driver' else 'customer' end)
           || ', joined ' || u.created_at::date || coalesce(', last sign-in ' || u.last_sign_in_at::date, ', never signed in')
    from auth.users u
)
select section, item, total, would_delete, note from report order by section, ord, item;
