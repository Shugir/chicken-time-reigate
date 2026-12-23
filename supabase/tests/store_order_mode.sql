-- store_settings.order_mode, checked against a real database. Rolls everything back.
--   docker exec -i supabase_db_chicken-time-reigate psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/store_order_mode.sql
begin;

do $$
declare
  v_mode text;
  v_rows int;
begin
  if (select column_default from information_schema.columns
      where table_schema = 'public' and table_name = 'store_settings' and column_name = 'order_mode') not like '''both''%' then
    raise exception 'order_mode should default to both';
  end if;

  foreach v_mode in array array['both', 'delivery_only', 'collection_only', 'disabled'] loop
    update public.store_settings set order_mode = v_mode where id = 1;
    if (select order_mode from public.store_settings where id = 1) <> v_mode then
      raise exception '% was not saved', v_mode;
    end if;
  end loop;

  begin
    update public.store_settings set order_mode = 'pickup_only' where id = 1;
    raise exception 'an unknown mode was saved';
  exception when check_violation then null;
  end;
  begin
    update public.store_settings set order_mode = null where id = 1;
    raise exception 'a null mode was saved';
  exception when not_null_violation then null;
  end;

  -- Visitors can read the mode but never change it.
  set local role anon;
  if (select order_mode from public.store_settings where id = 1) <> 'disabled' then
    raise exception 'anon cannot read the mode';
  end if;
  begin
    update public.store_settings set order_mode = 'both' where id = 1;
    get diagnostics v_rows = row_count;
    if v_rows > 0 then raise exception 'anon changed the mode'; end if;
  exception when insufficient_privilege then null;
  end;
  reset role;
end $$;

select 'store_order_mode: ok' as result;
rollback;
