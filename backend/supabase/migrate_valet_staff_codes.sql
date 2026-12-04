-- Hotel-scoped, collision-safe IDs for newly created Valet employees.
-- Run after migrate_area_management.sql (parking_buildings and valet_assignments).
-- Safe to re-run; existing employee IDs and staff_code values are preserved.

alter table public.employees
  add column if not exists staff_code text;

create unique index if not exists uq_employees_staff_code
  on public.employees (staff_code)
  where staff_code is not null;

-- Keep counters after an employee or hotel is deleted so codes are never reused.
create table if not exists public.valet_staff_id_counters (
  building_id uuid primary key,
  next_number bigint not null default 1 check (next_number > 0)
);

create or replace function public.generate_valet_staff_code(
  p_employee_id uuid,
  p_building_id uuid
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_building_name text;
  v_prefix text;
  v_next bigint;
  v_staff_code text;
  v_existing_code text;
begin
  select b.building_name
    into v_building_name
  from public.parking_buildings b
  where b.id = p_building_id;

  if v_building_name is null then
    raise exception 'Hotel branch not found for Valet ID generation.';
  end if;

  if not exists (
    select 1
    from public.employees e
    join public.valet_assignments va on va.valet_id = e.id and va.is_active
    join public.parking_floors f on f.id = va.floor_id
    where e.id = p_employee_id
      and e.role = 'valet'
      and f.building_id = p_building_id
  ) then
    raise exception 'Valet must have an active assignment in the selected hotel branch.';
  end if;

  select e.staff_code
    into v_existing_code
  from public.employees e
  where e.id = p_employee_id
    and e.staff_code is not null;

  if v_existing_code is not null then
    return v_existing_code;
  end if;

  v_prefix := upper(left(regexp_replace(v_building_name, '[^[:alpha:]]', '', 'g'), 3));
  if length(v_prefix) = 0 then
    v_prefix := 'HOT';
  elsif length(v_prefix) < 3 then
    v_prefix := rpad(v_prefix, 3, 'X');
  end if;

  -- Serialize allocation for matching prefixes too, since distinct hotels
  -- can share the same first three letters and staff_code is globally unique.
  perform pg_advisory_xact_lock(hashtext('valet-staff-id:' || v_prefix));

  insert into public.valet_staff_id_counters (building_id, next_number)
  values (p_building_id, 1)
  on conflict (building_id) do nothing;

  select c.next_number
    into v_next
  from public.valet_staff_id_counters c
  where c.building_id = p_building_id
  for update;

  loop
    v_staff_code := v_prefix || '-id-' || lpad(v_next::text, 2, '0');

    if not exists (
      select 1 from public.employees e where e.staff_code = v_staff_code
    ) then
      update public.employees e
      set staff_code = v_staff_code
      where e.id = p_employee_id
        and e.role = 'valet'
        and e.staff_code is null;

      if found then
        update public.valet_staff_id_counters
        set next_number = v_next + 1
        where building_id = p_building_id;
        return v_staff_code;
      end if;

      select e.staff_code
        into v_existing_code
      from public.employees e
      where e.id = p_employee_id;

      if v_existing_code is not null then
        return v_existing_code;
      end if;

      raise exception 'Valet employee not found for staff ID generation.';
    end if;

    v_next := v_next + 1;
    update public.valet_staff_id_counters
    set next_number = v_next
    where building_id = p_building_id;
  end loop;
end;
$$;

revoke all on function public.generate_valet_staff_code(uuid, uuid) from public;
revoke all on function public.generate_valet_staff_code(uuid, uuid) from anon, authenticated;
grant execute on function public.generate_valet_staff_code(uuid, uuid) to service_role;
