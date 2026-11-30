"use strict";

const fs = require("node:fs");
const path = require("node:path");
const {
  makeClient, getInventory, tableMap, compareSchema, fetchAllIds, fetchCount,
  checkForeignKeys, addForeignKeyReferenceSets, listBuckets, listStorageFiles,
} = require("./migrationCommon");

function displayId(key, columns) {
  const values = JSON.parse(key);
  return columns.length === 1 ? values[0] : Object.fromEntries(columns.map((column, index) => [column, values[index]]));
}

async function inspectTables(sourceClient, destinationClient, sourceInventory, destinationInventory) {
  const destinationMap = tableMap(destinationInventory);
  const schemaDifferences = compareSchema(sourceInventory, destinationInventory);
  const sourceKeys = new Map();
  const destinationKeys = new Map();
  const tables = [];
  let failed = false;
  for (const sourceTable of sourceInventory.filter((table) => table.schema === "public" && table.type === "BASE TABLE")) {
    const key = `public.${sourceTable.name}`;
    const destinationTable = destinationMap.get(key);
    const sourceCount = await fetchCount(sourceClient, sourceTable.name);
    let destinationCount = null;
    let sourceInfo = { ids: new Set(), duplicates: [], count: null };
    let destinationInfo = { ids: new Set(), duplicates: [], count: null };
    if (sourceTable.primary_key?.length) {
      sourceInfo = await fetchAllIds(sourceClient, sourceTable);
      sourceKeys.set(sourceTable.name, sourceInfo.ids);
    }
    if (destinationTable?.type === "BASE TABLE") {
      destinationCount = await fetchCount(destinationClient, sourceTable.name);
      if (destinationTable.primary_key?.length) {
        destinationInfo = await fetchAllIds(destinationClient, destinationTable);
        destinationKeys.set(sourceTable.name, destinationInfo.ids);
      }
    }
    const missingIds = sourceTable.primary_key?.length && destinationTable?.primary_key?.length
      ? [...sourceInfo.ids].filter((id) => !destinationInfo.ids.has(id)).map((id) => displayId(id, sourceTable.primary_key))
      : [];
    const alreadyPresentIds = sourceTable.primary_key?.length && destinationTable?.primary_key?.length
      ? [...sourceInfo.ids].filter((id) => destinationInfo.ids.has(id)).map((id) => displayId(id, sourceTable.primary_key))
      : [];
    const duplicateIds = sourceInfo.duplicates.length + destinationInfo.duplicates.length;
    const status = !destinationTable ? "FAIL: destination table missing"
      : !sourceTable.primary_key?.length ? "FAIL: source table has no primary key"
        : duplicateIds ? "FAIL: duplicate/null primary key"
          : missingIds.length ? "FAIL: source IDs missing at destination" : "PASS";
    if (status !== "PASS") failed = true;
    tables.push({
      table: key, sourceCount, destinationCount,
      missingCount: missingIds.length, missingIds,
      alreadyPresentCount: alreadyPresentIds.length, alreadyPresentIds,
      duplicateIdCollisions: alreadyPresentIds.length,
      sourceDuplicateIds: sourceInfo.duplicates.map((item) => item.key),
      destinationDuplicateIds: destinationInfo.duplicates.map((item) => item.key),
      status,
    });
  }
  for (const destinationTable of destinationInventory.filter((table) => table.schema === "public" && table.type === "BASE TABLE")) {
    if (!destinationKeys.has(destinationTable.name) && destinationTable.primary_key?.length) {
      const info = await fetchAllIds(destinationClient, destinationTable);
      destinationKeys.set(destinationTable.name, info.ids);
    }
  }
  for (const destinationTable of destinationInventory.filter((table) => table.schema === "public" && table.type === "BASE TABLE")) {
    if (sourceInventory.some((table) => table.schema === "public" && table.name === destinationTable.name)) continue;
    const count = await fetchCount(destinationClient, destinationTable.name);
    const ids = destinationTable.primary_key?.length ? await fetchAllIds(destinationClient, destinationTable) : { duplicates: [] };
    const duplicateIds = ids.duplicates.map((item) => item.key);
    tables.push({ table: `public.${destinationTable.name}`, sourceCount: 0, destinationCount: count, missingCount: 0, duplicateIds, status: duplicateIds.length ? "FAIL: duplicate destination IDs" : "INFO: destination-only data preserved" });
    if (duplicateIds.length) failed = true;
  }
  await Promise.all([
    addForeignKeyReferenceSets(sourceClient, sourceInventory, sourceKeys),
    addForeignKeyReferenceSets(destinationClient, destinationInventory, destinationKeys),
  ]);
  return { tables, sourceKeys, destinationKeys, failed, schemaDifferences };
}

