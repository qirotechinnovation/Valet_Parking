-- REVIEW ONLY: preserve the confirmed Admin and clear other public data.
-- Auth tables and Storage are never modified. Do not execute with cleanup_apply=true
-- until the Admin identity, FK report, and generated deletion order are reviewed.
-- This script never drops/changes persistent schema objects or storage buckets.

-- D. Transactional cleanup proposal. The default review run takes no table locks.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '0';
select set_config('app.cleanup_admin_auth_id', '16bed6df-7f47-4689-8be3-d9552612f2e9', true);
select set_config('app.cleanup_admin_public_id', '62a7b28a-d98a-48c3-b611-9ac3f33028e4', true);
select set_config('app.cleanup_apply', 'false', true);

do $cleanup_table_locks$
declare
  v_lock_table record;
begin
  if current_setting('app.cleanup_apply') = 'true' then
    for v_lock_table in
      select ns.nspname as schema_name, cls.relname as table_name
      from pg_class cls
      join pg_namespace ns on ns.oid = cls.relnamespace
      where ns.nspname = 'public'
        and cls.relkind in ('r', 'p')
      order by ns.nspname, cls.relname
    loop
      execute format(
        'lock table only %I.%I in share row exclusive mode',
        v_lock_table.schema_name,
        v_lock_table.table_name
      );
    end loop;
  end if;
end
$cleanup_table_locks$;

-- A. Confirmed identity lookup. Expected: exactly one row with both IDs linked.
select
  a.id as auth_id,
  a.email as auth_email,
  a.created_at as auth_created_at,
  u.id as public_user_id,
  u.name as public_name,
  u.email as public_email,
  u.role as public_role,
  u.auth_user_id as linked_auth_id
from auth.users a
join public.users u on u.auth_user_id = a.id
where a.id = '16bed6df-7f47-4689-8be3-d9552612f2e9'::uuid
  and lower(a.email) = lower('admin@gmail.com')
  and u.id = '62a7b28a-d98a-48c3-b611-9ac3f33028e4'::uuid
  and lower(u.email) = lower('admin@gmail.com')
  and u.role = 'super_admin';

-- B. Generate an exact table-wise row-count query for every non-system table.
-- Copy the returned SQL into a separate query and run it before approval.
select string_agg(
  format(
    'select %L::text as table_schema, %L::text as table_name, count(*)::bigint as exact_rows from %I.%I',
    table_schema, table_name, table_schema, table_name
  ),
  E'\nunion all\n' order by table_schema, table_name
) as exact_count_sql
from information_schema.tables
where table_schema = 'public'
  and table_type = 'BASE TABLE';

-- C. Actual FK dependency report, including cross-schema references and
--    delete behavior. The transaction below independently checks this catalog.
select
  src_ns.nspname as source_schema,
  src.relname as source_table,
  fk.conname as foreign_key,
  dst_ns.nspname as referenced_schema,
  dst.relname as referenced_table,
  pg_get_constraintdef(fk.oid, true) as definition,
  case fk.confdeltype
    when 'a' then 'NO ACTION'
    when 'r' then 'RESTRICT'
    when 'c' then 'CASCADE'
    when 'n' then 'SET NULL'
    when 'd' then 'SET DEFAULT'
  end as on_delete
from pg_constraint fk
join pg_class src on src.oid = fk.conrelid
join pg_namespace src_ns on src_ns.oid = src.relnamespace
join pg_class dst on dst.oid = fk.confrelid
join pg_namespace dst_ns on dst_ns.oid = dst.relnamespace
where fk.contype = 'f'
  and (src_ns.nspname = 'public' or dst_ns.nspname in ('public', 'auth'))
order by source_schema, source_table, foreign_key;

-- The temporary plan tables are transaction-local and do not alter public schema.
create temporary table cleanup_public_tables (
  schema_name name not null,
  table_name name not null,
  delete_order integer,
  primary key (schema_name, table_name)
) on commit drop;

