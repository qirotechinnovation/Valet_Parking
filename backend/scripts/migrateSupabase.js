"use strict";

const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline/promises");
const { stdin, stdout } = require("node:process");
const {
  PAGE_SIZE, makeClient, assertNoError, safeError, getInventory, tableMap,
  keyOf, signature, compareSchema, fetchAllIds, fetchCount, fetchRows,
  orderTables, listAuthUsers, listBuckets, listStorageFiles,
  checkForeignKeys, addForeignKeyReferenceSets, createReportBase, writeReport, printSummary,
} = require("./migrationCommon");

function parseMode() {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !["--dry-run", "--execute"].includes(args[0])) {
    throw new Error("Choose exactly one mode: --dry-run or --execute.");
  }
  return args[0] === "--execute" ? "execute" : "dry-run";
}

function idsForReport(idSet, columns) {
  return [...idSet].map((key) => JSON.parse(key)).map((values) =>
    columns.length === 1 ? values[0] : Object.fromEntries(columns.map((column, index) => [column, values[index]])));
}

function duplicateKeysForReport(duplicates, columns) {
  return duplicates.map((duplicate) => {
    if (duplicate.key === "[null primary key]") return duplicate.key;
    const values = JSON.parse(duplicate.key);
    return columns.length === 1 ? values[0] : Object.fromEntries(columns.map((column, index) => [column, values[index]]));
  });
}

function authIndex(users) {
  const byId = new Map();
  const byEmail = new Map();
  const byPhone = new Map();
  for (const user of users) {
    byId.set(user.id, user);
    if (user.email) byEmail.set(user.email.toLowerCase(), user);
    if (user.phone) byPhone.set(user.phone, user);
  }
  return { byId, byEmail, byPhone };
}

function matchAuthUser(user, destinationIndex) {
  const byId = destinationIndex.byId.get(user.id);
  if (byId) return byId;
  const emailUser = user.email ? destinationIndex.byEmail.get(user.email.toLowerCase()) : null;
  const phoneUser = user.phone ? destinationIndex.byPhone.get(user.phone) : null;
  if (emailUser && phoneUser && emailUser.id !== phoneUser.id) return { ambiguous: true };
  return emailUser || phoneUser || null;
}

function sourceAuthPayload(user) {
  const payload = {
    user_metadata: user.user_metadata || {},
    app_metadata: user.app_metadata || {},
    email_confirm: Boolean(user.email_confirmed_at),
    phone_confirm: Boolean(user.phone_confirmed_at),
  };
  if (user.email) payload.email = user.email;
  if (user.phone) payload.phone = user.phone;
  return payload;
}

async function inspectAuth(sourceClient, destinationClient, report) {
  const sourceUsers = await listAuthUsers(sourceClient);
  const destinationUsers = await listAuthUsers(destinationClient);
  const destinationIndex = authIndex(destinationUsers);
  const idMap = new Map();
  const missing = [];
  const ambiguous = [];
  for (const sourceUser of sourceUsers) {
    const match = matchAuthUser(sourceUser, destinationIndex);
    if (match?.ambiguous) {
      ambiguous.push(sourceUser.id);
      continue;
    }
    if (match) {
      idMap.set(sourceUser.id, match.id);
      continue;
    }
    missing.push(sourceUser);
  }
  report.auth = {
    sourceCount: sourceUsers.length,
    destinationCount: destinationUsers.length,
    missingCount: missing.length,
    missingIds: missing.map((user) => user.id),
    uncreatableIds: missing.filter((user) => !user.email && !user.phone).map((user) => user.id),
    ambiguousIds: ambiguous,
    mappedCount: idMap.size,
    status: ambiguous.length ? "AMBIGUOUS MATCHES" : missing.length ? "MISSING USERS" : "MATCHED",
    note: "Auth passwords, source Auth UUIDs, sessions and provider credentials cannot be copied with the supported Supabase Admin API; missing users are created without passwords, and public.users.auth_user_id is remapped.",
  };
  if (ambiguous.length) report.errors.push({ area: "auth", message: `${ambiguous.length} source Auth users match different destination users by email and phone.` });
  if (report.auth.uncreatableIds.length) report.errors.push({ area: "auth", message: `${report.auth.uncreatableIds.length} missing Auth users have neither email nor phone, so they cannot be created safely.`, ids: report.auth.uncreatableIds });
  return { sourceUsers, destinationUsers, idMap, missing };
}

