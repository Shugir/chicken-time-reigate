-- Any signed-in user, customers included, could add, replace or delete menu photos and brand
-- images. Everyone can still look at them.

-- Menu photos are only ever uploaded by /api/admin/menu/upload, which checks the staff
-- permission and uses the service role, so no login needs to write here directly.
DROP POLICY IF EXISTS menu_images_insert ON storage.objects;
DROP POLICY IF EXISTS menu_images_update ON storage.objects;
DROP POLICY IF EXISTS menu_images_delete ON storage.objects;

-- Same answer as hasPermission() in lib/get-user-permissions.ts for a page permission that no
-- role holds by default: an owner, or a staff row with it ticked. Reads the caller's own row only.
CREATE OR REPLACE FUNCTION private.caller_has_staff_permission(p_permission text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.staff_permissions sp
    JOIN auth.users au ON au.email = sp.email
    WHERE au.id = auth.uid()
      AND (sp.role = 'owner' OR sp.permissions ? p_permission)
  );
$$;
REVOKE EXECUTE ON FUNCTION private.caller_has_staff_permission(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.caller_has_staff_permission(text) TO authenticated;

-- Store Settings uploads the logo straight from the browser, always to this one file. Campaign
-- pictures in the same bucket go through the server.
DROP POLICY IF EXISTS brand_insert ON storage.objects;
DROP POLICY IF EXISTS brand_update ON storage.objects;
CREATE POLICY brand_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'brand' AND name = 'logos/logo' AND (SELECT private.caller_has_staff_permission('StoreSettings')));
CREATE POLICY brand_update ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'brand' AND name = 'logos/logo' AND (SELECT private.caller_has_staff_permission('StoreSettings')))
  WITH CHECK (bucket_id = 'brand' AND name = 'logos/logo' AND (SELECT private.caller_has_staff_permission('StoreSettings')));
