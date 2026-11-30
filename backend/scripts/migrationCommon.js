"use strict";

const fs = require("node:fs");
const path = require("node:path");
const dotenv = require("dotenv");
const { createClient } = require("@supabase/supabase-js");

const backendEnvPath = path.resolve(__dirname, "..", ".env");
let migrationEnv = {};
try {
  migrationEnv = dotenv.parse(fs.readFileSync(backendEnvPath));
} catch {
  // The later validation reports the missing values without revealing credentials.
}

const PAGE_SIZE = 500;
const REPORT_DIR = path.resolve(__dirname, "..", "migration-reports");

function makeClient(prefix, fallbackPrefix = null) {
  const envKey = (name, suffix) => name ? `${name}_SUPABASE_${suffix}` : `SUPABASE_${suffix}`;
  const url = migrationEnv[envKey(prefix, "URL")] ||
    (fallbackPrefix !== null ? migrationEnv[envKey(fallbackPrefix, "URL")] : null);
  const key = migrationEnv[envKey(prefix, "SERVICE_ROLE_KEY")] ||
    (fallbackPrefix !== null ? migrationEnv[envKey(fallbackPrefix, "SERVICE_ROLE_KEY")] : null);
  if (!url || !key) {
    const primaryNames = prefix ? `${prefix}_SUPABASE_*` : "SUPABASE_*";
    const fallbackNames = fallbackPrefix !== null ? ` or ${fallbackPrefix ? `${fallbackPrefix}_SUPABASE_*` : "SUPABASE_*"}` : "";
    const prefixNames = `${primaryNames}${fallbackNames}`;
    throw new Error(`Missing ${prefixNames} values in backend/.env.`);
  }
  let baseUrl = url;
  try {
    const parsed = new URL(url);
    // Supabase JS expects the project URL, not the REST endpoint path. Accept
    // the common copied `/rest/v1` variant and normalize it to the project root.
    if (/^\/rest\/v1\/?$/.test(parsed.pathname)) {
      parsed.pathname = "/";
      parsed.search = "";
      parsed.hash = "";
      baseUrl = parsed.toString();
    }
  } catch {
    throw new Error(`${prefix}_SUPABASE_URL in backend/.env is not a valid URL.`);
  }
  return createClient(baseUrl, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
}

function assertNoError(result, context) {
  if (result.error) {
    const error = new Error(`${context}: ${result.error.message || "Supabase request failed"}`);
    error.code = result.error.code || "SUPABASE_ERROR";
    throw error;
  }
  return result.data;
}

function safeError(error) {
  return {
    code: String(error?.code || "ERROR").slice(0, 80),
    message: String(error?.message || "Unexpected error").replace(/https?:\/\/\S+/g, "[url]").slice(0, 300),
  };
}

async function getInventory(client, label) {
  const result = await client.rpc("migration_inventory");
  if (result.error) {
    throw new Error(
      `${label} schema inventory is unavailable. Run backend/supabase/migration_inventory.sql in the ${label.toLowerCase()} Supabase SQL editor first. Details: ${result.error.message}`,
    );
  }
  if (!Array.isArray(result.data)) {
    throw new Error(`${label} migration_inventory() returned an unexpected result; expected an array.`);
  }
  return result.data;
}

function tableMap(inventory) {
  return new Map(inventory.map((table) => [`${table.schema}.${table.name}`, table]));
}

function keyOf(row, columns) {
  if (!columns?.length || columns.some((column) => row[column] === undefined || row[column] === null)) return null;
  return JSON.stringify(columns.map((column) => row[column]));
}

function comparableColumn(column) {
  return `${column.name}|${column.data_type}|${column.udt_name}|${column.nullable ? "nullable" : "required"}`;
}

function normalizeJson(value) {
  if (Array.isArray(value)) return value.map(normalizeJson);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, normalizeJson(value[key])]));
  }
  return value;
}

