-- Customers could update every column of their own profiles row through the API, including
-- loyalty_points, lifetime_points_earned and current_tier_id: the row policies only check
-- whose row it is. Column grants now limit them to the contact details they edit in /account.
--
-- id is in the UPDATE list because the account page saves with an upsert, which also sets id;
-- the row policy still stops it changing to anyone else's.
--
-- The server (service_role) and handle_new_user (security definer) are unaffected. A column
-- added to profiles later is read-only for customers until it is granted here.
revoke insert, update, delete, truncate on public.profiles from public, anon, authenticated;
grant insert (id, full_name, phone, address), update (id, full_name, phone, address)
  on public.profiles to authenticated;