async function run() {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== "--seed")) throw new Error("Only the optional --seed flag is supported.");
  const operation = args.includes("--seed") ? "seed" : "migration";
  const sourceClient = makeClient("OLD");
  const destinationClient = makeClient("NEW");
  const [sourceInventory, destinationInventory] = await Promise.all([
    getInventory(sourceClient, "OLD"), getInventory(destinationClient, "NEW"),
  ]);
  const sourceMap = tableMap(sourceInventory);
  const destinationMap = tableMap(destinationInventory);
  const missingTables = [...sourceMap.keys()].filter((key) => !destinationMap.has(key));
  const { tables, sourceKeys, destinationKeys, failed: tableFailed, schemaDifferences } = await inspectTables(
    sourceClient, destinationClient, sourceInventory, destinationInventory,
  );
  const sourceAuthUsers = await fetchAuthUsers(sourceClient);
  const destinationAuthUsers = await fetchAuthUsers(destinationClient);
  const destinationAuthIds = new Set(destinationAuthUsers.map((user) => user.id));
  const destinationAuthIndexByEmail = new Map(destinationAuthUsers.filter((user) => user.email).map((user) => [user.email.toLowerCase(), user]));
  const destinationAuthIndexByPhone = new Map(destinationAuthUsers.filter((user) => user.phone).map((user) => [user.phone, user]));
  const missingAuthUsers = [];
  const ambiguousAuthUsers = [];
  for (const user of sourceAuthUsers) {
    if (destinationAuthIds.has(user.id)) continue;
    const emailUser = user.email ? destinationAuthIndexByEmail.get(user.email.toLowerCase()) : null;
    const phoneUser = user.phone ? destinationAuthIndexByPhone.get(user.phone) : null;
    if (emailUser && phoneUser && emailUser.id !== phoneUser.id) ambiguousAuthUsers.push(user.id);
    else if (!emailUser && !phoneUser) missingAuthUsers.push(user.id);
  }
  const foreignKeys = [];
  await checkForeignKeys(sourceClient, sourceInventory, sourceKeys, sourceAuthUsers, "source", { foreignKeys });
  await checkForeignKeys(destinationClient, destinationInventory, destinationKeys, destinationAuthUsers, "destination", { foreignKeys });

  const sourceBuckets = await listBuckets(sourceClient);
  const destinationBuckets = await listBuckets(destinationClient);
  const storage = [];
  for (const sourceBucket of sourceBuckets) {
    const destinationBucket = destinationBuckets.find((bucket) => bucket.name === sourceBucket.name);
    const sourceFiles = await listStorageFiles(sourceClient, sourceBucket.name);
    const destinationFiles = destinationBucket ? await listStorageFiles(destinationClient, sourceBucket.name) : [];
    const destinationPaths = new Set(destinationFiles.map((file) => file.path));
    const missingPaths = sourceFiles.map((file) => file.path).filter((filePath) => !destinationPaths.has(filePath));
    storage.push({
      bucket: sourceBucket.name,
      sourceCount: sourceFiles.length,
      destinationCount: destinationFiles.length,
      bucketMissing: !destinationBucket,
      missingCount: missingPaths.length,
      missingPaths,
      status: !destinationBucket || missingPaths.length ? "FAIL" : "PASS",
    });
  }

  const priorReportPath = path.resolve(__dirname, "..", "migration-reports", operation === "seed" ? "latest-seed-execution.json" : "latest-execution.json");
  let priorExecution = null;
  if (fs.existsSync(priorReportPath)) {
    try {
      const previous = JSON.parse(fs.readFileSync(priorReportPath, "utf8"));
      priorExecution = {
        mode: previous.mode,
        status: previous.execution?.status || null,
        inserted: previous.execution?.inserted ?? null,
        failed: previous.execution?.failed ?? 0,
        failures: previous.mode === "execute" ? (previous.errors || []) : [],
        skippedExisting: previous.execution?.skipped ?? previous.execution?.wouldSkipExisting ?? 0,
        skipped: (previous.tables || []).filter((table) => table.status?.includes("NO PRIMARY KEY") || table.status?.includes("VIEW")).map((table) => table.table),
      };
    } catch (error) {
      priorExecution = { error: error.message };
    }
  }
  const pass = !missingTables.length && !schemaDifferences.critical && !tableFailed && !foreignKeys.length &&
    !storage.some((bucket) => bucket.bucketMissing || bucket.missingCount) && !missingAuthUsers.length && !ambiguousAuthUsers.length &&
    !priorExecution?.failed && !priorExecution?.failures?.length;
  const report = {
    createdAt: new Date().toISOString(),
    operation,
    status: pass ? "PASS" : "FAIL",
    source: "old Supabase project", destination: "new Supabase project",
    tables, missingTables, schemaDifferences, foreignKeys, storage,
    auth: { sourceCount: sourceAuthUsers.length, destinationCount: destinationAuthUsers.length, missingCount: missingAuthUsers.length, missingIds: missingAuthUsers, ambiguousIds: ambiguousAuthUsers },
    priorExecution,
  };
  const reportDir = path.resolve(__dirname, "..", "migration-reports");
  fs.mkdirSync(reportDir, { recursive: true });
  const reportPath = path.join(reportDir, operation === "seed" ? "latest-seed-verification.json" : "latest-verification.json");
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  console.log(`${operation === "seed" ? "Seeding" : "Migration"} verification: ${report.status}`);
  for (const table of tables) console.log(`- ${table.table}: ${table.status} (source ${table.sourceCount}, destination ${table.destinationCount}, missing ${table.missingCount}, shared IDs ${table.duplicateIdCollisions ?? 0})`);
  console.log(`Missing destination tables: ${missingTables.length}`);
  console.log(`Critical schema differences: ${schemaDifferences.critical ? "YES" : "none"}`);
  console.log(`Foreign-key integrity issues: ${foreignKeys.length}`);
  console.log(`Auth users missing/ambiguous by ID/email/phone: ${missingAuthUsers.length}/${ambiguousAuthUsers.length}`);
  console.log(`Storage buckets missing or with missing paths: ${storage.filter((bucket) => bucket.bucketMissing || bucket.missingCount).length}`);
  console.log(`Prior migration failures: ${Math.max(priorExecution?.failed || 0, priorExecution?.failures?.length || 0)}`);
  console.log(`Prior existing records skipped: ${priorExecution?.skippedExisting || 0}; non-migrated relations: ${priorExecution?.skipped?.length || 0}`);
  console.log(`Private verification report saved to: ${reportPath}`);
  if (!pass) process.exitCode = 1;
}

async function fetchAuthUsers(client) {
  const users = [];
  for (let page = 1; ; page += 1) {
    const result = await client.auth.admin.listUsers({ page, perPage: 500 });
    if (result.error) throw new Error(`List Auth users: ${result.error.message}`);
    const pageUsers = result.data?.users || [];
    users.push(...pageUsers);
    if (pageUsers.length < 500) return users;
  }
}

run().catch((error) => {
  console.error(`Verification stopped: ${error.message}`);
  process.exitCode = 1;
});