function signature(value) {
  return JSON.stringify(normalizeJson(value));
}

function compareSchema(sourceInventory, destinationInventory) {
  const source = tableMap(sourceInventory);
  const destination = tableMap(destinationInventory);
  const missingTables = [];
  const missingColumns = [];
  const columnMismatches = [];
  const requiredDestinationColumns = [];
  const missingPrimaryKeys = [];
  const missingForeignKeys = [];
  const missingUniqueConstraints = [];
  const missingIndexes = [];
  const unsupportedGeneratedColumns = [];
  const objectTypeMismatches = [];

  for (const [tableKey, src] of source) {
    const dst = destination.get(tableKey);
    if (!dst) {
      missingTables.push(tableKey);
      continue;
    }
    if (src.type !== dst.type) objectTypeMismatches.push({ table: tableKey, source: src.type, destination: dst.type });
    const dstColumns = new Set((dst.columns || []).map((column) => column.name));
    const srcColumns = new Map((src.columns || []).map((column) => [column.name, column]));
    for (const column of src.columns || []) {
      if (!dstColumns.has(column.name)) missingColumns.push({ table: tableKey, column: column.name });
      else {
        const destinationColumn = (dst.columns || []).find((candidate) => candidate.name === column.name);
        if (column.data_type !== destinationColumn.data_type || column.udt_name !== destinationColumn.udt_name ||
          column.nullable !== destinationColumn.nullable || column.default !== destinationColumn.default ||
          column.identity !== destinationColumn.identity || column.identity_generation !== destinationColumn.identity_generation ||
          column.generated !== destinationColumn.generated) {
          columnMismatches.push({
            table: tableKey, column: column.name,
            source: { data_type: column.data_type, udt_name: column.udt_name, nullable: column.nullable, default: column.default },
            destination: { data_type: destinationColumn.data_type, udt_name: destinationColumn.udt_name, nullable: destinationColumn.nullable, default: destinationColumn.default, identity: destinationColumn.identity, identity_generation: destinationColumn.identity_generation, generated: destinationColumn.generated },
          });
        }
      }
      if (column.generated && column.generated !== "NEVER") unsupportedGeneratedColumns.push({ table: tableKey, column: column.name, generated: column.generated });
      if (column.identity && column.identity_generation === "ALWAYS") unsupportedGeneratedColumns.push({ table: tableKey, column: column.name, generated: "IDENTITY ALWAYS" });
    }
    for (const column of dst.columns || []) {
      if (!srcColumns.has(column.name) && !column.nullable && !column.default && !(column.generated && column.generated !== "NEVER") && !column.identity) {
        requiredDestinationColumns.push({ table: tableKey, column: column.name });
      }
    }
    if (signature(src.primary_key || []) !== signature(dst.primary_key || []) || src.primary_key_definition !== dst.primary_key_definition) {
      missingPrimaryKeys.push({ table: tableKey, source: { columns: src.primary_key || [], definition: src.primary_key_definition }, destination: { columns: dst.primary_key || [], definition: dst.primary_key_definition } });
    }
    const dstForeignKeys = new Set((dst.foreign_keys || []).map((fk) => signature({
      columns: fk.columns, referenced_schema: fk.referenced_schema,
      referenced_table: fk.referenced_table, referenced_columns: fk.referenced_columns, definition: fk.definition,
    })));
    for (const fk of src.foreign_keys || []) {
      const fkSignature = signature({
        columns: fk.columns, referenced_schema: fk.referenced_schema,
        referenced_table: fk.referenced_table, referenced_columns: fk.referenced_columns, definition: fk.definition,
      });
      if (!dstForeignKeys.has(fkSignature)) missingForeignKeys.push({ table: tableKey, name: fk.name, definition: fk.definition });
    }
    const dstUnique = new Set((dst.unique_constraints || []).map((item) => signature({ columns: item.columns || [], definition: item.definition })));
    for (const item of src.unique_constraints || []) {
      if (!dstUnique.has(signature({ columns: item.columns || [], definition: item.definition }))) missingUniqueConstraints.push({ table: tableKey, name: item.name, columns: item.columns, definition: item.definition });
    }
    const dstIndexes = new Map((dst.indexes || []).map((item) => [item.name, item.definition]));
    for (const item of src.indexes || []) {
      if (!dstIndexes.has(item.name)) missingIndexes.push({ table: tableKey, name: item.name, definition: item.definition });
      else if (dstIndexes.get(item.name) !== item.definition) missingIndexes.push({ table: tableKey, name: item.name, definition: item.definition, destinationDefinition: dstIndexes.get(item.name) });
    }
  }

  const sourceTables = new Set(source.keys());
  const extraDestinationTables = [...destination.keys()].filter((table) => !sourceTables.has(table));
  const critical = missingTables.length > 0 || missingColumns.length > 0 || columnMismatches.length > 0 || requiredDestinationColumns.length > 0 || missingPrimaryKeys.length > 0 ||
    missingForeignKeys.length > 0 || missingUniqueConstraints.length > 0 || missingIndexes.length > 0 || objectTypeMismatches.length > 0 || unsupportedGeneratedColumns.length > 0;
  return {
    missingTables, missingColumns, columnMismatches, requiredDestinationColumns, missingPrimaryKeys, missingForeignKeys,
    missingUniqueConstraints, missingIndexes, unsupportedGeneratedColumns, objectTypeMismatches, extraDestinationTables,
    critical,
  };
}

