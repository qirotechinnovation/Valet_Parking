# Supabase database migration

This tool copies existing `public` base-table rows, Supabase Auth user records, and Storage bucket objects from an old Supabase project into a new one. It never deletes or updates destination records. Views and foreign tables are inventoried and reported, but are not copied as row data. The tool does not run during server startup.

## Before starting

1. Make a separate backup of both projects and confirm the destination is the intended project.
2. Put these values in `backend/.env` (never in frontend variables or source control):

   ```env
   OLD_SUPABASE_URL=https://old-project-ref.supabase.co
   OLD_SUPABASE_SERVICE_ROLE_KEY=old-project-service-role-key
   NEW_SUPABASE_URL=https://new-project-ref.supabase.co
   NEW_SUPABASE_SERVICE_ROLE_KEY=new-project-service-role-key
   ```

   These service-role credentials bypass Row Level Security. Keep `.env` private and rotate the keys if they are exposed. Do not paste them into terminal commands or logs.

3. In the SQL editor of **each** Supabase project, review and run `backend/supabase/migration_inventory.sql`. It installs a read-only inventory RPC for `service_role` plus a narrowly scoped sequence synchronization RPC. Neither creates application tables. The sequence RPC is called only after an approved execution, and only for source tables with serial/identity sequences; it advances destination sequences to at least the maximum key without moving them backwards. The scripts deliberately stop if required RPC support is missing; they do not guess table relationships or auto-create the RPC.
4. Compare the destination schema with `backend/supabase/schema.sql` and all applicable files in `backend/supabase/`. Resolve schema differences before execution.
5. Run commands from the backend directory:

   ```powershell
   cd backend
   ```

## Dry run

```powershell
npm run db:migrate:dry
```

This connects to both projects and performs no writes. It inventories public tables/views, columns, primary keys, foreign keys, unique constraints, indexes, row counts, paginated primary-key IDs, Auth users, Storage buckets and object paths. It reports source IDs absent from the destination, duplicate/null IDs, foreign-key orphans, Auth identity matches, and missing Storage data.

Read the terminal summary and the private `backend/migration-reports/latest-migration.json` report. When the destination schema is incomplete, the tool also creates `backend/migration-reports/schema-migration-plan.md` with the missing objects. Those report files can contain internal record IDs and are gitignored. Review and apply any schema changes manually, then rerun the dry run until `Schema ready: YES` and there are no critical errors.

`WOULD INSERT` means source primary-key IDs are not present in the destination. `IN SYNC` means all source IDs exist already. Destination-only rows and buckets are preserved. Missing indexes also block execution so the schema can be brought to parity before data is copied.

## Execute

Only after reviewing a clean dry run and confirming the destination:

```powershell
npm run db:migrate
```

The script repeats its preflight. It refuses to proceed on schema, key, dependency, Auth matching, or foreign-key issues. It asks for the exact word `MIGRATE`; anything else cancels without writes. After confirmation, it creates missing Auth users without passwords, inserts missing table rows in foreign-key dependency order, and copies missing Storage objects with `upsert: false`. It never uses `upsert`, `update`, `delete`, or `truncate` on destination application rows. Any row/file failure is written to the private report, and table migration stops after a table has insert failures. A partial run can be resumed safely after fixing the cause: rerun the dry run, then execute again; already-present primary keys and object paths are skipped.

## Auth users and passwords

Auth users are inspected and matched first by original Auth UUID, then by normalized email or phone. Supabase's supported Admin `createUser` API does not accept a caller-supplied Auth UUID, nor can a service-role API export or set a user's existing password hash. Missing Auth users are created with their source email/phone confirmation state and metadata, but **without a password**; `public.users.auth_user_id` is remapped to the destination Auth UUID. Existing destination Auth accounts are not overwritten. After migration, arrange password resets or a separate approved sign-in recovery flow for affected users. The script never reads, logs, exports, or migrates plaintext passwords, password hashes, sessions, MFA secrets, or OAuth provider tokens.

## Storage

The tool copies buckets absent from the destination with their public/file-size/MIME settings, then copies source object paths absent from each destination bucket. It does not overwrite existing object paths. Storage policies are not copied; review and install the required `storage.objects` RLS policies separately before exposing migrated files. Object creation timestamps and provider-internal object IDs are assigned by the destination Storage service and cannot be preserved through the Storage API.

## Verification

```powershell
npm run db:migrate:verify
```

Verification is read-only. It compares source/destination table counts and primary-key IDs, schema compatibility, duplicate/null primary keys, foreign-key relationships, and the previous migration report's failures/skips. It writes `backend/migration-reports/latest-verification.json`, exits `0` on `PASS`, and exits nonzero on `FAIL`. A destination can contain additional records; those are not errors as long as all source IDs and relationships are present.

## Recovery and troubleshooting

- A missing `migration_inventory()` error means the SQL file has not been run in one or both projects, or `service_role` cannot call it. Install/inspect the read-only function and retry.
- A schema failure produces `schema-migration-plan.md`. Apply reviewed DDL manually; the script never creates application tables or constraints.
- A failed insert or Storage copy is recorded without deleting successful destination records. Fix the reported cause, then repeat dry run and execute. Insert-only behavior makes reruns safe for rows with primary keys and files with paths.
- Tables with no primary key, duplicated keys, cycles in foreign-key dependencies, or unresolved/ambiguous Auth identities stop execution. Correct the schema/data or plan a separately reviewed migration for those objects.
- Keep `migration-reports/` private. It is gitignored, but it may contain record IDs, Auth IDs, file paths, and operational error details.
- Never run `db:migrate` against a production destination until the dry-run report has been reviewed and the person responsible for the destination has approved the typed confirmation.

## Expected command results

- `npm run db:migrate:dry`: a per-table `source`, `destination`, and `missing` summary, Auth/Storage/FK totals, and a private JSON report. It makes no database changes.
- `npm run db:migrate`: a preflight summary and interactive confirmation. If accepted, a final insert/copy summary; if declined, `CANCELLED`. A partial failure exits nonzero and remains resumable.
- `npm run db:migrate:verify`: per-table `PASS`/`FAIL`, missing table/FK/failure totals, and a private JSON report. It makes no database changes.
