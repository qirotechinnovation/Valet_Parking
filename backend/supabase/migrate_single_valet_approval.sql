-- Replace the dual Admin + Manager gate with one atomic approval by either role.
-- Applies to databases that already ran migrate_staff_joining_requests.sql.

begin;

alter table public.users
  add column if not exists approved_by uuid references public.users(id) on delete set null,
  add column if not exists approved_by_role text,
  add column if not exists approved_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'users_approved_by_role_check'
      and conrelid = 'public.users'::regclass
  ) then
    alter table public.users
      add constraint users_approved_by_role_check
      check (approved_by_role in ('admin', 'manager'));
  end if;
end
$$;

drop function if exists public.approve_valet_joining_request(uuid, text);
create or replace function public.approve_valet_joining_request(
  p_user_id uuid,
  p_approver text,
  p_approver_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user public.users%rowtype;
  v_approver_role text;
  v_employee_id uuid;
  v_assignment_count integer;
  v_activated boolean := false;
  v_changed boolean := false;
begin
  if p_approver is null or p_approver not in ('admin', 'manager') or p_approver_id is null then
    raise exception using errcode = 'P0001', message = 'Invalid approver.';
  end if;

  select role into v_approver_role from public.users where id = p_approver_id;
  if not found or (p_approver = 'admin' and v_approver_role <> 'super_admin')
     or (p_approver = 'manager' and v_approver_role not in ('manager', 'parking_admin')) then
    raise exception using errcode = 'P0001', message = 'The approver is not authorized for this decision.';
  end if;

  select * into v_user from public.users where id = p_user_id for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'Staff request not found.';
  end if;
  if v_user.role <> 'valet' then
    raise exception using errcode = 'P0001', message = 'This is not a valet joining request.';
  end if;
  if v_user.approval_status = 'rejected' then
    raise exception using errcode = 'P0001', message = 'A rejected joining request cannot be approved.';
  end if;

  if v_user.approval_status = 'pending' then
    select id into v_employee_id
    from public.employees
    where email = v_user.email and role = 'valet'
    for update;
    if not found then
      raise exception using errcode = 'P0001', message = 'The pending Valet employee record could not be found.';
    end if;
    if not exists (select 1 from public.valet_assignments where valet_id = v_employee_id) then
      raise exception using errcode = 'P0001', message = 'The pending Valet has no branch or floor assignment.';
    end if;

    update public.users
    set approval_status = 'approved',
        is_active = true,
        admin_approval_status = case when p_approver = 'admin' then 'accepted' else admin_approval_status end,
        manager_approval_status = case when p_approver = 'manager' then 'accepted' else manager_approval_status end,
        approved_by = p_approver_id,
        approved_by_role = p_approver,
        approved_at = now()
    where id = p_user_id and approval_status = 'pending'
    returning * into v_user;
    if not found then
      raise exception using errcode = 'P0001', message = 'This joining request has already been processed.';
    end if;

    update public.employees set is_active = true where id = v_employee_id;
    update public.valet_assignments set is_active = true where valet_id = v_employee_id;
    get diagnostics v_assignment_count = row_count;
    if v_assignment_count = 0 then
      raise exception using errcode = 'P0001', message = 'The pending Valet has no branch or floor assignment.';
    end if;
    v_activated := true;
    v_changed := true;
  elsif v_user.approval_status <> 'approved' or not v_user.is_active then
    raise exception using errcode = 'P0001', message = 'This joining request is not pending approval.';
  end if;

  return jsonb_build_object('user', to_jsonb(v_user), 'activated', v_activated, 'changed', v_changed);
end;
$$;

revoke all on function public.approve_valet_joining_request(uuid, text, uuid) from public;
revoke all on function public.approve_valet_joining_request(uuid, text, uuid) from anon;
revoke all on function public.approve_valet_joining_request(uuid, text, uuid) from authenticated;
grant execute on function public.approve_valet_joining_request(uuid, text, uuid) to service_role;

-- Finalize legacy pending Valet requests that already had either approval
-- recorded under the old workflow. The old schema did not retain approver IDs
-- or decision timestamps, so those historical values remain unknown.
create temporary table _single_approval_backfill on commit drop as
select id, email, admin_approval_status, manager_approval_status
from public.users u
where u.role = 'valet'
  and u.approval_status = 'pending'
  and (u.admin_approval_status = 'accepted' or u.manager_approval_status = 'accepted')
  and exists (select 1 from public.employees e where e.email = u.email and e.role = 'valet')
  and exists (
    select 1 from public.valet_assignments a
    join public.employees e on e.id = a.valet_id
    where e.email = u.email and e.role = 'valet'
  );

update public.users u
set approval_status = 'approved',
    is_active = true,
    approved_by = null,
    approved_by_role = case
      when b.admin_approval_status = 'accepted' and b.manager_approval_status <> 'accepted' then 'admin'
      when b.manager_approval_status = 'accepted' and b.admin_approval_status <> 'accepted' then 'manager'
      else null
    end,
    approved_at = null
from _single_approval_backfill b
where u.id = b.id;

update public.employees e
set is_active = true
from _single_approval_backfill b
where e.email = b.email and e.role = 'valet';

update public.valet_assignments a
set is_active = true
from public.employees e
join _single_approval_backfill b on b.email = e.email
where a.valet_id = e.id and e.role = 'valet';

commit;