async function fetchAllIds(client, table, pageSize = PAGE_SIZE) {
  const columns = table.primary_key || [];
  if (!columns.length) return { ids: new Set(), duplicates: [], count: null, error: "No primary key; safe ID comparison is unavailable." };
  const ids = new Set();
  const duplicates = [];
  let count = 0;
  for (let offset = 0; ; offset += pageSize) {
    let query = client.from(table.name).select(columns.join(","));
    for (const column of columns) query = query.order(column, { ascending: true });
    const result = await query.range(offset, offset + pageSize - 1);
    const rows = assertNoError(result, `Read primary keys for public.${table.name}`) || [];
    for (const row of rows) {
      count += 1;
      const key = keyOf(row, columns);
      if (key === null) duplicates.push({ key: "[null primary key]" });
      else if (ids.has(key)) duplicates.push({ key });
      else ids.add(key);
    }
    if (rows.length < pageSize) break;
  }
  return { ids, duplicates, count };
}

async function fetchCount(client, tableName) {
  const result = await client.from(tableName).select("*", { count: "exact", head: true });
  assertNoError(result, `Count public.${tableName}`);
  return result.count ?? 0;
}

async function fetchRows(client, table, offset, pageSize = PAGE_SIZE) {
  let query = client.from(table.name).select("*");
  for (const column of table.primary_key || []) query = query.order(column, { ascending: true });
  const result = await query.range(offset, offset + pageSize - 1);
  return assertNoError(result, `Read public.${table.name}`) || [];
}

