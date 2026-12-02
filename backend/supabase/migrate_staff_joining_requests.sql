-- Adds an explicit approval state for public staff joining requests.
-- Existing inactive staff are treated as pending; active staff are approved.

begin;

alter table public.users
  add column if not exists approval_status text,
  add column if not exists admin_approval_status text,
  add column if not exists manager_approval_status text,
  add column if not exists approved_by uuid references public.users(id) on delete set null,
  add column if not exists approved_by_role text,
  add column if not exists approved_at timestamptz;

update public.users
set approval_status = case
  when is_active then 'approved'
  else 'pending'
end
where approval_status is null;

-- Preserve the legacy per-role approval fields on existing requests. The
-- single-approval RPC below finalizes a request on the first authorized vote.
update public.users
set
  admin_approval_status = case
    when role = 'valet' and approval_status = 'pending' then 'pending'
    when role = 'valet' and approval_status = 'rejected' then 'rejected'
    else 'accepted'
  end,
  manager_approval_status = case
    when role = 'valet' and approval_status = 'pending' then 'pending'
    when role = 'valet' and approval_status = 'rejected' then 'rejected'
    else 'accepted'
  end
where admin_approval_status is null or manager_approval_status is null;

alter table public.users
  alter column approval_status set default 'approved',
  alter column approval_status set not null,
  alter column admin_approval_status set default 'accepted',
  alter column admin_approval_status set not null,
  alter column manager_approval_status set default 'accepted',
  alter column manager_approval_status set not null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'users_approval_status_check'
      and conrelid = 'public.users'::regclass
  ) then
    alter table public.users
      add constraint users_approval_status_check
      check (approval_status in ('pending', 'approved', 'rejected'));
  end if;
end
$$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'users_admin_approval_status_check'
      and conrelid = 'public.users'::regclass
  ) then
    alter table public.users add constraint users_admin_approval_status_check
      check (admin_approval_status in ('pending', 'accepted', 'rejected'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'users_manager_approval_status_check'
      and conrelid = 'public.users'::regclass
  ) then
    alter table public.users add constraint users_manager_approval_status_check
      check (manager_approval_status in ('pending', 'accepted', 'rejected'));
  end if;
end
$$;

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

-- Either authorized role can approve and activate in one locked transaction.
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

commit;
