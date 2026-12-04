-- Allow free-text maintenance reasons while keeping the reason required.
begin;

do $$
declare
  reason_constraint record;
begin
  for reason_constraint in
    select conname
    from pg_constraint
    where conrelid = 'public.parking_slot_maintenance'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%reason%'
  loop
    execute format(
      'alter table public.parking_slot_maintenance drop constraint %I',
      reason_constraint.conname
    );
  end loop;
end;
$$;

alter table public.parking_slot_maintenance
  alter column reason set not null;

create or replace function public.start_parking_slot_maintenance(
  p_slot_id uuid,
  p_reported_by uuid,
  p_reason text,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_slot_status text;
  v_slot_number text;
  v_maintenance_id uuid;
begin
  if p_reason is null or nullif(trim(p_reason), '') is null then
    raise exception 'Enter a maintenance reason.';
  end if;

  select s.status, s.slot_number into v_slot_status, v_slot_number
  from public.parking_slots s
  where s.id = p_slot_id
  for update;

  if not found then
    raise exception 'Parking slot not found.';
  end if;
  if v_slot_status = 'occupied' then
    raise exception 'An occupied bay cannot be marked for maintenance.';
  end if;
  if exists (
    select 1 from public.parking_sessions ps
    where ps.parking_slot = v_slot_number
      and ps.status in ('checked_in', 'parked', 'retrieval_requested', 'retrieving', 'ready_for_pickup')
  ) then
    raise exception 'A bay with an active parking session cannot be marked for maintenance.';
  end if;
  if exists (
    select 1 from public.parking_slot_maintenance m
    where m.slot_id = p_slot_id and m.status = 'active'
  ) then
    raise exception 'This bay already has active maintenance details.';
  end if;

  update public.parking_slots
  set status = 'maintenance'
  where id = p_slot_id;

  insert into public.parking_slot_maintenance (slot_id, reason, reported_by, notes)
  values (p_slot_id, trim(p_reason), p_reported_by, nullif(trim(p_notes), ''))
  returning id into v_maintenance_id;

  return jsonb_build_object(
    'id', v_maintenance_id,
    'slot_id', p_slot_id,
    'status', 'active'
  );
end;
$$;

commit;