async function checkForeignKeys(client, inventory, keys, authUsers, side, report) {
  for (const table of inventory.filter((item) => item.schema === "public" && item.type === "BASE TABLE")) {
    for (const fk of table.foreign_keys || []) {
      const targetKeys = fk.referenced_schema === "public"
        ? keys.get(`${fk.referenced_schema}.${fk.referenced_table}:${(fk.referenced_columns || []).join("|")}`)
        : null;
      const authIds = fk.referenced_schema === "auth" && fk.referenced_table === "users"
        ? new Set(authUsers.map((user) => user.id)) : null;
      if (!targetKeys && !authIds) continue;
      const missingReferences = [];
      let missingCount = 0;
      for (let offset = 0; ; offset += PAGE_SIZE) {
        const selectColumns = [...new Set([...(fk.columns || []), ...(table.primary_key || [])])];
        let query = client.from(table.name).select(selectColumns.join(","));
        for (const column of table.primary_key || []) query = query.order(column, { ascending: true });
        const result = await query.range(offset, offset + PAGE_SIZE - 1);
        const rows = assertNoError(result, `Check ${side} foreign keys for public.${table.name}`) || [];
        for (const row of rows) {
          const values = (fk.columns || []).map((column) => row[column]);
          if (values.some((value) => value === null || value === undefined)) continue;
          const exists = authIds ? authIds.has(values[0]) : targetKeys.has(JSON.stringify(values));
          if (!exists) {
            missingCount += 1;
            if (missingReferences.length < 5000) {
              const rowKey = keyOf(row, table.primary_key || []);
              missingReferences.push({ rowId: rowKey ? JSON.parse(rowKey) : null, values });
            }
          }
        }
        if (rows.length < PAGE_SIZE) break;
      }
      if (missingCount) report.foreignKeys.push({
        side, table: `public.${table.name}`, constraint: fk.name,
        references: `${fk.referenced_schema}.${fk.referenced_table}`,
        missingCount, missingReferences, detailsTruncated: missingCount > missingReferences.length,
      });
    }
  }
}

async function addForeignKeyReferenceSets(client, inventory, keys) {
  const relations = new Map(inventory.map((table) => [`${table.schema}.${table.name}`, table]));
  const requested = new Map();
  for (const table of inventory.filter((item) => item.schema === "public" && item.type === "BASE TABLE")) {
    for (const fk of table.foreign_keys || []) {
      if (fk.referenced_schema !== "public" || !fk.referenced_columns?.length) continue;
      const relationKey = `${fk.referenced_schema}.${fk.referenced_table}`;
      const target = relations.get(relationKey);
      if (!target) continue;
      const key = `${relationKey}:${fk.referenced_columns.join("|")}`;
      if (!requested.has(key)) {
        if (signature(target.primary_key || []) === signature(fk.referenced_columns)) {
          keys.set(key, keys.get(target.name) || new Set());
        } else {
          requested.set(key, { target, columns: fk.referenced_columns });
        }
      }
    }
  }
  for (const [key, item] of requested) {
    const tuples = new Set();
    for (let offset = 0; ; offset += PAGE_SIZE) {
      let query = client.from(item.target.name).select(item.columns.join(","));
      for (const column of item.columns) query = query.order(column, { ascending: true });
      const result = await query.range(offset, offset + PAGE_SIZE - 1);
      const rows = assertNoError(result, `Read foreign-key target values for ${item.target.name}`) || [];
      for (const row of rows) {
        const values = item.columns.map((column) => row[column]);
        if (values.every((value) => value !== null && value !== undefined)) tuples.add(JSON.stringify(values));
      }
      if (rows.length < PAGE_SIZE) break;
    }
    keys.set(key, tuples);
  }
}

function orderTables(inventory) {
  const tables = inventory.filter((item) => item.schema === "public" && item.type === "BASE TABLE");
  const byName = new Map(tables.map((item) => [`${item.schema}.${item.name}`, item]));
  const dependencies = new Map(tables.map((item) => [item.name, new Set()]));
  const dependents = new Map(tables.map((item) => [item.name, new Set()]));
  for (const table of tables) {
    for (const fk of table.foreign_keys || []) {
      if (fk.referenced_schema !== "public") continue;
      if (fk.referenced_table === table.name) {
        dependencies.get(table.name).add(table.name);
        continue;
      }
      if (!byName.has(`public.${fk.referenced_table}`)) continue;
      dependencies.get(table.name).add(fk.referenced_table);
      dependents.get(fk.referenced_table).add(table.name);
    }
  }
  const ready = tables.filter((table) => dependencies.get(table.name).size === 0).map((table) => table.name).sort();
  const ordered = [];
  while (ready.length) {
    const current = ready.shift();
    ordered.push(byName.get(`public.${current}`));
    for (const dependent of dependents.get(current)) {
      dependencies.get(dependent).delete(current);
      if (dependencies.get(dependent).size === 0) {
        ready.push(dependent);
        ready.sort();
      }
    }
  }
  const cycleTables = tables.map((table) => table.name).filter((name) => !ordered.some((item) => item.name === name));
  return { ordered, cycleTables };
}

