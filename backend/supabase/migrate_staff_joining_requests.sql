-- Adds an explicit approval state for public staff joining requests.
-- Existing inactive staff are treated as pending to preserve the legacy
-- approval workflow; active staff are treated as approved.

begin;

alter table public.users
  add column if not exists approval_status text,
  add column if not exists admin_approval_status text,
  add column if not exists manager_approval_status text;

update public.users
set approval_status = case
  when is_active then 'approved'
  else 'pending'
end
where approval_status is null;

-- Existing valet requests become pending for both approvers. Existing active
-- or rejected accounts retain their already completed overall state.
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

-- Serialize Admin and Manager decisions on the same users row so a racing
-- approval cannot lose the other decision or leave an approved request inactive.
create or replace function public.approve_valet_joining_request(
  p_user_id uuid,
  p_approver text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user public.users%rowtype;
  v_activated boolean := false;
  v_changed boolean := false;
begin
  if p_approver not in ('admin', 'manager') then
    raise exception using errcode = 'P0001', message = 'Invalid approver.';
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
    if p_approver = 'admin' and v_user.admin_approval_status = 'pending' then
      update public.users set admin_approval_status = 'accepted', is_active = false
      where id = p_user_id and admin_approval_status = 'pending'
      returning * into v_user;
      v_changed := true;
    elsif p_approver = 'manager' and v_user.manager_approval_status = 'pending' then
      update public.users set manager_approval_status = 'accepted', is_active = false
      where id = p_user_id and manager_approval_status = 'pending'
      returning * into v_user;
      v_changed := true;
    end if;

    if v_user.admin_approval_status = 'accepted'
       and v_user.manager_approval_status = 'accepted' then
      update public.users
      set approval_status = 'approved', is_active = true
      where id = p_user_id and approval_status = 'pending'
      returning * into v_user;
      v_activated := true;
    end if;
  end if;

  return jsonb_build_object('user', to_jsonb(v_user), 'activated', v_activated, 'changed', v_changed);
end;
$$;

revoke all on function public.approve_valet_joining_request(uuid, text) from public;
revoke all on function public.approve_valet_joining_request(uuid, text) from anon;
revoke all on function public.approve_valet_joining_request(uuid, text) from authenticated;
grant execute on function public.approve_valet_joining_request(uuid, text) to service_role;

commit;