async function createMissingAuthUsers(destinationClient, auth, report) {
  const destinationIndex = authIndex(auth.destinationUsers);
  for (const sourceUser of auth.missing) {
    if (!sourceUser.email && !sourceUser.phone) {
      report.errors.push({ area: "auth", id: sourceUser.id, message: "Cannot create a user without an email address or phone number." });
      report.execution.failed += 1;
      continue;
    }
    const result = await destinationClient.auth.admin.createUser(sourceAuthPayload(sourceUser));
    if (result.error || !result.data?.user) {
      report.errors.push({ area: "auth", id: sourceUser.id, ...safeError(result.error || new Error("Auth createUser returned no user.")) });
      report.execution.failed += 1;
      continue;
    }
    destinationIndex.byId.set(result.data.user.id, result.data.user);
    if (result.data.user.email) destinationIndex.byEmail.set(result.data.user.email.toLowerCase(), result.data.user);
    if (result.data.user.phone) destinationIndex.byPhone.set(result.data.user.phone, result.data.user);
    report.auth.createdCount = (report.auth.createdCount || 0) + 1;
  }
}

async function buildKeyInventories(sourceClient, destinationClient, sourceTables, destinationTables, report) {
  const sourceKeys = new Map();
  const destinationKeys = new Map();
  for (const table of sourceTables) {
    if (table.type !== "BASE TABLE") {
      report.tables.push({ table: `public.${table.name}`, type: table.type, status: "VIEW - INSPECTED, NOT MIGRATED" });
      continue;
    }
    const sourceInfo = await fetchAllIds(sourceClient, table);
    sourceKeys.set(table.name, sourceInfo.ids);
    const destinationTable = destinationTables.get(`public.${table.name}`);
    let destinationInfo = { ids: new Set(), duplicates: [], count: null, error: "Destination table is missing." };
    if (destinationTable?.type === "BASE TABLE") {
      try { destinationInfo = await fetchAllIds(destinationClient, destinationTable); }
      catch (error) { destinationInfo.error = error.message; }
    }
    destinationKeys.set(table.name, destinationInfo.ids);

    let sourceCount = sourceInfo.count;
    let destinationCount = destinationInfo.count;
    if (sourceCount === null) sourceCount = await fetchCount(sourceClient, table.name);
    if (destinationCount === null && destinationTable) {
      try { destinationCount = await fetchCount(destinationClient, table.name); } catch { destinationCount = null; }
    }
    const missing = new Set([...sourceInfo.ids].filter((key) => !destinationInfo.ids.has(key)));
    const alreadyPresent = new Set([...sourceInfo.ids].filter((key) => destinationInfo.ids.has(key)));
    const tableReport = {
      table: `public.${table.name}`,
      type: table.type,
      primaryKey: table.primary_key || [],
      sourceCount,
      destinationCount,
      missingCount: table.primary_key?.length ? missing.size : null,
      missingIds: table.primary_key?.length ? idsForReport(missing, table.primary_key) : [],
      alreadyPresentCount: alreadyPresent.size,
      alreadyPresentIds: table.primary_key?.length ? idsForReport(alreadyPresent, table.primary_key) : [],
      duplicateIdCollisions: alreadyPresent.size,
      duplicateIds: sourceInfo.duplicates.length + destinationInfo.duplicates.length,
      sourceDuplicateIds: duplicateKeysForReport(sourceInfo.duplicates, table.primary_key || []),
      destinationDuplicateIds: duplicateKeysForReport(destinationInfo.duplicates, table.primary_key || []),
      sourceKeyError: sourceInfo.error || null,
      destinationKeyError: destinationInfo.error || null,
      status: table.primary_key?.length ? (missing.size ? "WOULD INSERT" : "IN SYNC") : "NO PRIMARY KEY - CANNOT MIGRATE SAFELY",
      skippedExistingCount: table.primary_key?.length ? sourceInfo.ids.size - missing.size : null,
    };
    if (table.type !== "BASE TABLE") tableReport.status = "VIEW - NOT A DATA TABLE";
    report.tables.push(tableReport);
    if (!table.primary_key?.length) report.errors.push({ area: table.name, message: "Table has no primary key; duplicate-safe migration is impossible." });
    if (tableReport.duplicateIds) report.errors.push({ area: table.name, message: "Duplicate or null primary keys were detected." });
  }
  const sourceNames = new Set(sourceTables.map((table) => `${table.schema}.${table.name}`));
  for (const [tableKey, table] of destinationTables) {
    if (sourceNames.has(tableKey)) continue;
    if (table.type !== "BASE TABLE") {
      report.tables.push({ table: tableKey, type: table.type, status: "DESTINATION-ONLY VIEW/RELATION - PRESERVED" });
      continue;
    }
    const info = await fetchAllIds(destinationClient, table);
    destinationKeys.set(table.name, info.ids);
    const count = info.count ?? await fetchCount(destinationClient, table.name);
    report.tables.push({
      table: tableKey, type: table.type, primaryKey: table.primary_key || [],
      sourceCount: 0, destinationCount: count, missingCount: 0, missingIds: [],
      duplicateIds: info.duplicates.length,
      destinationDuplicateIds: duplicateKeysForReport(info.duplicates, table.primary_key || []),
      status: "DESTINATION-ONLY - PRESERVED",
    });
    if (info.duplicates.length) report.errors.push({ area: tableKey, message: "Duplicate or null destination primary keys were detected in a destination-only table." });
  }
  return { sourceKeys, destinationKeys };
}

