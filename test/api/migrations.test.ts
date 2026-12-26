import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { migrations, runMigrations } from "../../apps/api/src/db.js";

test("runMigrations applies every pending migration in version order on SQLite", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const ran = runMigrations(db);
    assert.deepEqual(
      ran,
      [...migrations].map((m) => m.version).sort((a, b) => a - b)
    );

    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name ASC"
      )
      .all() as Array<{ name: string }>;
    const tableNames = tables.map((t) => t.name);
    assert.ok(tableNames.includes("links"));
    assert.ok(tableNames.includes("link_categories"));
    assert.ok(tableNames.includes("servers"));
    assert.ok(tableNames.includes("server_runs"));
    assert.ok(tableNames.includes("schema_migrations"));
  } finally {
    db.close();
  }
});

test("runMigrations skips migrations already recorded in schema_migrations", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const first = runMigrations(db);
    assert.ok(first.length > 0);
    const second = runMigrations(db);
    assert.deepEqual(second, []);
  } finally {
    db.close();
  }
});