create temporary table cleanup_public_fk_edges (
  child_schema name not null,
  child_table name not null,
  parent_schema name not null,
  parent_table name not null,
  constraint_name name not null,
  definition text not null,
  on_delete text not null
) on commit drop;

do $cleanup_preflight$
declare
  v_admin_auth_id uuid := current_setting('app.cleanup_admin_auth_id')::uuid;
  v_admin_public_id uuid := current_setting('app.cleanup_admin_public_id')::uuid;
  v_count bigint;
  v_bad_fks text;
  v_candidate record;
  v_next_order integer := 0;
  v_cycle_tables text;
  v_admin_approved_by uuid;
  v_column_exists boolean;
  v_admin_fk record;
  v_referenced_admin_id uuid;
  v_admin_has_outbound_ref boolean;
begin
  select count(*) into v_count from auth.users;
  if v_count <> 1 then
    raise exception 'Auth preflight failed: expected exactly one Auth account (the confirmed Admin), found %.', v_count;
  end if;

  select count(*) into v_count
  from auth.users
  where id = v_admin_auth_id
    and lower(email) = lower('admin@gmail.com');
  if v_count <> 1 then
    raise exception 'Admin Auth identity preflight failed: expected the confirmed Auth UUID/email once, found %.', v_count;
  end if;

  select count(*) into v_count
  from public.users
  where id = v_admin_public_id
    and auth_user_id = v_admin_auth_id
    and lower(email) = lower('admin@gmail.com')
    and role = 'super_admin';
  if v_count <> 1 then
    raise exception 'Admin public.users link preflight failed: expected the confirmed linked super_admin row once, found %.', v_count;
  end if;

  select count(*) into v_count
  from public.users
  where auth_user_id = v_admin_auth_id;
  if v_count <> 1 then
    raise exception 'Admin Auth UUID must link to exactly one public.users row; found %.', v_count;
  end if;

  -- If deleting another user would SET NULL or otherwise alter the preserved
  -- Admin row, stop and require an explicit review of that relationship.
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'users' and column_name = 'approved_by'
  ) into v_column_exists;
  if v_column_exists then
    execute 'select approved_by from public.users where id = $1'
      into v_admin_approved_by using v_admin_public_id;
    if v_admin_approved_by is not null and v_admin_approved_by <> v_admin_public_id then
      raise exception 'Admin public.users row references another user through approved_by; review this dependency before cleanup.';
    end if;
  end if;

  -- Check every outbound FK on the preserved public.users row. It may only
  -- point back to this Admin row or to the confirmed Admin Auth row; otherwise
  -- deleting the referenced public data could alter or remove the Admin row.
  for v_admin_fk in
    select fk.conname,
      target_ns.nspname as target_schema,
      target_table.relname as target_table,
      string_agg(format('a.%I = r.%I', source_att.attname, target_att.attname),
        ' AND ' order by source_key.ordinality) as join_condition
    from pg_constraint fk
    join pg_class target_table on target_table.oid = fk.confrelid
    join pg_namespace target_ns on target_ns.oid = target_table.relnamespace
    join lateral unnest(fk.conkey) with ordinality source_key(attnum, ordinality) on true
    join lateral unnest(fk.confkey) with ordinality target_key(attnum, ordinality)
      on target_key.ordinality = source_key.ordinality
    join pg_attribute source_att
      on source_att.attrelid = fk.conrelid and source_att.attnum = source_key.attnum
    join pg_attribute target_att
      on target_att.attrelid = fk.confrelid and target_att.attnum = target_key.attnum
    where fk.contype = 'f'
      and fk.conrelid = 'public.users'::regclass
    group by fk.conname, target_ns.nspname, target_table.relname
  loop
    if v_admin_fk.target_schema = 'public' and v_admin_fk.target_table = 'users' then
      execute format(
        'select r.id from public.users a join %I.%I r on %s where a.id = $1',
        v_admin_fk.target_schema, v_admin_fk.target_table, v_admin_fk.join_condition
      ) into v_referenced_admin_id using v_admin_public_id;
      if v_referenced_admin_id is not null and v_referenced_admin_id <> v_admin_public_id then
        raise exception 'Preserved Admin row references a non-Admin public.users row via FK %; manual review required.', v_admin_fk.conname;
      end if;
    elsif v_admin_fk.target_schema = 'auth' and v_admin_fk.target_table = 'users' then
      execute format(
        'select r.id from public.users a join %I.%I r on %s where a.id = $1',
        v_admin_fk.target_schema, v_admin_fk.target_table, v_admin_fk.join_condition
      ) into v_referenced_admin_id using v_admin_public_id;
      if v_referenced_admin_id is not null and v_referenced_admin_id <> v_admin_auth_id then
        raise exception 'Preserved Admin row references a non-Admin Auth row via FK %; manual review required.', v_admin_fk.conname;
      end if;
    else
      execute format(
        'select exists (select 1 from public.users a join %I.%I r on %s where a.id = $1)',
        v_admin_fk.target_schema, v_admin_fk.target_table, v_admin_fk.join_condition
      ) into v_admin_has_outbound_ref using v_admin_public_id;
      if v_admin_has_outbound_ref then
        raise exception 'Preserved Admin row references public data scheduled for deletion via FK %; manual review required.', v_admin_fk.conname;
      end if;
    end if;
  end loop;

  -- A non-public table that references public data is not silently modified.
  select string_agg(format('%I.%I (%I) -> %I.%I', src_ns.nspname, src.relname, fk.conname, dst_ns.nspname, dst.relname), '; ')
    into v_bad_fks
  from pg_constraint fk
  join pg_class src on src.oid = fk.conrelid
  join pg_namespace src_ns on src_ns.oid = src.relnamespace
  join pg_class dst on dst.oid = fk.confrelid
  join pg_namespace dst_ns on dst_ns.oid = dst.relnamespace
  where fk.contype = 'f'
    and dst_ns.nspname = 'public'
    and src_ns.nspname <> 'public';
  if v_bad_fks is not null then
    raise exception 'External FK dependencies reference public tables; manual review required: %', v_bad_fks;
  end if;

  -- User-defined DELETE triggers can have side effects outside the FK graph.
  -- Stop for review rather than risk changing Auth or other protected records.
  select string_agg(
    format('%I.%I trigger %I: %s', trigger_ns.nspname, trigger_table.relname,
      trigger_row.tgname, pg_get_triggerdef(trigger_row.oid, true)),
    '; '
  ) into v_bad_fks
  from pg_trigger trigger_row
  join pg_class trigger_table on trigger_table.oid = trigger_row.tgrelid
  join pg_namespace trigger_ns on trigger_ns.oid = trigger_table.relnamespace
  where not trigger_row.tgisinternal
    and trigger_ns.nspname = 'public'
    and (trigger_row.tgtype::integer & 8) <> 0;
  if v_bad_fks is not null then
    raise exception 'Public DELETE triggers require manual side-effect review before cleanup: %', v_bad_fks;
  end if;

  insert into pg_temp.cleanup_public_tables (schema_name, table_name)
  select ns.nspname::name, cls.relname::name
  from pg_class cls
  join pg_namespace ns on ns.oid = cls.relnamespace
  where ns.nspname = 'public'
    and cls.relkind in ('r', 'p')
    and not cls.relispartition;

  if not exists (select 1 from pg_temp.cleanup_public_tables) then
    raise exception 'No public base tables found; refusing cleanup.';
  end if;

  insert into pg_temp.cleanup_public_fk_edges
    (child_schema, child_table, parent_schema, parent_table, constraint_name, definition, on_delete)
  select distinct src_ns.nspname::name, src.relname::name, dst_ns.nspname::name, dst.relname::name,
    fk.conname::name,
    pg_get_constraintdef(fk.oid, true),
    case fk.confdeltype when 'a' then 'NO ACTION' when 'r' then 'RESTRICT'
      when 'c' then 'CASCADE' when 'n' then 'SET NULL' when 'd' then 'SET DEFAULT' end
  from pg_constraint fk
  join pg_class src on src.oid = fk.conrelid
  join pg_namespace src_ns on src_ns.oid = src.relnamespace
  join pg_class dst on dst.oid = fk.confrelid
  join pg_namespace dst_ns on dst_ns.oid = dst.relnamespace
  join pg_temp.cleanup_public_tables child
    on child.schema_name = src_ns.nspname and child.table_name = src.relname
  join pg_temp.cleanup_public_tables parent
    on parent.schema_name = dst_ns.nspname and parent.table_name = dst.relname
  where fk.contype = 'f'
    and src_ns.nspname = 'public'
    and dst_ns.nspname = 'public'
    -- Include CASCADE, RESTRICT, NO ACTION, SET DEFAULT, and self-FKs.
    -- SET NULL is the sole action omitted from the ordering dependency graph.
    and fk.confdeltype <> 'n';

  -- Refuse non-deferrable self-references with restrictive delete behavior.
  select string_agg(format('%I.%I (%I)', ns.nspname, cls.relname, fk.conname), '; ')
    into v_bad_fks
  from pg_constraint fk
  join pg_class cls on cls.oid = fk.conrelid
  join pg_namespace ns on ns.oid = cls.relnamespace
  where fk.contype = 'f'
    and fk.conrelid = fk.confrelid
    and ns.nspname = 'public'
    and fk.confdeltype not in ('c', 'n')
    and not fk.condeferrable;
  if v_bad_fks is not null then
    raise exception 'Restrictive self-referencing FKs need manual review: %', v_bad_fks;
  end if;

  -- Topological child-first order, calculated from the live FK catalog.
  loop
    select pending.schema_name, pending.table_name
      into v_candidate
    from pg_temp.cleanup_public_tables pending
    where pending.delete_order is null
      and not exists (
        select 1
        from pg_temp.cleanup_public_fk_edges edge
        join pg_temp.cleanup_public_tables child
          on child.schema_name = edge.child_schema and child.table_name = edge.child_table
        where edge.parent_schema = pending.schema_name
          and edge.parent_table = pending.table_name
          and child.delete_order is null
      )
    order by pending.schema_name, pending.table_name
    limit 1;

    exit when not found;
    v_next_order := v_next_order + 1;
    update pg_temp.cleanup_public_tables
      set delete_order = v_next_order
      where schema_name = v_candidate.schema_name and table_name = v_candidate.table_name;
  end loop;

  select string_agg(format('%I.%I', schema_name, table_name), ', ' order by schema_name, table_name)
    into v_cycle_tables
  from pg_temp.cleanup_public_tables
  where delete_order is null;
  if v_cycle_tables is not null then
    raise exception 'FK cycle prevents a verified delete order. No rows were deleted. Review cycle tables: %', v_cycle_tables;
  end if;

  -- Enforce the confirmed child-first chain from the live catalog, including
  -- the transitive CASCADE edge: payments -> sessions -> vehicles -> customers.
  if not exists (select 1 from pg_temp.cleanup_public_tables where table_name = 'payments')
     or not exists (select 1 from pg_temp.cleanup_public_tables where table_name = 'parking_sessions')
     or not exists (select 1 from pg_temp.cleanup_public_tables where table_name = 'vehicles')
     or not exists (select 1 from pg_temp.cleanup_public_tables where table_name = 'customers') then
    raise exception 'Expected dependency tables payments, parking_sessions, vehicles, and customers were not all found.';
  end if;
  if not (
    (select delete_order from pg_temp.cleanup_public_tables where table_name = 'payments')
      < (select delete_order from pg_temp.cleanup_public_tables where table_name = 'parking_sessions')
    and (select delete_order from pg_temp.cleanup_public_tables where table_name = 'parking_sessions')
      < (select delete_order from pg_temp.cleanup_public_tables where table_name = 'vehicles')
    and (select delete_order from pg_temp.cleanup_public_tables where table_name = 'vehicles')
      < (select delete_order from pg_temp.cleanup_public_tables where table_name = 'customers')
  ) then
    raise exception 'Live FK order is invalid: require payments before parking_sessions before vehicles before customers.';
  end if;
