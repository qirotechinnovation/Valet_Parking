-- Database smoke test for Admin-first, Manager-first, and duplicate approval.
-- Run after migrate_single_valet_approval.sql. All fixture rows roll back.
begin;

do $$
declare
  admin_id uuid := gen_random_uuid();
  manager_id uuid := gen_random_uuid();
  branch_one_id uuid := gen_random_uuid();
  floor_one_id uuid := gen_random_uuid();
  post_one_id uuid := gen_random_uuid();
  valet_one_user_id uuid := gen_random_uuid();
  valet_one_employee_id uuid := gen_random_uuid();
  branch_two_id uuid := gen_random_uuid();
  floor_two_id uuid := gen_random_uuid();
  post_two_id uuid := gen_random_uuid();
  valet_two_user_id uuid := gen_random_uuid();
  valet_two_employee_id uuid := gen_random_uuid();
  result jsonb;
  active_assignment_count integer;
begin
  insert into public.users (id, name, email, role, is_active)
  values
    (admin_id, 'Approval Smoke Admin', admin_id::text || '@approval-smoke.invalid', 'super_admin', true),
    (manager_id, 'Approval Smoke Manager', manager_id::text || '@approval-smoke.invalid', 'manager', true);

  insert into public.parking_buildings (id, building_name)
  values (branch_one_id, 'Approval Smoke Branch One'), (branch_two_id, 'Approval Smoke Branch Two');

  insert into public.parking_floors (id, building_id, floor_name, floor_number)
  values
    (floor_one_id, branch_one_id, 'Approval Smoke Floor One', 990001),
    (floor_two_id, branch_two_id, 'Approval Smoke Floor Two', 990002);

  insert into public.valet_posts (id, floor_id, post_name)
  values (post_one_id, floor_one_id, 'Approval Smoke Post One'),
         (post_two_id, floor_two_id, 'Approval Smoke Post Two');

  insert into public.users (
    id, name, email, role, is_active, approval_status,
    admin_approval_status, manager_approval_status
  ) values
    (valet_one_user_id, 'Approval Smoke Valet Admin First', valet_one_user_id::text || '@approval-smoke.invalid', 'valet', false, 'pending', 'pending', 'pending'),
    (valet_two_user_id, 'Approval Smoke Valet Manager First', valet_two_user_id::text || '@approval-smoke.invalid', 'valet', false, 'pending', 'pending', 'pending');

  insert into public.employees (id, name, role, email, is_active)
  values
    (valet_one_employee_id, 'Approval Smoke Valet Admin First', 'valet', valet_one_user_id::text || '@approval-smoke.invalid', false),
    (valet_two_employee_id, 'Approval Smoke Valet Manager First', 'valet', valet_two_user_id::text || '@approval-smoke.invalid', false);

  insert into public.valet_assignments (valet_id, post_id, floor_id, is_active)
  values
    (valet_one_employee_id, post_one_id, floor_one_id, false),
    (valet_two_employee_id, post_two_id, floor_two_id, false);

  -- Scenario 1: Admin alone approves; a later Manager call is a no-op.
  result := public.approve_valet_joining_request(valet_one_user_id, 'admin', admin_id);
  if result #>> '{user,approval_status}' <> 'approved'
     or result #>> '{user,is_active}' <> 'true'
     or result #>> '{user,approved_by}' <> admin_id::text
     or result #>> '{user,approved_by_role}' <> 'admin'
     or (result #>> '{user,approved_at}') is null
     or result ->> 'activated' <> 'true' then
    raise exception 'Admin-first approval did not finalize the request: %', result;
  end if;
  if not (select is_active from public.employees where id = valet_one_employee_id)
     or not (select is_active from public.valet_assignments where valet_id = valet_one_employee_id) then
    raise exception 'Admin-first approval did not activate employee and branch assignment.';
  end if;
  result := public.approve_valet_joining_request(valet_one_user_id, 'manager', manager_id);
  if result ->> 'activated' <> 'false' or result ->> 'changed' <> 'false'
     or result #>> '{user,approved_by}' <> admin_id::text then
    raise exception 'Second approval was not an idempotent no-op: %', result;
  end if;

  -- Scenario 2: Manager alone approves; a later Admin call is a no-op.
  result := public.approve_valet_joining_request(valet_two_user_id, 'manager', manager_id);
  if result #>> '{user,approval_status}' <> 'approved'
     or result #>> '{user,is_active}' <> 'true'
     or result #>> '{user,approved_by}' <> manager_id::text
     or result #>> '{user,approved_by_role}' <> 'manager'
     or (result #>> '{user,approved_at}') is null
     or result ->> 'activated' <> 'true' then
    raise exception 'Manager-first approval did not finalize the request: %', result;
  end if;
  if not (select is_active from public.employees where id = valet_two_employee_id)
     or not (select is_active from public.valet_assignments where valet_id = valet_two_employee_id) then
    raise exception 'Manager-first approval did not activate employee and branch assignment.';
  end if;
  result := public.approve_valet_joining_request(valet_two_user_id, 'admin', admin_id);
  if result ->> 'activated' <> 'false' or result ->> 'changed' <> 'false'
     or result #>> '{user,approved_by}' <> manager_id::text then
    raise exception 'Second approval was not an idempotent no-op: %', result;
  end if;

  select count(*) into active_assignment_count
  from public.valet_assignments
  where valet_id in (valet_one_employee_id, valet_two_employee_id) and is_active;
  if active_assignment_count <> 2 then
    raise exception 'Expected exactly one active assignment per approved Valet; found %.', active_assignment_count;
  end if;
end
$$;

rollback;
