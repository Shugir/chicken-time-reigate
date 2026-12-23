-- Customers could write orders, order_items and unlocked_rewards through the API. The row
-- policies only check whose row it is, so a customer could change the total, status, refund and
-- payment columns of their own order, add an order the kitchen would treat as paid, add free
-- lines to an order, or give themselves an unused reward that redeem_reward then grants for 0
-- points.
--
-- The app never writes these tables as the signed-in user: checkout, kitchen, dispatch, driver,
-- refunds and account closing all check the caller on the server, then write as service_role. So
-- nobody else needs to write here, staff included. Reading, and realtime, is unchanged.
revoke insert, update, delete, truncate on public.orders, public.order_items, public.unlocked_rewards
  from public, anon, authenticated;

-- Drop the policies too, so that granting the tables again later does not reopen the holes.
drop policy if exists "orders: insert own" on public.orders;
drop policy if exists "orders: update own" on public.orders;
drop policy if exists "kitchen: update status" on public.orders;
drop policy if exists "order_items: insert via order" on public.order_items;

-- This one covered every command, reading included.
drop policy if exists "Users own unlocked rewards" on public.unlocked_rewards;
drop policy if exists "unlocked_rewards: select own" on public.unlocked_rewards;
create policy "unlocked_rewards: select own" on public.unlocked_rewards
  for select to authenticated using (user_id = auth.uid());
