-- Read-only schema inventory used by scripts/migrateSupabase.js and
-- scripts/verifyMigration.js. Run this manually in BOTH Supabase projects.
-- It does not create or alter application tables or data.

create or replace function public.migration_inventory()
returns jsonb
language sql
security definer
set search_path = pg_catalog, information_schema, public
as $$
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'schema', t.table_schema,
      'name', t.table_name,
      'type', t.table_type,
      'sequence_sync_available', exists (
        select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'migration_sync_sequences' and p.pronargs = 1
      ),
      'columns', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'name', c.column_name,
          'ordinal', c.ordinal_position,
          'data_type', c.data_type,
          'udt_name', c.udt_name,
          'nullable', c.is_nullable = 'YES',
          'default', c.column_default,
          'identity', c.is_identity = 'YES',
          'identity_generation', c.identity_generation,
          'generated', c.is_generated,
          'sequence_name', pg_get_serial_sequence(format('%I.%I', c.table_schema, c.table_name), c.column_name)
        ) order by c.ordinal_position), '[]'::jsonb)
        from information_schema.columns c
        where c.table_schema = t.table_schema and c.table_name = t.table_name
      ),
      'primary_key', (
        select coalesce(jsonb_agg(k.column_name order by k.ordinal_position), '[]'::jsonb)
        from (
          select kcu.column_name, kcu.ordinal_position
          from information_schema.table_constraints tc
          join information_schema.key_column_usage kcu
            on kcu.constraint_schema = tc.constraint_schema
           and kcu.constraint_name = tc.constraint_name
           and kcu.table_schema = tc.table_schema and kcu.table_name = tc.table_name
          where tc.constraint_type = 'PRIMARY KEY'
            and tc.table_schema = t.table_schema and tc.table_name = t.table_name
        ) k
      ),
      'primary_key_definition', (
        select pg_get_constraintdef(pc.oid, true)
        from pg_constraint pc
        join pg_class pt on pt.oid = pc.conrelid
        join pg_namespace pn on pn.oid = pt.relnamespace
        where pc.contype = 'p' and pn.nspname = t.table_schema and pt.relname = t.table_name
        limit 1
      ),
      'foreign_keys', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'name', fk.constraint_name,
          'columns', fk.columns,
          'referenced_schema', fk.referenced_schema,
          'referenced_table', fk.referenced_table,
          'referenced_columns', fk.referenced_columns,
          'definition', fk.definition
        ) order by fk.constraint_name), '[]'::jsonb)
        from (
          select pc.conname as constraint_name,
            (select jsonb_agg(src_att.attname order by src_key.ordinality)
             from unnest(pc.conkey) with ordinality as src_key(attnum, ordinality)
             join pg_attribute src_att on src_att.attrelid = pc.conrelid and src_att.attnum = src_key.attnum) as columns,
            ref_ns.nspname as referenced_schema,
            ref_table.relname as referenced_table,
            (select jsonb_agg(ref_att.attname order by ref_key.ordinality)
             from unnest(pc.confkey) with ordinality as ref_key(attnum, ordinality)
             join pg_attribute ref_att on ref_att.attrelid = pc.confrelid and ref_att.attnum = ref_key.attnum) as referenced_columns,
            pg_get_constraintdef(pc.oid, true) as definition
          from pg_constraint pc
          join pg_class src_table on src_table.oid = pc.conrelid
          join pg_namespace src_ns on src_ns.oid = src_table.relnamespace
          join pg_class ref_table on ref_table.oid = pc.confrelid
          join pg_namespace ref_ns on ref_ns.oid = ref_table.relnamespace
          where pc.contype = 'f'
            and src_ns.nspname = t.table_schema and src_table.relname = t.table_name
        ) fk
      ),
      'unique_constraints', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'name', u.constraint_name, 'columns', u.columns, 'definition', u.definition
        ) order by u.constraint_name), '[]'::jsonb)
        from (
          select tc.constraint_name,
            jsonb_agg(kcu.column_name order by kcu.ordinal_position) as columns,
            pg_get_constraintdef(pc.oid, true) as definition
          from information_schema.table_constraints tc
          join information_schema.key_column_usage kcu
            on kcu.constraint_schema = tc.constraint_schema
           and kcu.constraint_name = tc.constraint_name
           and kcu.table_schema = tc.table_schema and kcu.table_name = tc.table_name
          join pg_constraint pc on pc.conname = tc.constraint_name
          join pg_class pt on pt.oid = pc.conrelid and pt.relname = tc.table_name
          join pg_namespace pn on pn.oid = pt.relnamespace and pn.nspname = tc.table_schema
          where tc.constraint_type = 'UNIQUE'
            and tc.table_schema = t.table_schema and tc.table_name = t.table_name
          group by tc.constraint_name, pc.oid
        ) u
      ),
      'indexes', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'name', i.indexname, 'definition', i.indexdef
        ) order by i.indexname), '[]'::jsonb)
        from pg_indexes i
        where i.schemaname = t.table_schema and i.tablename = t.table_name
      )
    ) order by t.table_schema, t.table_name
  ), '[]'::jsonb)
  from information_schema.tables t
  where t.table_schema = 'public'
    and t.table_type in ('BASE TABLE', 'VIEW', 'FOREIGN')
    and t.table_name not like 'pg_%'
$$;

revoke all on function public.migration_inventory() from public, anon, authenticated;
grant execute on function public.migration_inventory() to service_role;

-- Call only after an approved data migration. It advances destination sequences
-- to at least the current maximum key and never moves them backwards.
create or replace function public.migration_sync_sequences(table_names text[])
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, information_schema, public
as $$
declare
  item record;
  sequence_value bigint;
  table_max bigint;
  result_rows jsonb := '[]'::jsonb;
begin
  if table_names is null then
    raise exception 'table_names is required';
  end if;

  for item in
    select c.table_schema, c.table_name, c.column_name,
      pg_get_serial_sequence(format('%I.%I', c.table_schema, c.table_name), c.column_name) as sequence_name
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = any(table_names)
      and pg_get_serial_sequence(format('%I.%I', c.table_schema, c.table_name), c.column_name) is not null
  loop
    execute format('select last_value from %s', item.sequence_name::regclass) into sequence_value;
    execute format('select max(%I)::bigint from %I.%I', item.column_name, item.table_schema, item.table_name) into table_max;
    if table_max is not null and table_max > sequence_value then
      perform setval(item.sequence_name::regclass, table_max, true);
      sequence_value := table_max;
    end if;
    result_rows := result_rows || jsonb_build_array(jsonb_build_object(
      'table', format('%I.%I', item.table_schema, item.table_name),
      'column', item.column_name,
      'sequence', item.sequence_name,
      'last_value', sequence_value
    ));
  end loop;
  return result_rows;
end;
$$;

revoke all on function public.migration_sync_sequences(text[]) from public, anon, authenticated;
grant execute on function public.migration_sync_sequences(text[]) to service_role;

notify pgrst, 'reload schema';
