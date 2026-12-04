-- Parking bay maintenance details and atomic status transitions.
-- Run after schema.sql and migrate_area_management.sql. Safe to re-run.

create table if not exists public.parking_slot_maintenance (
  id uuid primary key default gen_random_uuid(),
  slot_id uuid not null references public.parking_slots(id) on delete cascade,
  reason text not null,
  reported_by uuid references public.users(id) on delete set null,
  reported_at timestamptz not null default now(),
  notes text,
  status text not null default 'active' check (status in ('active', 'resolved')),
  resolved_by uuid references public.users(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists uq_active_parking_slot_maintenance
  on public.parking_slot_maintenance (slot_id) where status = 'active';

create index if not exists idx_parking_slot_maintenance_history
  on public.parking_slot_maintenance (slot_id, reported_at desc);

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

create or replace function public.resolve_parking_slot_maintenance(
  p_slot_id uuid,
  p_resolved_by uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_slot_status text;
begin
  select s.status into v_slot_status
  from public.parking_slots s
  where s.id = p_slot_id
  for update;

  if not found then
    raise exception 'Parking slot not found.';
  end if;
  if v_slot_status <> 'maintenance' then
    raise exception 'This bay is not under maintenance.';
  end if;

  update public.parking_slot_maintenance
  set status = 'resolved', resolved_by = p_resolved_by, resolved_at = now()
  where slot_id = p_slot_id and status = 'active';

  update public.parking_slots
  set status = 'available'
  where id = p_slot_id;

  return jsonb_build_object('slot_id', p_slot_id, 'status', 'available');
end;
$$;

revoke all on function public.start_parking_slot_maintenance(uuid, uuid, text, text) from public;
revoke all on function public.start_parking_slot_maintenance(uuid, uuid, text, text) from anon, authenticated;
grant execute on function public.start_parking_slot_maintenance(uuid, uuid, text, text) to service_role;

revoke all on function public.resolve_parking_slot_maintenance(uuid, uuid) from public;
revoke all on function public.resolve_parking_slot_maintenance(uuid, uuid) from anon, authenticated;
grant execute on function public.resolve_parking_slot_maintenance(uuid, uuid) to service_role;
