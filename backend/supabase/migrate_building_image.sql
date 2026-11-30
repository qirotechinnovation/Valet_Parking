-- Infra Management reads/writes this optional field on hotel branches.
-- Safe for existing projects; preserves all current branch data.
alter table public.parking_buildings
  add column if not exists image_url text;

notify pgrst, 'reload schema';
