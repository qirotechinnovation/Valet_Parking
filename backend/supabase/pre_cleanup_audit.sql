-- Read-only pre-cleanup inventory. Run in Supabase SQL Editor.
-- This file contains no DELETE, UPDATE, TRUNCATE, DDL, or schema changes.
-- Do not treat records as test data based only on role, age, or non-admin status.

-- 1) Generate an exact row-count query for every base table outside PostgreSQL
--    system schemas. Copy the returned SQL into a new query and run it for counts.
select string_agg(
  format(
    'select %L::text as table_schema, %L::text as table_name, count(*)::bigint as exact_rows from %I.%I',
    table_schema,
    table_name,
    table_schema,
    table_name
  ),
  E'\nunion all\n' order by table_schema, table_name
) as exact_count_sql
from information_schema.tables
where table_schema <> 'information_schema'
  and left(table_schema, 3) <> 'pg_'
  and table_type = 'BASE TABLE';

-- 2) Exact foreign-key dependency map, including delete behavior.
select
  source_ns.nspname as source_schema,
  source_table.relname as source_table,
  constraint_row.conname as foreign_key,
  target_ns.nspname as referenced_schema,
  target_table.relname as referenced_table,
  pg_get_constraintdef(constraint_row.oid, true) as definition,
  case constraint_row.confdeltype
    when 'a' then 'NO ACTION'
    when 'r' then 'RESTRICT'
    when 'c' then 'CASCADE'
    when 'n' then 'SET NULL'
    when 'd' then 'SET DEFAULT'
  end as on_delete
from pg_constraint constraint_row
join pg_class source_table on source_table.oid = constraint_row.conrelid
join pg_namespace source_ns on source_ns.oid = source_table.relnamespace
join pg_class target_table on target_table.oid = constraint_row.confrelid
join pg_namespace target_ns on target_ns.oid = target_table.relnamespace
where constraint_row.contype = 'f'
  and source_ns.nspname <> 'information_schema'
  and left(source_ns.nspname, 3) <> 'pg_'
order by source_schema, source_table, foreign_key;

-- 3) Show every Auth account and public.users link so the Admin can be
--    identified by matching the known login to both UUIDs. Do not select an
--    Admin solely because its email or role looks like an Admin.
--    This does not return password hashes or credentials.
select
  auth_user.id as auth_user_id,
  auth_user.email as auth_email,
  auth_user.raw_app_meta_data ->> 'provider' as auth_provider,
  auth_user.raw_app_meta_data ->> 'role' as auth_app_role,
  auth_user.created_at as auth_created_at,
  auth_user.deleted_at as auth_deleted_at,
  application_user.id as public_user_id,
  application_user.name as public_name,
  application_user.email as public_email,
  application_user.role as public_role,
  application_user.is_active as public_is_active,
  application_user.auth_user_id as linked_auth_user_id
from auth.users auth_user
full outer join public.users application_user
  on application_user.auth_user_id = auth_user.id
order by auth_user.created_at nulls last, application_user.created_at nulls last;

-- 4) Inventory RLS policies and user-defined triggers so the cleanup review
--    can confirm they remain untouched.
select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_policies
where schemaname <> 'information_schema'
  and left(schemaname, 3) <> 'pg_'
order by schemaname, tablename, policyname;

select
  trigger_ns.nspname as table_schema,
  trigger_table.relname as table_name,
  trigger_row.tgname as trigger_name,
  pg_get_triggerdef(trigger_row.oid, true) as definition
from pg_trigger trigger_row
join pg_class trigger_table on trigger_table.oid = trigger_row.tgrelid
join pg_namespace trigger_ns on trigger_ns.oid = trigger_table.relnamespace
where not trigger_row.tgisinternal
  and trigger_ns.nspname <> 'information_schema'
  and left(trigger_ns.nspname, 3) <> 'pg_'
order by table_schema, table_name, trigger_name;

-- 5) After a reviewed cleanup, replace the UUID below with the manually
--    confirmed Admin Auth UUID and run these read-only verification checks.
--    This deliberately does not infer the Admin from role or email.
-- select id, email, created_at, deleted_at
-- from auth.users
-- where id = 'REPLACE_WITH_CONFIRMED_ADMIN_AUTH_UUID'::uuid;
--
-- select id, name, email, role, auth_user_id, is_active
-- from public.users
-- where auth_user_id = 'REPLACE_WITH_CONFIRMED_ADMIN_AUTH_UUID'::uuid;
--
-- select count(*) as non_admin_auth_accounts_remaining
-- from auth.users
-- where id <> 'REPLACE_WITH_CONFIRMED_ADMIN_AUTH_UUID'::uuid;
--
-- select count(*) as non_admin_application_users_remaining
-- from public.users
-- where id <> (
--   select id from public.users
--   where auth_user_id = 'REPLACE_WITH_CONFIRMED_ADMIN_AUTH_UUID'::uuid
-- );
