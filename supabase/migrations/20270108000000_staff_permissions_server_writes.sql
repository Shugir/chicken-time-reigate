-- Staff rows are written only by the server (service role), which checks who may grant what.
-- The staff_permissions_admin_write policy let an Admin insert an Owner row with their own login.
-- To undo: GRANT INSERT, UPDATE, DELETE ON public.staff_permissions TO authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.staff_permissions FROM anon, authenticated;