async function inspectStorage(sourceClient, destinationClient, mode, report) {
  const sourceBuckets = await listBuckets(sourceClient);
  const destinationBuckets = await listBuckets(destinationClient);
  const destinationByName = new Map(destinationBuckets.map((bucket) => [bucket.name, bucket]));
  const storagePlan = [];
  for (const bucket of sourceBuckets) {
    const sourceFiles = await listStorageFiles(sourceClient, bucket.name);
    const destinationBucket = destinationByName.get(bucket.name);
    let destinationFiles = [];
    if (destinationBucket) destinationFiles = await listStorageFiles(destinationClient, bucket.name);
    const destinationPaths = new Set(destinationFiles.map((file) => file.path));
    const missingFiles = sourceFiles.filter((file) => !destinationPaths.has(file.path));
    const entry = {
      bucket: bucket.name,
      sourceCount: sourceFiles.length,
      destinationCount: destinationFiles.length,
      missingCount: missingFiles.length,
      missingPaths: missingFiles.map((file) => file.path),
      bucketMissing: !destinationBucket,
      settings: { public: bucket.public, file_size_limit: bucket.file_size_limit, allowed_mime_types: bucket.allowed_mime_types },
      status: !destinationBucket ? "BUCKET AND FILES MISSING" : missingFiles.length ? "FILES WOULD COPY" : "IN SYNC",
    };
    storagePlan.push({ bucket, sourceFiles, destinationBucket, destinationFiles, missingFiles });
    report.storage.push(entry);
    if (destinationBucket && (Boolean(destinationBucket.public) !== Boolean(bucket.public) ||
      destinationBucket.file_size_limit !== bucket.file_size_limit ||
      JSON.stringify(destinationBucket.allowed_mime_types || null) !== JSON.stringify(bucket.allowed_mime_types || null))) {
      report.warnings.push({ area: `storage:${bucket.name}`, message: "Destination bucket settings differ; existing bucket settings were preserved." });
    }
  }
  const extraBuckets = destinationBuckets.filter((bucket) => !sourceBuckets.some((source) => source.name === bucket.name)).map((bucket) => bucket.name);
  report.storageExtraDestinationBuckets = extraBuckets;
  if (extraBuckets.length) report.warnings.push({ area: "storage", message: "Destination-only buckets are preserved and will not be removed.", buckets: extraBuckets });
  return storagePlan;
}

