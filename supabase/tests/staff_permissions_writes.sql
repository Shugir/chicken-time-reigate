-- Nobody writes staff rows with their own login, so an Admin cannot make an Owner by skipping the API.
-- Checked against a real database. Rolls everything back.
--   docker exec -i supabase_db_chicken-time-reigate psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/staff_permissions_writes.sql
begin;

create function pg_temp.expect_denied(p_sql text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when insufficient_privilege then
    if sqlerrm = 'permission denied for table staff_permissions' then return; end if;
    raise exception 'denied for another reason (%) from: %', sqlerrm, p_sql;
  end;
  raise exception 'expected a denial, got success from: %', p_sql;
end $$;

do $$
declare
  admin_id uuid := gen_random_uuid();
begin
  insert into auth.users (id, email) values (admin_id, 'sp-admin@example.test');
  insert into staff_permissions (email, role, permissions, user_id) values ('sp-admin@example.test', 'admin', '[]', admin_id);

  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform pg_temp.expect_denied($q$insert into staff_permissions (email, role, permissions) values ('sp-new@example.test', 'owner', '[]')$q$);
  perform pg_temp.expect_denied($q$update staff_permissions set role = 'owner'$q$);
  perform pg_temp.expect_denied($q$delete from staff_permissions$q$);
  set local role anon;
  perform pg_temp.expect_denied($q$insert into staff_permissions (email, role, permissions) values ('sp-new@example.test', 'owner', '[]')$q$);

  -- The API's own role still can.
  set local role service_role;
  insert into staff_permissions (email, role, permissions) values ('sp-new@example.test', 'staff', '[]');
  update staff_permissions set role = 'manager' where email = 'sp-new@example.test';
  delete from staff_permissions where email = 'sp-new@example.test';
  reset role;
end $$;

rollback;
\echo 'staff_permissions_writes: ok'
