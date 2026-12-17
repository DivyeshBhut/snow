import pg from "pg";
import dotenv from "dotenv";
import type { LinkId, ServerId, ServerRunId } from "./ids.js";

dotenv.config();

const { Pool } = pg;

export const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    "postgresql://postgres:postgres@localhost:5434/utility_db",
});

export interface LinkRow {
  id: LinkId;
  title: string;
  url: string;
  category: string;
  pinned: boolean;
  created_at: string;
}

export interface ServerRow {
  id: ServerId;
  name: string;
  host: string;
  port: number;
  username: string;
  identity_file: string;
  password: string;
  position: number;
  commands: string;
  created_at: string;
}

export interface ServerRunRow {
  id: ServerRunId;
  server_id: ServerId;
  status: string;
  exit_code: number | null;
  output: string;
  started_at: string;
  finished_at: string | null;
}

export interface Migration {
  version: number;
  name: string;
  statements: string[];
}

export const migrations: Migration[] = [
  {
    version: 1,
    name: "initial_schema",
    statements: [
      `CREATE TABLE IF NOT EXISTS links (
        id SERIAL PRIMARY KEY,
        title TEXT NOT NULL,
        url TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'General',
        pinned BOOLEAN NOT NULL DEFAULT FALSE,
        position INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );`,
      `CREATE TABLE IF NOT EXISTS link_categories (
        name TEXT PRIMARY KEY,
        position INTEGER NOT NULL DEFAULT 0
      );`,
      `CREATE TABLE IF NOT EXISTS servers (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        host TEXT NOT NULL,
        port INTEGER NOT NULL DEFAULT 22,
        username TEXT NOT NULL,
        identity_file TEXT NOT NULL DEFAULT '',
        password TEXT NOT NULL DEFAULT '',
        position INTEGER NOT NULL DEFAULT 0,
        commands TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );`,
      `CREATE TABLE IF NOT EXISTS server_runs (
        id SERIAL PRIMARY KEY,
        server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
        status TEXT NOT NULL,
        exit_code INTEGER,
        output TEXT NOT NULL DEFAULT '',
        started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        finished_at TIMESTAMPTZ
      );`,
      `CREATE INDEX IF NOT EXISTS server_runs_server_id_id_idx
        ON server_runs (server_id, id DESC);`,
    ],
  },
  {
    version: 2,
    name: "backfill_legacy_columns",
    statements: [
      `ALTER TABLE links
        ADD COLUMN IF NOT EXISTS position INTEGER NOT NULL DEFAULT 0;`,
      `ALTER TABLE links
        ADD COLUMN IF NOT EXISTS pinned BOOLEAN NOT NULL DEFAULT FALSE;`,
      `ALTER TABLE servers
        ADD COLUMN IF NOT EXISTS password TEXT NOT NULL DEFAULT '';`,
      `ALTER TABLE servers
        ADD COLUMN IF NOT EXISTS position INTEGER NOT NULL DEFAULT 0;`,
    ],
  },
];

export interface MigrationRunner {
  query(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
}

const MIGRATION_LOCK_ID = 724_001;

export async function runMigrations(db: MigrationRunner): Promise<number[]> {
  await db.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK_ID]);
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const appliedResult = await db.query(
      "SELECT version FROM schema_migrations"
    );
    const applied = new Set(
      appliedResult.rows.map((row) => Number((row as { version: number }).version))
    );

    const ran: number[] = [];
    for (const migration of [...migrations].sort((a, b) => a.version - b.version)) {
      if (applied.has(migration.version)) continue;
      await db.query("BEGIN");
      try {
        for (const statement of migration.statements) {
          await db.query(statement);
        }
        await db.query(
          "INSERT INTO schema_migrations (version, name) VALUES ($1, $2)",
          [migration.version, migration.name]
        );
        await db.query("COMMIT");
      } catch (err) {
        await db.query("ROLLBACK").catch(() => {});
        throw err;
      }
      ran.push(migration.version);
    }
    return ran;
  } finally {
    await db.query("SELECT pg_advisory_unlock($1)", [MIGRATION_LOCK_ID]).catch(
      () => {}
    );
  }
}

export async function initDb(): Promise<void> {
  const client = await pool.connect();
  try {
    await runMigrations(client);
    await client.query(`
      UPDATE server_runs
      SET status = 'stopped',
          finished_at = COALESCE(finished_at, NOW())
      WHERE status = 'running';
    `);
  } finally {
    client.release();
  }
}