function writeSchemaPlan(report) {
  const schema = report.schema;
  if (!schema || schema.ready) return null;
  const lines = [
    "# Supabase destination schema migration plan",
    "",
    `Generated: ${report.createdAt}`,
    "",
    "This is an inspection plan only. No DDL was executed and no table was created. Review the source project's checked-in schema and migrations, then apply the required reviewed SQL manually to the destination before rerunning the dry run.",
    "",
  ];
  for (const [label, key] of [
    ["Missing tables", "missingTables"], ["Missing columns", "missingColumns"],
    ["Column type mismatches", "columnMismatches"], ["Destination-only required columns", "requiredDestinationColumns"],
    ["Unsupported generated columns", "unsupportedGeneratedColumns"],
    ["Sequence synchronization", "sequenceSyncUnavailable"],
    ["Primary key differences", "missingPrimaryKeys"], ["Foreign key differences", "missingForeignKeys"],
    ["Unique constraint differences", "missingUniqueConstraints"], ["Index differences", "missingIndexes"],
    ["Object type mismatches", "objectTypeMismatches"],
  ]) {
    lines.push(`## ${label}`, "");
    const rawValues = schema.differences[key];
    const values = Array.isArray(rawValues) ? rawValues : rawValues ? [rawValues] : [];
    if (!values.length) lines.push("- None");
    else for (const item of values) lines.push(`- \`${typeof item === "string" ? item : JSON.stringify(item)}\``);
    lines.push("");
  }
  lines.push("## Required follow-up", "", "1. Compare `backend/supabase/schema.sql` and every applicable migration with the destination project.", "2. Apply reviewed schema changes to the destination using the Supabase SQL editor or migration workflow.", "3. Install `backend/supabase/migration_inventory.sql` in both projects if not already installed.", "4. Rerun `npm run db:migrate:dry` and resolve all remaining schema differences before execution.", "");
  const planPath = path.resolve(__dirname, "..", "migration-reports", "schema-migration-plan.md");
  fs.mkdirSync(path.dirname(planPath), { recursive: true });
  fs.writeFileSync(planPath, lines.join("\n"), { encoding: "utf8", mode: 0o600 });
  return planPath;
}

async function waitForConfirmation() {
  const rl = readline.createInterface({ input: stdin, output: stdout });
  try {
    const answer = await rl.question("This will insert missing records and files. Existing destination data will not be changed. Type MIGRATE to continue: ");
    return answer.trim() === "MIGRATE";
  } finally {
    rl.close();
  }
}

async function executeTableMigration(sourceClient, destinationClient, tables, sourceKeys, destinationKeys, authIdMap, report) {
  for (const table of tables) {
    const primaryKey = table.primary_key || [];
    const existingKeys = destinationKeys.get(table.name) || new Set();
    let insertedThisTable = 0;
    let failedThisTable = false;
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const rows = await fetchRows(sourceClient, table, offset);
      if (!rows.length) break;
      const toInsert = [];
      for (const originalRow of rows) {
        const rowKey = keyOf(originalRow, primaryKey);
        if (!rowKey || existingKeys.has(rowKey)) continue;
        const row = { ...originalRow };
        let authReferenceMissing = false;
        for (const fk of table.foreign_keys || []) {
          if (fk.referenced_schema !== "auth" || fk.referenced_table !== "users") continue;
          for (const column of fk.columns || []) {
            if (row[column] === null || row[column] === undefined) continue;
            const mappedId = authIdMap.get(row[column]);
            if (!mappedId) {
              report.errors.push({ area: table.name, id: row[primaryKey[0]] ?? null, message: `Auth user reference in ${column} has no destination mapping; row was not inserted.` });
              report.execution.failed += 1;
              failedThisTable = true;
              authReferenceMissing = true;
              break;
            }
            row[column] = mappedId;
          }
          if (authReferenceMissing) break;
        }
        if (authReferenceMissing) continue;
        toInsert.push({ row, rowKey });
      }
      for (let start = 0; start < toInsert.length; start += PAGE_SIZE) {
        const batch = toInsert.slice(start, start + PAGE_SIZE);
        const result = await destinationClient.from(table.name).insert(batch.map((item) => item.row));
        if (!result.error) {
          for (const item of batch) existingKeys.add(item.rowKey);
          insertedThisTable += batch.length;
          report.execution.inserted += batch.length;
          continue;
        }
        // Isolate row-level errors without ever using upsert/update semantics.
        for (const item of batch) {
          const single = await destinationClient.from(table.name).insert(item.row);
          if (single.error) {
            failedThisTable = true;
            report.execution.failed += 1;
            report.errors.push({ area: table.name, id: JSON.parse(item.rowKey), ...safeError(single.error) });
          } else {
            existingKeys.add(item.rowKey);
            insertedThisTable += 1;
            report.execution.inserted += 1;
          }
        }
      }
      if (rows.length < PAGE_SIZE) break;
    }
    const entry = report.tables.find((item) => item.table === `public.${table.name}`);
    if (entry) {
      entry.inserted = insertedThisTable;
      entry.status = failedThisTable ? "PARTIAL FAILURE" : insertedThisTable ? "INSERTED" : "IN SYNC";
    }
    if (failedThisTable) {
      report.warnings.push({ area: table.name, message: "Stopped after table insert failures; resume with a new dry run after correcting the cause." });
      break;
    }
  }
}