end
$cleanup_preflight$;

-- Review these live results before any approved run.
select * from pg_temp.cleanup_public_fk_edges
order by child_schema, child_table, parent_schema, parent_table, constraint_name;

select delete_order, format('%I.%I', schema_name, table_name) as table_to_clear
from pg_temp.cleanup_public_tables
order by delete_order;

do $cleanup_apply$
declare
  v_apply boolean := current_setting('app.cleanup_apply') = 'true';
  v_admin_auth_id uuid := current_setting('app.cleanup_admin_auth_id')::uuid;
  v_admin_public_id uuid := current_setting('app.cleanup_admin_public_id')::uuid;
  item record;
  v_count bigint;
begin
  if not v_apply then
    raise notice 'DRY RUN: no application or Auth rows were deleted.';
    return;
  end if;

  -- Delete every public table in FK-derived child-first order, preserving the
  -- exact confirmed public.users row. Auth and Storage are untouched.
  for item in
    select schema_name, table_name
    from pg_temp.cleanup_public_tables
    order by delete_order
  loop
    if item.schema_name = 'public' and item.table_name = 'users' then
      execute 'delete from public.users where id <> $1' using v_admin_public_id;
    else
      execute format('delete from %I.%I', item.schema_name, item.table_name);
    end if;
  end loop;

  -- No Auth or Storage tables/rows are modified by this cleanup.
  select count(*) into v_count from auth.users;
  if v_count <> 1 or not exists (
    select 1 from auth.users
    where id = v_admin_auth_id and lower(email) = lower('admin@gmail.com')
  ) then
    raise exception 'Verification failed: expected only the confirmed Admin Auth account; found % Auth users.', v_count;
  end if;

  select count(*) into v_count from public.users;
  if v_count <> 1 or not exists (
    select 1 from public.users
    where id = v_admin_public_id
      and auth_user_id = v_admin_auth_id
      and lower(email) = lower('admin@gmail.com')
      and role = 'super_admin'
  ) then
    raise exception 'Verification failed: expected only the confirmed linked Admin public.users row; found % users.', v_count;
  end if;

  for item in
    select schema_name, table_name
    from pg_temp.cleanup_public_tables
    where not (schema_name = 'public' and table_name = 'users')
  loop
    execute format('select count(*) from %I.%I', item.schema_name, item.table_name) into v_count;
    if v_count <> 0 then
      raise exception 'Verification failed: %.% still contains % rows.', item.schema_name, item.table_name, v_count;
    end if;
  end loop;
end
$cleanup_apply$;

-- Read-only post-cleanup checks. In the default dry-run these show current
-- counts; after an approved apply they must show one Admin in each account
-- table and zero rows in every other public base table.
select
  count(*) as auth_user_count,
  count(*) filter (where id = '16bed6df-7f47-4689-8be3-d9552612f2e9'::uuid) as confirmed_admin_auth_count
from auth.users;

select id, name, email, role, auth_user_id, is_active
from public.users
order by id;

select string_agg(
  format(
    'select %L::text as table_schema, %L::text as table_name, count(*)::bigint as exact_rows from %I.%I',
    table_schema, table_name, table_schema, table_name
  ),
  E'\nunion all\n' order by table_schema, table_name
) as post_cleanup_public_count_sql
from information_schema.tables
where table_schema = 'public'
  and table_type = 'BASE TABLE';

-- Default review run is rolled back. After separate approval only, set
-- cleanup_apply=true and change this final ROLLBACK to COMMIT.
rollback;
