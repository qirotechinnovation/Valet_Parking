-- Add recipient-scoped in-app notification metadata without deleting or
-- rewriting existing notification history.
begin;

alter table public.notifications
  add column if not exists recipient_auth_id uuid,
  add column if not exists title text,
  add column if not exists notification_type text,
  add column if not exists related_entity_id uuid,
  add column if not exists branch_id uuid references public.parking_buildings(id) on delete set null,
  add column if not exists is_read boolean not null default false;

-- Preserve legacy staff notifications while making them addressable by the
-- user's Supabase Auth ID. Customer records continue using recipient_id.
update public.notifications n
set recipient_auth_id = u.auth_user_id,
    title = coalesce(n.title, 'Parking update'),
    notification_type = coalesce(n.notification_type, 'legacy')
from public.users u
where n.recipient_auth_id is null
  and n.recipient_id = u.id
  and u.auth_user_id is not null;

update public.notifications
set title = coalesce(title, 'Parking update'),
    notification_type = coalesce(notification_type, 'legacy')
where title is null or notification_type is null;

-- Legacy rows had no read state in the old UI. Keep them in history without
-- presenting the entire old backlog as newly unread after deployment.
update public.notifications
set is_read = true
where notification_type = 'legacy' and title = 'Parking update';

create index if not exists idx_notifications_auth_unread_created
  on public.notifications(recipient_auth_id, is_read, created_at desc)
  where recipient_auth_id is not null;

create unique index if not exists uq_notifications_auth_event
  on public.notifications(recipient_auth_id, notification_type, related_entity_id);

alter table public.notifications enable row level security;

-- Remove prior policies so permissive legacy policies cannot widen access.
do $$
declare p record;
begin
  for p in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'notifications'
  loop
    execute format('drop policy if exists %I on public.notifications', p.policyname);
  end loop;
end;
$$;

create policy notifications_select_own_authorized_branch
on public.notifications for select to authenticated
using (
  recipient_auth_id = (select auth.uid())
  and channel = 'in_app'
);

grant select on public.notifications to authenticated;
revoke insert, update, delete on public.notifications from anon, authenticated;

do $$
begin
  alter publication supabase_realtime add table public.notifications;
exception when duplicate_object then
  null;
end;
$$;

commit;