async function executeStorage(destinationClient, storagePlan, report) {
  for (const plan of storagePlan) {
    if (!plan.destinationBucket) {
      const { error } = await destinationClient.storage.createBucket(plan.bucket.name, {
        public: Boolean(plan.bucket.public),
        fileSizeLimit: plan.bucket.file_size_limit ?? undefined,
        allowedMimeTypes: plan.bucket.allowed_mime_types ?? undefined,
      });
      if (error) {
        report.errors.push({ area: `storage:${plan.bucket.name}`, ...safeError(error) });
        report.execution.failed += 1;
        continue;
      }
    }
    let copied = 0;
    for (const file of plan.missingFiles) {
      const downloaded = await (await plan.client || destinationClient).storage.from(plan.bucket.name).download(file.path);
      // The source client is attached by the caller; this guard provides a clear report if not.
      if (downloaded.error) {
        report.errors.push({ area: `storage:${plan.bucket.name}`, path: file.path, ...safeError(downloaded.error) });
        report.execution.failed += 1;
        continue;
      }
      const uploaded = await destinationClient.storage.from(plan.bucket.name).upload(file.path, downloaded.data, {
        contentType: file.metadata.mimetype || file.metadata.contentType || undefined,
        cacheControl: file.metadata.cacheControl || undefined,
        upsert: false,
      });
      if (uploaded.error) {
        report.errors.push({ area: `storage:${plan.bucket.name}`, path: file.path, ...safeError(uploaded.error) });
        report.execution.failed += 1;
        continue;
      }
      copied += 1;
      report.execution.inserted += 1;
    }
    const entry = report.storage.find((item) => item.bucket === plan.bucket.name);
    if (entry) {
      entry.copied = copied;
      entry.status = report.errors.some((error) => error.area === `storage:${plan.bucket.name}`) ? "PARTIAL FAILURE" : copied ? "COPIED" : "IN SYNC";
      const destinationFiles = await listStorageFiles(destinationClient, plan.bucket.name);
      const destinationPaths = new Set(destinationFiles.map((item) => item.path));
      entry.missingPathsAfter = plan.sourceFiles.map((item) => item.path).filter((filePath) => !destinationPaths.has(filePath));
      entry.verified = entry.missingPathsAfter.length === 0;
      if (!entry.verified) {
        report.errors.push({ area: `storage:${plan.bucket.name}`, message: "Some source object paths are still absent after copy.", missingPaths: entry.missingPathsAfter });
      }
    }
  }
}