async function listAuthUsers(client) {
  const users = [];
  for (let page = 1; ; page += 1) {
    const result = await client.auth.admin.listUsers({ page, perPage: PAGE_SIZE });
    const data = assertNoError(result, `List Auth users page ${page}`);
    const current = data?.users || [];
    users.push(...current);
    if (current.length < PAGE_SIZE) break;
  }
  return users;
}

async function listBuckets(client) {
  const result = await client.storage.listBuckets();
  return assertNoError(result, "List Storage buckets") || [];
}

async function listStorageFiles(client, bucketName) {
  const files = [];
  const pendingPaths = [""];
  const seenPaths = new Set();
  while (pendingPaths.length) {
    const currentPath = pendingPaths.shift();
    if (seenPaths.has(currentPath)) continue;
    seenPaths.add(currentPath);
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const result = await client.storage.from(bucketName).list(currentPath, {
        limit: PAGE_SIZE,
        offset,
        sortBy: { column: "name", order: "asc" },
      });
      const entries = assertNoError(result, `List Storage files in ${bucketName}`) || [];
      for (const entry of entries) {
        const fullPath = currentPath ? `${currentPath}/${entry.name}` : entry.name;
        if (entry.id === null || entry.metadata === null) pendingPaths.push(fullPath);
        else files.push({ path: fullPath, metadata: entry.metadata || {} });
      }
      if (entries.length < PAGE_SIZE) break;
    }
  }
  return files;
}

function createReportBase(mode, operation = "migration") {
  return {
    createdAt: new Date().toISOString(), mode, operation,
    source: "old Supabase project", destination: "new Supabase project",
    schema: null, tables: [], auth: null, storage: [], foreignKeys: [],
    errors: [], warnings: [], execution: { inserted: 0, skipped: 0, failed: 0 },
  };
}

function writeReport(report, name = "latest-migration.json") {
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  const reportPath = path.join(REPORT_DIR, name);
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  return reportPath;
}

function printSummary(report, reportPath) {
  console.log(`\nSupabase ${report.operation || "migration"} ${report.mode} report`);
  console.log(`Schema ready: ${report.schema?.ready ? "YES" : "NO"}`);
  for (const table of report.tables || []) {
    console.log(`- ${table.table}: source=${table.sourceCount ?? "n/a"}, destination=${table.destinationCount ?? "n/a"}, missing=${table.missingCount ?? "n/a"}, sharedIDs=${table.duplicateIdCollisions ?? 0}, invalidDuplicateIDs=${table.duplicateIds ?? 0}, ${table.status}`);
  }
  console.log(`Auth: ${report.auth?.status || "not inspected"}`);
  console.log(`Storage buckets inspected: ${(report.storage || []).length}`);
  console.log(`Foreign-key issues: ${(report.foreignKeys || []).length + (report.postMigrationForeignKeys || []).length}`);
  console.log(`Errors: ${(report.errors || []).length}; warnings: ${(report.warnings || []).length}`);
  console.log(`Private report saved to: ${reportPath}`);
}

module.exports = {
  PAGE_SIZE, REPORT_DIR, makeClient, assertNoError, safeError, getInventory, tableMap,
  keyOf, comparableColumn, signature, compareSchema, fetchAllIds, fetchCount,
  fetchRows, orderTables, listAuthUsers, listBuckets, listStorageFiles, checkForeignKeys, addForeignKeyReferenceSets,
  createReportBase, writeReport, printSummary,
};
