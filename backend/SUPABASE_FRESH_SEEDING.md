# Prepare a fresh Supabase database with generated demo data

`scripts/seedNewDatabase.js` creates a small synthetic dataset for exercising the application's existing public schema. It connects only to the project configured by `NEW_SUPABASE_URL` and `NEW_SUPABASE_SERVICE_ROLE_KEY`. It does not query an OLD database, copy production data, create Auth accounts, create tables, or delete, update, truncate, or upsert existing rows.

The checked-in schema currently models branch/location data as `parking_buildings` (not separate `hotels` or `branches` tables). Retrieval requests are represented by `parking_sessions.status` (for example `retrieval_requested`), and reports are calculated from application data rather than stored in a reports table. The `vehicle_inspection_photos` table is inspected but intentionally receives no row because this seed does not upload a real Storage object; inserting a fake path would create a broken image reference.

## 1. Configure the destination

Put the destination service role credentials in `backend/.env` only:

```env
NEW_SUPABASE_URL=https://YOUR-NEW-PROJECT.supabase.co
NEW_SUPABASE_SERVICE_ROLE_KEY=YOUR_NEW_PROJECT_SERVICE_ROLE_KEY
```

Do not add these values to frontend configuration or commit `.env`. The script will never print credential values. It does not require OLD database credentials.

Apply the application's SQL files to the destination in order, reviewing each file before applying:

1. `supabase/schema.sql`
2. `supabase/migrate_area_management.sql`
3. `supabase/migrate_building_image.sql`
4. `supabase/migrate_parking_areas.sql`
5. `supabase/migrate_roles.sql` (only if needed for an older existing schema)
6. `supabase/migration_inventory.sql`

These SQL files create/alter schema objects; the seed script itself never does. The inventory function is read-only and exposes public table, column, key, constraint, index, and dependency metadata to the service-role client. Apply it only to the intended NEW Supabase project.

## 2. Inspect the destination and preview generated rows

Run from `backend/`:

```powershell
npm run db:seed:new:dry
```

The command counts every profiled destination table, identifies which application tables are present or missing, validates generated fields against actual live columns, checks primary/unique-key collisions, and reports tables found in the database that have no explicit seed profile. It does not write to Supabase. The private JSON report is written to `backend/seed-reports/latest-new-database-seed.json` and is gitignored.

To make another deterministic synthetic dataset, pass a seed ID directly:

```powershell
node scripts/seedNewDatabase.js --dry-run --seed-id qa-2026
```

The default seed ID is `demo-v1`. Reusing a seed ID produces the same primary keys and tagged unique values, making reruns safe to inspect and duplicate-aware. Choose a new ID only when a separate test dataset is wanted.

If tables are missing, unknown required columns are unprofiled, or preflight issues appear, do not execute. Review the report and reconcile the destination schema or seed profile first. No schema is generated automatically.

## 3. Verify an already seeded dataset

```powershell
npm run db:seed:new:verify
```

Verification is read-only. It reports PASS only when all generated rows for the selected seed ID are present, there are no unprofiled live tables or required-column issues, and the preflight is clean. The verifier uses the same default seed ID (`demo-v1`); use `node scripts/seedNewDatabase.js --verify --seed-id qa-2026` for another ID.

## 4. Execute only after reviewing the dry-run

```powershell
npm run db:seed:new
```

The script repeats its preflight and refuses to write if any issue exists. It then requires the exact confirmation `SEED-NEW-DATABASE`. It inserts rows in live foreign-key dependency order, one row at a time. A failure stops the run and writes a detailed report; already inserted rows are preserved. Rerun with the same seed ID after correcting the issue. Existing primary keys are skipped; unique-value collisions are reported rather than overwritten.

## Generated test-data boundaries

Rows use fixed synthetic labels, `example.test` email addresses, fabricated phone numbers, and `DEMO-` vehicle/ticket/invoice/key identifiers. They are not records from the unavailable OLD database and should not be treated as production/customer data. The script creates no Supabase Auth identities, so generated `users` rows are not login accounts. Report summaries are derived by the application from the seeded rows; no reports table is invented. The generated active parking sessions, slots, positions, payments, assignments, incidents, inspections, feedback, bookings, keys, and notifications are related by IDs drawn from the application's schema.

Because the service-role key bypasses Row Level Security, use a disposable/test destination. Keep `seed-reports/` private; it contains generated and existing database identifiers used for duplicate detection.