async function run(operation = "migration") {
  const mode = parseMode();
  const report = createReportBase(mode, operation);
  const sourceClient = makeClient("OLD");
  const destinationClient = makeClient("NEW");
  const [sourceInventory, destinationInventory] = await Promise.all([
    getInventory(sourceClient, "OLD"), getInventory(destinationClient, "NEW"),
  ]);
  const destinationTableMap = tableMap(destinationInventory);
  const schemaDifferences = compareSchema(sourceInventory, destinationInventory);
  report.schema = {
    ready: !schemaDifferences.critical,
    sourceObjects: sourceInventory.length,
    destinationObjects: destinationInventory.length,
    sourceInventory,
    destinationInventory,
    differences: schemaDifferences,
  };
  const sequenceTables = sourceInventory.filter((table) => table.schema === "public" && table.type === "BASE TABLE" &&
    (table.columns || []).some((column) => column.sequence_name));
  const destinationSequenceSyncAvailable = destinationInventory.some((table) => table.sequence_sync_available === true);
  report.sequenceSync = {
    required: sequenceTables.length > 0,
    tables: sequenceTables.map((table) => table.name),
    destinationRpcAvailable: destinationSequenceSyncAvailable,
    status: sequenceTables.length ? (destinationSequenceSyncAvailable ? "READY" : "MISSING RPC") : "NOT REQUIRED",
  };
  if (sequenceTables.length && !destinationSequenceSyncAvailable) {
    schemaDifferences.sequenceSyncUnavailable = true;
    schemaDifferences.critical = true;
    report.errors.push({ area: "sequences", message: "Destination sequence synchronization RPC is missing; install the complete migration_inventory.sql before execution." });
    report.schema.ready = false;
  }
  if (schemaDifferences.missingIndexes.length) {
    report.warnings.push({ area: "schema", message: "Source indexes are missing in the destination; review the generated schema plan." });
  }
  const schemaPlanPath = writeSchemaPlan(report);
  if (schemaPlanPath) report.schema.planPath = schemaPlanPath;

  const sourceTables = sourceInventory.filter((table) => table.schema === "public");
  const { ordered, cycleTables } = orderTables(sourceInventory);
  if (cycleTables.length) report.errors.push({ area: "schema", message: "Foreign-key dependency cycle prevents safe ordered inserts.", tables: cycleTables });

  const [keys, auth] = await Promise.all([
    buildKeyInventories(sourceClient, destinationClient, sourceTables, destinationTableMap, report),
    inspectAuth(sourceClient, destinationClient, report),
  ]);
  for (const table of destinationInventory.filter((item) => item.schema === "public" && item.type === "BASE TABLE")) {
    if (!keys.destinationKeys.has(table.name) && table.primary_key?.length) {
      keys.destinationKeys.set(table.name, (await fetchAllIds(destinationClient, table)).ids);
    }
  }
  await Promise.all([
    addForeignKeyReferenceSets(sourceClient, sourceInventory, keys.sourceKeys),
    addForeignKeyReferenceSets(destinationClient, destinationInventory, keys.destinationKeys),
  ]);
  await checkForeignKeys(sourceClient, sourceInventory, keys.sourceKeys, auth.sourceUsers, "source", report);
  await checkForeignKeys(destinationClient, destinationInventory, keys.destinationKeys, auth.destinationUsers, "destination", report);
  if (report.foreignKeys.length) report.errors.push({ area: "foreign-keys", message: "Foreign-key references are missing on source or destination." });

  const storagePlan = await inspectStorage(sourceClient, destinationClient, mode, report);
  for (const plan of storagePlan) plan.client = sourceClient;

  const noPrimaryKeys = report.tables.some((table) => table.status === "NO PRIMARY KEY - CANNOT MIGRATE SAFELY");
  const duplicateIds = report.tables.some((table) => table.duplicateIds > 0);
  const blocked = !report.schema.ready || cycleTables.length > 0 || noPrimaryKeys || duplicateIds || report.foreignKeys.length > 0 || report.auth.ambiguousIds.length > 0;
  const executionBlocked = blocked || report.errors.some((error) => error.area === "auth");
  if (mode === "execute" && executionBlocked) {
    report.errors.push({ area: "execution", message: "Execution refused because preflight found a schema, key, dependency, foreign-key, or Auth identity problem." });
    const reportPath = writeReport(report, operation === "seed" ? "latest-seed.json" : "latest-migration.json");
    printSummary(report, reportPath);
    process.exitCode = 1;
    return;
  }

  if (mode === "dry-run") {
    report.execution.wouldInsert = report.tables.reduce((total, table) => total + (table.missingCount || 0), 0);
    report.execution.wouldSkipExisting = report.tables.reduce((total, table) => total + (table.skippedExistingCount || 0), 0);
    report.execution.wouldCreateAuthUsers = report.auth.missingCount;
    report.execution.wouldCopyStorageFiles = report.storage.reduce((total, bucket) => total + bucket.missingCount, 0);
  } else {
    report.execution.skipped = report.tables.reduce((total, table) => total + (table.skippedExistingCount || 0), 0) +
      (report.auth.sourceCount - report.auth.missingCount) + report.storage.reduce((total, bucket) => total + (bucket.sourceCount - bucket.missingCount), 0);
    const confirmed = await waitForConfirmation();
    if (!confirmed) {
      report.execution.status = "CANCELLED";
      report.warnings.push({ area: "execution", message: "Confirmation was not exactly MIGRATE; no rows or files were written." });
      const reportPath = writeReport(report, operation === "seed" ? "latest-seed.json" : "latest-migration.json");
      printSummary(report, reportPath);
      return;
    }
    report.execution.status = "STARTED";
    try {
    await createMissingAuthUsers(destinationClient, auth, report);
    const authAfterCreate = await inspectAuthAfterCreate(sourceClient, destinationClient, auth, report);
    if (report.errors.some((error) => error.area === "auth")) {
      report.execution.status = "STOPPED AFTER AUTH PREFLIGHT FAILURE";
      const reportPath = writeReport(report, operation === "seed" ? "latest-seed.json" : "latest-migration.json");
      writeReport(report, operation === "seed" ? "latest-seed-execution.json" : "latest-execution.json");
      printSummary(report, reportPath);
      process.exitCode = 1;
      return;
    }
    await executeTableMigration(sourceClient, destinationClient, ordered, keys.sourceKeys, keys.destinationKeys, authAfterCreate.idMap, report);
    if (!report.errors.length && sequenceTables.length) {
      const sequenceResult = await destinationClient.rpc("migration_sync_sequences", { table_names: sequenceTables.map((table) => table.name) });
      if (sequenceResult.error) throw new Error(`Synchronize destination sequences: ${sequenceResult.error.message}`);
      report.sequenceSync.result = sequenceResult.data;
    }
    if (!report.errors.length) await executeStorage(destinationClient, storagePlan, report);

    // Refresh destination key sets so post-migration FK checks include newly inserted parents.
    for (const table of destinationInventory.filter((item) => item.schema === "public" && item.type === "BASE TABLE")) {
      if (table.primary_key?.length) keys.destinationKeys.set(table.name, (await fetchAllIds(destinationClient, table)).ids);
    }
    await addForeignKeyReferenceSets(destinationClient, destinationInventory, keys.destinationKeys);

    // Recount and compare the destination after inserts. Verification remains separately available.
    for (const tableReport of report.tables.filter((table) => table.type === "BASE TABLE")) {
      try {
        const name = tableReport.table.replace("public.", "");
        tableReport.destinationCountAfter = await fetchCount(destinationClient, name);
        const destinationIds = await fetchAllIds(destinationClient, destinationTableMap.get(tableReport.table));
        const sourceIdSet = keys.sourceKeys.get(name) || new Set();
        tableReport.missingIdsAfter = idsForReport(new Set([...sourceIdSet].filter((key) => !destinationIds.ids.has(key))), tableReport.primaryKey);
        tableReport.verified = tableReport.missingIdsAfter.length === 0;
        if (!tableReport.verified) report.errors.push({ area: tableReport.table, message: "Source primary-key IDs are still missing after migration.", missingIds: tableReport.missingIdsAfter });
      } catch (error) {
        tableReport.verified = false;
        report.errors.push({ area: tableReport.table, ...safeError(error) });
      }
    }
    const postMigrationForeignKeys = [];
    await checkForeignKeys(destinationClient, destinationInventory, keys.destinationKeys, await listAuthUsers(destinationClient), "post-migration destination", { foreignKeys: postMigrationForeignKeys });
    report.postMigrationForeignKeys = postMigrationForeignKeys;
    if (postMigrationForeignKeys.length) report.errors.push({ area: "foreign-keys", message: "Post-migration destination foreign-key validation failed.", count: postMigrationForeignKeys.length });
    report.execution.status = report.errors.length ? "COMPLETED WITH ERRORS" : "COMPLETE";
    } catch (error) {
      report.errors.push({ area: "execution", ...safeError(error) });
      report.execution.failed += 1;
      report.execution.status = "STOPPED AFTER PARTIAL EXECUTION";
    }
  }

  const reportPath = writeReport(report, operation === "seed" ? "latest-seed.json" : "latest-migration.json");
  if (mode === "execute" && report.execution.status !== "CANCELLED") {
    writeReport(report, operation === "seed" ? "latest-seed-execution.json" : "latest-execution.json");
  }
  printSummary(report, reportPath);
  if (report.errors.length || !report.schema.ready) process.exitCode = 1;
}

async function inspectAuthAfterCreate(sourceClient, destinationClient, auth, report) {
  const sourceUsers = auth.sourceUsers;
  const destinationUsers = await listAuthUsers(destinationClient);
  const destinationIndex = authIndex(destinationUsers);
  const idMap = new Map();
  const unresolved = [];
  for (const sourceUser of sourceUsers) {
    const match = matchAuthUser(sourceUser, destinationIndex);
    if (match && !match.ambiguous) idMap.set(sourceUser.id, match.id);
    else unresolved.push(sourceUser.id);
  }
  if (unresolved.length) report.errors.push({ area: "auth", message: `${unresolved.length} Auth identity mappings remain unresolved.`, ids: unresolved });
  return { idMap };
}

if (require.main === module) {
  run("migration").catch((error) => {
    console.error(`Migration stopped safely: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { run };
