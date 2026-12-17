import assert from "node:assert/strict";
import test from "node:test";
import {
  migrations,
  runMigrations,
  type MigrationRunner,
} from "../../apps/api/src/db.js";

function createFakeDb(applied: number[]) {
  const queries: { text: string; values?: unknown[] }[] = [];
  const db: MigrationRunner & { queries: typeof queries } = {
    queries,
    async query(text: string, values?: unknown[]) {
      queries.push({ text, values });
      if (text.includes("SELECT version FROM schema_migrations")) {
        return { rows: applied.map((version) => ({ version })) };
      }
      if (text.includes("INSERT INTO schema_migrations")) {
        applied.push(Number(values?.[0]));
      }
      return { rows: [] };
    },
  };
  return db;
}

test("runMigrations applies every pending migration in version order", async () => {
  const applied: number[] = [];
  const db = createFakeDb(applied);

  const ran = await runMigrations(db);

  assert.deepEqual(
    ran,
    [...migrations].map((migration) => migration.version).sort((a, b) => a - b)
  );
  assert.deepEqual(applied, ran);
  assert.ok(
    db.queries.some((query) =>
      query.text.includes("CREATE TABLE IF NOT EXISTS schema_migrations")
    )
  );
  assert.ok(db.queries.some((query) => query.text === "COMMIT"));
});

test("runMigrations skips migrations already recorded in schema_migrations", async () => {
  const applied = migrations.map((migration) => migration.version);
  const db = createFakeDb(applied);

  const ran = await runMigrations(db);

  assert.deepEqual(ran, []);
  assert.equal(
    db.queries.filter((query) => query.text === "BEGIN").length,
    0
  );
});
