-- Allow one active valet assignment per floor and backfill all floors for
-- existing valet employees, keeping each valet scoped to one assigned branch.
begin;

drop index if exists public.uq_active_post_per_valet;
create index if not exists idx_valet_assignments_valet_active
  on public.valet_assignments (valet_id, is_active);

do $$
declare
  valet_row record;
  floor_row record;
  v_assignment_id uuid;
  v_post_id uuid;
begin
  -- Pick the branch represented by the most recent active assignment (or the
  -- most recent historical assignment for inactive/pending employees).
  for valet_row in
    select distinct on (e.id)
      e.id as valet_id,
      e.is_active as employee_is_active,
      pf.building_id
    from public.employees e
    join public.valet_assignments va on va.valet_id = e.id
    join public.parking_floors pf on pf.id = va.floor_id
    where e.role in ('valet', 'valet_attendant')
      and pf.building_id is not null
    order by e.id, va.is_active desc, va.assigned_at desc, pf.floor_number asc
  loop
    -- Retire stale branch rows, then keep exactly one assignment per floor in
    -- the selected branch. This also cleans legacy duplicate active rows.
    update public.valet_assignments
    set is_active = false
    where valet_id = valet_row.valet_id
      and is_active = true;

    for floor_row in
      select id, floor_number
      from public.parking_floors
      where building_id = valet_row.building_id
      order by floor_number asc
    loop
      v_assignment_id := null;
      v_post_id := null;

      select va.id
      into v_assignment_id
      from public.valet_assignments va
      where va.valet_id = valet_row.valet_id
        and va.floor_id = floor_row.id
      order by va.assigned_at desc
      limit 1;

      select vp.id
      into v_post_id
      from public.valet_posts vp
      where vp.floor_id = floor_row.id
      order by case when vp.status = 'active' then 0 else 1 end, vp.created_at asc
      limit 1;

      if v_post_id is null then
        insert into public.valet_posts (floor_id, post_name)
        values (floor_row.id, 'Main Post')
        on conflict (floor_id, post_name) do update
          set post_name = excluded.post_name
        returning id into v_post_id;
      end if;

      if v_assignment_id is null then
        insert into public.valet_assignments
          (valet_id, floor_id, post_id, is_active)
        values
          (valet_row.valet_id, floor_row.id, v_post_id, valet_row.employee_is_active);
      else
        update public.valet_assignments
        set post_id = v_post_id,
            is_active = valet_row.employee_is_active
        where id = v_assignment_id;
      end if;
    end loop;
  end loop;
end;
$$;

create unique index if not exists uq_active_valet_floor
  on public.valet_assignments (valet_id, floor_id) where is_active;

commit;
