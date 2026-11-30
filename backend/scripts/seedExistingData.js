"use strict";

// Seeding shares the same schema-aware, insert-only engine as the migration CLI.
// Keeping one engine prevents seeding and migration safety rules from drifting.
const { run } = require("./migrateSupabase");

run("seed").catch((error) => {
  console.error(`Seeding stopped safely: ${error.message}`);
  process.exitCode = 1;
});
