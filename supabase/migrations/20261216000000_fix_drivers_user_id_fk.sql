-- Repair the drivers.user_id → auth.users(id) link.
--
-- The constraint already carries ON DELETE SET NULL (20260606000000_driver_user_id), but a
-- foreign key added to a table that already held dangling rows is checked for *new* rows
-- only — it is created NOT VALID. This database has four: drivers a, b, c and Shugir all
-- point at UUIDs that no auth.users row ever had, which is why deleting those users in the
-- past left the column full of ghosts and why a driver login could never resolve to them.
--
-- 1. Clear the orphans (the same outcome ON DELETE SET NULL would have produced).
-- 2. Make sure the constraint exists with ON DELETE SET NULL, whatever name it has.
-- 3. Validate it, so every future insert/update is checked and the bad state cannot return.
--
-- Idempotent: safe to re-run, and a no-op on a database that is already clean.

-- 1. Orphans → NULL. Nulling a dangling uuid loses nothing: it already matched no user.
UPDATE public.drivers d
   SET user_id = NULL
 WHERE d.user_id IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = d.user_id);

-- 2. Exactly one FK on user_id, pointing at auth.users with ON DELETE SET NULL.
--    Dropped first so a differently-named or wrongly-behaving constraint is replaced too.
DO $$
DECLARE
  existing text;
BEGIN
  FOR existing IN
    SELECT con.conname
      FROM pg_constraint con
     WHERE con.conrelid = 'public.drivers'::regclass
       AND con.contype = 'f'
       AND con.conkey = ARRAY[
             (SELECT attnum FROM pg_attribute
               WHERE attrelid = 'public.drivers'::regclass AND attname = 'user_id')
           ]::smallint[]
  LOOP
    EXECUTE format('ALTER TABLE public.drivers DROP CONSTRAINT %I', existing);
  END LOOP;

  ALTER TABLE public.drivers
    ADD CONSTRAINT drivers_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
END $$;

-- 3. Check the rows already on the table, so the added constraint is not left NOT VALID.
ALTER TABLE public.drivers VALIDATE CONSTRAINT drivers_user_id_fkey;
