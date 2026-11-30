# Seed existing data into a new Supabase project

The seeding CLI reuses the backend's schema-aware, insert-only Supabase migration engine. It does not run during Express startup and never deletes, truncates, upserts, or updates destination application rows. The detailed schema, Auth, Storage, partial-run, and recovery notes are in [`SUPABASE_MIGRATION.md`](./SUPABASE_MIGRATION.md).

## Setup

Keep these four values in `backend/.env` only:

```env
OLD_SUPABASE_URL=https://old-project-ref.supabase.co
OLD_SUPABASE_SERVICE_ROLE_KEY=old-project-service-role-key
NEW_SUPABASE_URL=https://new-project-ref.supabase.co
NEW_SUPABASE_SERVICE_ROLE_KEY=new-project-service-role-key
```

The scripts read these credentials directly from `backend/.env`; they do not read them from frontend or shell configuration. Never commit or print service-role keys. Before using the commands, install `backend/supabase/migration_inventory.sql` in both Supabase projects. This is required for table, column, primary-key, foreign-key, unique-constraint, index, and sequence inspection. The script reports schema differences and never creates application tables or columns.

Run the commands from `backend/`:

```powershell
cd backend
```

## Dry run

```powershell
npm run db:seed:dry
```

The command performs read-only, paginated inspection of application tables, Auth users, and Storage buckets/files. It reports source and destination counts, missing rows/IDs, shared IDs that will be skipped, internal duplicate/null primary keys, missing tables/columns/constraints/indexes, foreign-key problems, and Storage paths that are absent at the destination. It writes a private report to `migration-reports/latest-seed.json`. Schema differences also produce `migration-reports/schema-migration-plan.md` for manual review.

Resolve critical schema and relationship issues manually, rerun the dry run, and proceed only after reviewing the report. Destination-only rows, tables, buckets, and files are preserved.

## Execute seeding

```powershell
npm run db:seed
```

The script repeats the preflight and then asks for the exact confirmation `MIGRATE`. Any other input cancels without writes. After confirmation it creates missing Auth users without passwords, inserts missing public-table rows in foreign-key dependency order, advances serial/identity sequences only when needed, and copies missing Storage objects without overwriting existing paths. It records a private execution report at `migration-reports/latest-seed-execution.json` and a general latest report at `latest-seed.json`.

Auth UUIDs/passwords cannot be cloned through this supported Admin API flow. The script maps `public.users.auth_user_id` to destination Auth IDs; accounts it creates need a password recovery/reset process. Storage policies and provider-generated object timestamps are not copied; review policies separately.

## Verify

```powershell
npm run db:seed:verify
```

This read-only check compares schema compatibility, table counts and primary-key IDs, Auth identity matches, foreign-key integrity, Storage paths, and the latest seed execution's failures/skips. It writes `migration-reports/latest-seed-verification.json`, prints `Seeding verification: PASS` or `FAIL`, and exits nonzero on failure.

## Partial failure and recovery

The seeder inserts only IDs absent from the destination. If a run stops partway through, inspect the latest seed execution report, correct the reported schema/data/API issue, run the dry run again, and rerun `npm run db:seed`. Existing destination IDs and object paths are skipped on subsequent runs. No rollback or destination deletion is performed. Keep the gitignored `migration-reports/` directory private because it contains record/Auth IDs and Storage paths.

Never execute against a production destination until the dry-run report has been reviewed and the person responsible for the destination has explicitly approved it.
