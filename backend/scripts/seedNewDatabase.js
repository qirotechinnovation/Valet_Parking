"use strict";

// Creates a small, clearly synthetic demo dataset in an existing Supabase schema.
// This script connects only to NEW_SUPABASE_* credentials, never to an old DB.
const crypto = require("node:crypto");
const readline = require("node:readline/promises");
const path = require("node:path");
const fs = require("node:fs");
const {
  PAGE_SIZE, makeClient, assertNoError, getInventory, fetchCount, fetchAllIds,
  orderTables, safeError,
} = require("./migrationCommon");

const REPORT_DIR = path.resolve(__dirname, "..", "seed-reports");
const APP_TABLES = [
  "users", "customers", "employees", "vehicles", "parking_floors", "parking_systems",
  "parking_positions", "parking_slots", "parking_bookings", "parking_sessions", "keys",
  "payments", "notifications", "feedback", "incidents", "staff_assignments",
  "vehicle_inspections", "vehicle_inspection_photos", "parking_buildings",
  "manager_assignments", "parking_zones", "parking_gates", "valet_posts",
  "valet_assignments", "parking_areas",
];

function uuidFor(seedId, label) {
  const bytes = crypto.createHash("sha1").update(`valet-demo:${seedId}:${label}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const value = bytes.toString("hex");
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
}

function buildRows(seedId) {
  const id = (name) => uuidFor(seedId, name);
  const now = new Date();
  const minutesAgo = (minutes) => new Date(now.getTime() - minutes * 60000).toISOString();
  const phone = (n) => `+1555${String(parseInt(crypto.createHash("sha1").update(`${seedId}:${n}`).digest("hex").slice(0, 7), 16)).padStart(7, "0")}`;
  const email = (name) => `${seedId}.${name}@example.test`;
  const building = id("building");
  const floor = id("floor");
  const system = id("system");
  const zone = id("zone");
  const area = id("area");
  const gate = id("gate");
  const post = id("post");
  const manager = id("manager-user");
  const valetUser = id("valet-user");
  const valet1 = id("employee-1");
  const valet2 = id("employee-2");
  const customer1 = id("customer-1");
  const customer2 = id("customer-2");
  const vehicle1 = id("vehicle-1");
  const vehicle2 = id("vehicle-2");
  const position1 = id("position-1");
  const position2 = id("position-2");
  const session1 = id("session-1");
  const session2 = id("session-2");
  const inspection1 = id("inspection-1");
  const inspection2 = id("inspection-2");
  const tag = `${seedId}`;
  return {
    parking_buildings: [{ id: building, building_name: `Demo Branch ${tag}`, address: "100 Example Avenue", status: "active", created_at: minutesAgo(180), updated_at: minutesAgo(180) }],
    users: [
      { id: manager, auth_user_id: null, name: `Demo Manager ${tag}`, email: email("manager"), role: "manager", phone: phone("manager"), is_active: true, created_at: minutesAgo(160), updated_at: minutesAgo(160) },
      { id: valetUser, auth_user_id: null, name: `Demo Valet User ${tag}`, email: email("valet-user"), role: "valet", phone: phone("valet-user"), is_active: true, created_at: minutesAgo(150), updated_at: minutesAgo(150) },
    ],
    employees: [
      { id: valet1, name: `Demo Valet One ${tag}`, role: "valet", phone: phone("employee-1"), email: email("employee-1"), is_active: true, created_at: minutesAgo(145), updated_at: minutesAgo(145) },
      { id: valet2, name: `Demo Valet Two ${tag}`, role: "valet", phone: phone("employee-2"), email: email("employee-2"), is_active: true, created_at: minutesAgo(140), updated_at: minutesAgo(140) },
    ],
    customers: [
      { id: customer1, name: `Demo Customer One ${tag}`, phone: phone("customer-1"), email: email("customer-1"), created_at: minutesAgo(130), updated_at: minutesAgo(130) },
      { id: customer2, name: `Demo Customer Two ${tag}`, phone: phone("customer-2"), email: email("customer-2"), created_at: minutesAgo(125), updated_at: minutesAgo(125) },
    ],
    parking_floors: [{ id: floor, building_id: building, floor_name: `Demo Floor ${tag}`, floor_number: 9000 + parseInt(crypto.createHash("sha1").update(tag).digest("hex").slice(0, 3), 16), status: "active", created_at: minutesAgo(120), updated_at: minutesAgo(120) }],
    parking_systems: [{ id: system, floor_id: floor, system_name: `Demo System ${tag}`, system_type: "standard", status: "active", created_at: minutesAgo(115), updated_at: minutesAgo(115) }],
    parking_zones: [{ id: zone, floor_id: floor, zone_name: `Demo Zone ${tag}`, zone_code: `DZ${crypto.createHash("sha1").update(tag).digest("hex").slice(0, 6).toUpperCase()}`, map_rows: 2, map_cols: 2, status: "active", created_by: manager, created_at: minutesAgo(110), updated_at: minutesAgo(110) }],
    parking_areas: [{ id: area, floor_id: floor, block_code: `DB${crypto.createHash("sha1").update(tag).digest("hex").slice(0, 6).toUpperCase()}`, start_number: 1, end_number: 2, parking_type: "car", created_by: manager, created_at: minutesAgo(108), updated_at: minutesAgo(108) }],
    parking_gates: [{ id: gate, floor_id: floor, zone_id: zone, gate_name: `Demo Entry ${tag}`, gate_type: "entry_exit", side: "front", status: "active", created_by: manager, created_at: minutesAgo(105), updated_at: minutesAgo(105) }],
    valet_posts: [{ id: post, floor_id: floor, gate_id: gate, post_name: `Demo Post ${tag}`, capacity: 2, status: "active", created_by: manager, created_at: minutesAgo(100), updated_at: minutesAgo(100) }],
    manager_assignments: [{ id: id("manager-assignment"), manager_id: manager, floor_id: floor, assigned_by: null, assigned_at: minutesAgo(95), is_active: true }],
    valet_assignments: [
      { id: id("valet-assignment-1"), valet_id: valet1, post_id: post, floor_id: floor, assigned_by: manager, assigned_at: minutesAgo(90), is_active: true },
      { id: id("valet-assignment-2"), valet_id: valet2, post_id: post, floor_id: floor, assigned_by: manager, assigned_at: minutesAgo(88), is_active: true },
    ],
    staff_assignments: [{ id: id("staff-assignment"), user_id: manager, floor_id: floor, system_id: system, assigned_at: minutesAgo(85), is_active: true }],
    parking_positions: [
      { id: position1, system_id: system, position_code: `D-${tag}-01`, position_name: "Demo Bay 1", position_type: "standard", status: "occupied", created_at: minutesAgo(80), updated_at: minutesAgo(80) },
      { id: position2, system_id: system, position_code: `D-${tag}-02`, position_name: "Demo Bay 2", position_type: "standard", status: "occupied", created_at: minutesAgo(78), updated_at: minutesAgo(78) },
    ],
    parking_slots: [
      { id: id("slot-1"), slot_number: `D-${tag}-01`, parking_type: "valet", status: "occupied", floor_id: floor, zone_id: zone, area_id: area, map_row: 1, map_col: 1, created_by: manager, created_at: minutesAgo(75), updated_at: minutesAgo(75) },
      { id: id("slot-2"), slot_number: `D-${tag}-02`, parking_type: "valet", status: "occupied", floor_id: floor, zone_id: zone, area_id: area, map_row: 1, map_col: 2, created_by: manager, created_at: minutesAgo(73), updated_at: minutesAgo(73) },
    ],
    vehicles: [
      { id: vehicle1, customer_id: customer1, license_plate: `DEMO-${crypto.createHash("sha1").update(`${tag}:plate1`).digest("hex").slice(0, 6).toUpperCase()}`, make: "Toyota", model: "Camry", color: "Silver", created_at: minutesAgo(70), updated_at: minutesAgo(70) },
      { id: vehicle2, customer_id: customer2, license_plate: `DEMO-${crypto.createHash("sha1").update(`${tag}:plate2`).digest("hex").slice(0, 6).toUpperCase()}`, make: "Honda", model: "City", color: "Blue", created_at: minutesAgo(68), updated_at: minutesAgo(68) },
    ],
    parking_bookings: [{ id: id("booking-1"), customer_id: customer2, vehicle_id: vehicle2, parking_type: "valet", booking_code: `DEMO-BOOK-${tag.toUpperCase()}`, expected_arrival_at: minutesAgo(-30), status: "booked", contact_phone: phone("customer-2"), notes: "Synthetic demo booking", created_at: minutesAgo(65), updated_at: minutesAgo(65) }],
    parking_sessions: [
      { id: session1, vehicle_id: vehicle1, ticket_code: `DEMO-TICKET-${tag.toUpperCase()}-1`, parking_type: "valet", status: "parked", parking_slot: `D-${tag}-01`, parking_position_id: position1, valet_id: valet1, checked_in_at: minutesAgo(60), parked_at: minutesAgo(55), created_at: minutesAgo(60), updated_at: minutesAgo(55) },
      { id: session2, vehicle_id: vehicle2, ticket_code: `DEMO-TICKET-${tag.toUpperCase()}-2`, parking_type: "valet", status: "retrieval_requested", parking_slot: `D-${tag}-02`, parking_position_id: position2, valet_id: valet2, checked_in_at: minutesAgo(45), parked_at: minutesAgo(40), created_at: minutesAgo(45), updated_at: minutesAgo(35) },
    ],
    keys: [
      { id: id("key-1"), key_number: `DEMO-KEY-${tag.toUpperCase()}-1`, key_location: "Demo key cabinet", status: "stored", assigned_to: valetUser, parking_session_id: session1, notes: "Synthetic demo record", created_at: minutesAgo(50), updated_at: minutesAgo(50) },
      { id: id("key-2"), key_number: `DEMO-KEY-${tag.toUpperCase()}-2`, key_location: "Demo key cabinet", status: "stored", assigned_to: valetUser, parking_session_id: session2, notes: "Synthetic demo record", created_at: minutesAgo(35), updated_at: minutesAgo(35) },
    ],
    payments: [
      { id: id("payment-1"), parking_session_id: session1, parking_charge: 300, valet_service_charge: 100, extra_charges: 0, discount: 0, gst: 72, total_amount: 472, payment_method: "card", payment_status: "paid", paid_at: minutesAgo(10), invoice_number: `DEMO-INV-${tag.toUpperCase()}-1`, created_at: minutesAgo(12), updated_at: minutesAgo(10) },
      { id: id("payment-2"), parking_session_id: session2, parking_charge: 200, valet_service_charge: 100, extra_charges: 0, discount: 0, gst: 54, total_amount: 354, payment_method: "cash", payment_status: "pending", invoice_number: `DEMO-INV-${tag.toUpperCase()}-2`, created_at: minutesAgo(8), updated_at: minutesAgo(8) },
    ],
    notifications: [
      { id: id("notification-1"), parking_session_id: session1, recipient_type: "customer", recipient_id: customer1, message: `Synthetic demo: vehicle is parked. ${tag}`, channel: "in_app", status: "sent", sent_at: minutesAgo(54), created_at: minutesAgo(54), updated_at: minutesAgo(54) },
      { id: id("notification-2"), parking_session_id: session2, recipient_type: "customer", recipient_id: customer2, message: `Synthetic demo: retrieval requested. ${tag}`, channel: "in_app", status: "sent", sent_at: minutesAgo(34), created_at: minutesAgo(34), updated_at: minutesAgo(34) },
    ],
    feedback: [{ id: id("feedback-1"), parking_session_id: session1, customer_id: customer1, rating: 5, comment: `Synthetic demo feedback (${tag})`, created_at: minutesAgo(5) }],
    incidents: [{ id: id("incident-1"), parking_session_id: session1, reported_by: valet1, incident_type: "other", description: `Synthetic demo incident (${tag})`, status: "open", created_at: minutesAgo(20), updated_at: minutesAgo(20) }],
    vehicle_inspections: [
      { id: inspection1, session_id: session1, vehicle_id: vehicle1, inspection_stage: "check_in", condition_status: "good", damage_description: null, inspection_notes: `Synthetic demo inspection (${tag})`, inspected_by: valetUser, inspected_at: minutesAgo(58), created_at: minutesAgo(58) },
      { id: inspection2, session_id: session2, vehicle_id: vehicle2, inspection_stage: "check_in", condition_status: "good", damage_description: null, inspection_notes: `Synthetic demo inspection (${tag})`, inspected_by: valetUser, inspected_at: minutesAgo(43), created_at: minutesAgo(43) },
    ],
  };
}

function readArgs(argv) {
  const dryRun = argv.includes("--dry-run");
  const execute = argv.includes("--execute");
  const verify = argv.includes("--verify");
  if ([dryRun, execute, verify].filter(Boolean).length !== 1) throw new Error("Choose exactly one mode: --dry-run, --execute, or --verify.");
  const at = argv.indexOf("--seed-id");
  const seedId = at >= 0 ? argv[at + 1] : "demo-v1";
  if (!seedId || !/^[a-z0-9_-]{1,32}$/i.test(seedId)) throw new Error("--seed-id must be 1-32 letters, numbers, underscores, or hyphens.");
  return { mode: dryRun ? "dry-run" : verify ? "verify" : "execute", seedId: seedId.toLowerCase() };
}

function columnsByName(table) { return new Map((table.columns || []).map((column) => [column.name, column])); }

function normalizeRows(table, inputRows) {
  const columns = columnsByName(table);
  return inputRows.map((input) => Object.fromEntries(Object.entries(input).filter(([name]) => columns.has(name))));
}

function rowIssues(table, rows) {
  const columns = columnsByName(table);
  const issues = [];
  for (const [index, row] of rows.entries()) {
    for (const column of table.columns || []) {
      const required = !column.nullable && !column.default && !column.identity && !(column.generated && column.generated !== "NEVER");
      if (required && (row[column.name] === undefined || row[column.name] === null)) {
        issues.push({ table: table.name, row: index + 1, column: column.name, message: "Required live column has no generated value." });
      }
    }
    for (const name of Object.keys(row)) if (!columns.has(name)) issues.push({ table: table.name, row: index + 1, column: name, message: "Not present in live schema." });
  }
  if (!table.primary_key?.length) issues.push({ table: table.name, message: "No primary key; safe duplicate detection is unavailable." });
  return issues;
}

async function existingUniqueKeys(client, table, constraints) {
  const keys = new Map();
  for (const columns of constraints) {
    const seen = new Set();
    for (let offset = 0; ; offset += PAGE_SIZE) {
      let query = client.from(table.name).select(columns.join(","));
      for (const pk of table.primary_key || []) query = query.order(pk, { ascending: true });
      const result = await query.range(offset, offset + PAGE_SIZE - 1);
      const rows = assertNoError(result, `Inspect unique values in public.${table.name}`) || [];
      for (const row of rows) {
        const values = columns.map((column) => row[column]);
        if (values.every((value) => value !== null && value !== undefined)) seen.add(JSON.stringify(values));
      }
      if (rows.length < PAGE_SIZE) break;
    }
    keys.set(columns.join("|"), seen);
  }
  return keys;
}

async function inspectTable(client, liveTable, plannedRows) {
  const count = await fetchCount(client, liveTable.name);
  const ids = await fetchAllIds(client, liveTable);
  const indexedUnique = [];
  const opaqueUniqueIndexes = [];
  for (const index of liveTable.indexes || []) {
    if (!/^CREATE UNIQUE INDEX/i.test(index.definition || "")) continue;
    const definition = index.definition.match(/\bUSING\s+\w+\s+\(([^)]+)\)/i)?.[1];
    if (!definition) { opaqueUniqueIndexes.push(index.name); continue; }
    const names = definition.split(",").map((part) => part.trim().replace(/^"|"$/g, ""));
    if (names.every((name) => /^[a-zA-Z_][\w]*$/.test(name))) indexedUnique.push(names);
    else opaqueUniqueIndexes.push(index.name);
  }
  const constraints = [liveTable.primary_key || [], ...(liveTable.unique_constraints || []).map((item) => item.columns || []), ...indexedUnique]
    .filter((columns) => columns.length).filter((columns, index, all) => all.findIndex((item) => item.join("|") === columns.join("|")) === index);
  const existing = await existingUniqueKeys(client, liveTable, constraints);
  const collisions = [];
  const candidates = [];
  for (const row of plannedRows) {
    const pk = JSON.stringify((liveTable.primary_key || []).map((key) => row[key]));
    if ((liveTable.primary_key || []).some((key) => row[key] === undefined || row[key] === null)) {
      collisions.push({ type: "missing-primary-key", row });
      continue;
    }
    if (ids.ids.has(pk)) { collisions.push({ type: "existing-primary-key", id: pk }); continue; }
    let uniqueCollision = false;
    for (const columns of constraints) {
      if (columns.some((column) => row[column] === undefined || row[column] === null)) continue;
      const key = JSON.stringify(columns.map((column) => row[column]));
      if (existing.get(columns.join("|"))?.has(key)) {
        collisions.push({ type: columns.length === (liveTable.primary_key || []).length ? "existing-primary-key" : "existing-unique-value", columns, key });
        uniqueCollision = true;
        break;
      }
    }
    if (!uniqueCollision) candidates.push(row);
  }
  return { count, ids: ids.ids, duplicateIds: ids.duplicates, candidates, collisions, opaqueUniqueIndexes };
}

function reportPath() {
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  return path.join(REPORT_DIR, "latest-new-database-seed.json");
}

async function confirm() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try { return (await rl.question('Type "SEED-NEW-DATABASE" to insert synthetic test rows: ')).trim() === "SEED-NEW-DATABASE"; }
  finally { rl.close(); }
}

async function run() {
  const { mode, seedId } = readArgs(process.argv.slice(2));
  const report = {
    createdAt: new Date().toISOString(), mode, dataset: `Synthetic test data; seed id ${seedId}`,
    source: "No OLD database is queried; every candidate is generated by this script.",
    tables: [], missingTables: [], unprofiledTables: [], issues: [], warnings: [], execution: { inserted: 0, skipped: 0, failed: 0 },
  };
  const client = makeClient("NEW");
  const inventory = await getInventory(client, "NEW");
  const live = new Map(inventory.filter((table) => table.schema === "public" && table.type === "BASE TABLE").map((table) => [table.name, table]));
  const generated = buildRows(seedId);
  const appPresent = APP_TABLES.filter((name) => live.has(name));
  report.missingTables = APP_TABLES.filter((name) => !live.has(name));
  report.unprofiledTables = [...live.keys()].filter((name) => !APP_TABLES.includes(name));
  if (report.missingTables.length) report.issues.push({ type: "missing-application-tables", tables: report.missingTables, message: "Install/review the application's SQL schema manually; this script never creates tables." });
  if (report.unprofiledTables.length) report.issues.push({ type: "unprofiled-live-tables", tables: report.unprofiledTables, message: "These live public tables were inspected but no synthetic row profile is defined; no rows will be inserted there." });
  for (const name of appPresent) {
    const table = live.get(name);
    if (name === "vehicle_inspection_photos") {
      report.tables.push({ table: `public.${name}`, sourceCount: 0, destinationCount: await fetchCount(client, name), readyToInsert: 0, skipped: 0, status: "intentionally-not-seeded", reason: "No authentic storage object is generated; fake photo paths would be broken." });
      continue;
    }
    const raw = generated[name] || [];
    const rows = normalizeRows(table, raw);
    const issues = rowIssues(table, rows);
    report.issues.push(...issues);
    const duplicateRows = new Set();
    for (const keyColumns of [table.primary_key || [], ...(table.unique_constraints || []).map((item) => item.columns || [])]) {
      const seen = new Set();
      for (const [index, row] of rows.entries()) {
        const key = JSON.stringify(keyColumns.map((column) => row[column]));
        if (keyColumns.length && !keyColumns.some((column) => row[column] === undefined || row[column] === null)) {
          if (seen.has(key)) duplicateRows.add(index); else seen.add(key);
        }
      }
    }
    if (duplicateRows.size) report.issues.push({ type: "generated-duplicate-values", table: name, rows: [...duplicateRows].map((index) => index + 1) });
    const inspected = await inspectTable(client, table, rows.filter((_, index) => !duplicateRows.has(index)));
    if (inspected.opaqueUniqueIndexes.length) report.warnings.push({ type: "unparsed-unique-indexes", table: name, indexes: inspected.opaqueUniqueIndexes, message: "These expression or partial unique indexes are enforced by PostgreSQL during insert; no existing row will be overwritten, and conflicts stop execution safely." });
    for (const collision of inspected.collisions.filter((item) => item.type === "existing-unique-value")) {
      report.issues.push({ type: "existing-unique-value-collision", table: name, columns: collision.columns, key: collision.key, message: "The generated row has a unique-value collision with a different destination record; execution is blocked to preserve relationships." });
    }
    report.execution.skipped += inspected.collisions.length;
    report.tables.push({ table: `public.${name}`, sourceCount: rows.length, destinationCount: inspected.count, readyToInsert: inspected.candidates.length, skipped: inspected.collisions.length, duplicateIds: inspected.duplicateIds.length, status: issues.length || duplicateRows.size ? "blocked-or-review" : inspected.collisions.length ? "ready-with-skips" : "ready", collisions: inspected.collisions });
    if (inspected.duplicateIds.length) report.issues.push({ type: "duplicate-destination-primary-keys", table: name, count: inspected.duplicateIds.length });
  }

  // Validate every non-null generated public FK against the rows this seed will
  // create. These profiles intentionally do not point at arbitrary live data.
  for (const name of appPresent) {
    const table = live.get(name);
    const rows = normalizeRows(table, generated[name] || []);
    for (const fk of table.foreign_keys || []) {
      if (fk.referenced_schema !== "public") continue;
      const targetRows = generated[fk.referenced_table];
      for (const [index, row] of rows.entries()) {
        const values = (fk.columns || []).map((column) => row[column]);
        if (!values.length || values.some((value) => value === null || value === undefined)) continue;
        const match = (targetRows || []).some((target) => (fk.referenced_columns || []).every((column, targetIndex) => target[column] === values[targetIndex]));
        if (!match) report.issues.push({ type: "unresolved-generated-foreign-key", table: name, row: index + 1, columns: fk.columns, target: `public.${fk.referenced_table}`, values });
      }
    }
  }

  const ordered = orderTables(inventory.filter((table) => table.schema === "public" && table.type === "BASE TABLE" && APP_TABLES.includes(table.name)));
  const rank = new Map(ordered.ordered.map((table, index) => [table.name, index]));
  report.tables.sort((a, b) => (rank.get(a.table.split(".")[1]) ?? 999) - (rank.get(b.table.split(".")[1]) ?? 999));
  report.dependencyOrder = ordered.ordered.map((table) => table.name);
  report.dependencyCycles = ordered.cycleTables;
  if (ordered.cycleTables.length) report.issues.push({ type: "dependency-cycles", tables: ordered.cycleTables, message: "Cyclic FK groups cannot be safely seeded in dependency order." });
  const output = reportPath();
  fs.writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  console.log(`Fresh database seed ${mode}; generated synthetic rows only (seed id: ${seedId}).`);
  console.log("No OLD Supabase project is queried. No original/production data is represented by these rows.");
  console.log(`Live application tables present: ${appPresent.length}/${APP_TABLES.length}; missing: ${report.missingTables.length}; unprofiled: ${report.unprofiledTables.length}`);
  if (report.missingTables.length) console.log(`Missing destination tables: ${report.missingTables.join(", ")}`);
  if (report.unprofiledTables.length) console.log(`Unprofiled public tables: ${report.unprofiledTables.join(", ")}`);
  for (const table of report.tables) console.log(`- ${table.table}: destination=${table.destinationCount}, generated=${table.sourceCount}, ready=${table.readyToInsert}, skipped=${table.skipped}, ${table.status}`);
  console.log(`Preflight issues: ${report.issues.length}; report: ${output}`);
  if (mode === "dry-run") return;
  if (mode === "verify") {
    const missing = report.tables.filter((table) => table.readyToInsert > 0);
    const collisions = report.tables.filter((table) => (table.collisions || []).some((item) => item.type === "existing-unique-value"));
    const passed = missing.length === 0 && collisions.length === 0 && report.issues.length === 0;
    report.verification = { result: passed ? "PASS" : "FAIL", missingSeedRows: missing.reduce((sum, table) => sum + table.readyToInsert, 0), tablesWithUniqueCollisions: collisions.map((table) => table.table) };
    fs.writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    console.log(`Seed verification: ${passed ? "PASS" : "FAIL"}. ${report.verification.missingSeedRows} generated rows are missing.`);
    if (!passed) process.exitCode = 1;
    return;
  }
  if (report.issues.length || ordered.cycleTables.length) throw new Error("Execution stopped: resolve all preflight issues in the report before writes.");
  if (!await confirm()) { console.log("Cancelled. No database writes were made."); return; }

  report.execution.startedAt = new Date().toISOString();
  for (const table of ordered.ordered) {
    const name = table.name;
    if (!generated[name]?.length) continue;
    const tableReport = report.tables.find((item) => item.table === `public.${name}`);
    const tableRows = normalizeRows(table, generated[name]);
    const currentIds = await fetchAllIds(client, table);
    for (const row of tableRows) {
      if ((table.primary_key || []).some((key) => row[key] == null)) throw new Error(`Execution stopped: public.${name} row has no stable primary key.`);
      const rowKey = JSON.stringify(table.primary_key.map((key) => row[key]));
      if (currentIds.ids.has(rowKey)) { report.execution.skipped += 1; continue; }
      const inserted = await client.from(name).insert(row).select(table.primary_key.join(",")).single();
      if (inserted.error) {
        report.execution.failed += 1;
        report.issues.push({ type: "insert-failed", table: name, primaryKey: rowKey, error: safeError(inserted.error) });
        report.execution.stoppedAtTable = name;
        report.execution.stoppedAt = new Date().toISOString();
        fs.writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
        throw new Error(`Insert failed at public.${name}; stopped safely. See report.`);
      }
      currentIds.ids.add(rowKey);
      report.execution.inserted += 1;
      tableReport.inserted = (tableReport.inserted || 0) + 1;
    }
  }
  report.execution.completedAt = new Date().toISOString();
  report.verifiedCounts = [];
  for (const table of report.tables) {
    const name = table.table.split(".")[1];
    const count = await fetchCount(client, name);
    const tableSchema = live.get(name);
    const ids = await fetchAllIds(client, tableSchema);
    const plannedRows = normalizeRows(tableSchema, generated[name] || []);
    const missingSeedIds = plannedRows.filter((row) => !ids.ids.has(JSON.stringify(tableSchema.primary_key.map((key) => row[key])))).length;
    report.verifiedCounts.push({ table: name, before: table.destinationCount, generated: table.sourceCount, after: count, expectedMinimum: table.destinationCount + (table.inserted || 0), missingSeedIds });
    if (missingSeedIds) report.execution.failed += missingSeedIds;
  }
  fs.writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  console.log(`Synthetic insert summary: inserted=${report.execution.inserted}, skipped=${report.execution.skipped}, failed=${report.execution.failed}.`);
  if (report.execution.failed) {
    console.error("Post-insert ID verification failed; inspect the private report before retrying.");
    process.exitCode = 1;
    return;
  }
  console.log("Counts and generated IDs verified after insertion; generated rows remain clearly tagged as demo/test data.");
}

run().catch((error) => {
  console.error(`Fresh database seed stopped safely: ${error.message}`);
  process.exitCode = 1;
});

