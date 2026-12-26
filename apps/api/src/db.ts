import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  FixtureFileId,
  FixtureProfileId,
  LinkId,
  ServerId,
  ServerRunId,
} from "./ids.js";

export interface LinkRow {
  id: LinkId;
  title: string;
  url: string;
  category: string;
  pinned: number | boolean;
  position?: number;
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

export interface FixtureProfileRow {
  id: FixtureProfileId;
  name: string;
  method: string;
  url_template: string;
  headers_json: string;
  body_template: string;
  created_at: string;
}

export interface FixtureFileRow {
  id: FixtureFileId;
  profile_id: FixtureProfileId;
  file_name: string;
  relative_path: string;
  content: string;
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
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        url TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'General',
        pinned INTEGER NOT NULL DEFAULT 0,
        position INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );`,
      `CREATE TABLE IF NOT EXISTS link_categories (
        name TEXT PRIMARY KEY,
        position INTEGER NOT NULL DEFAULT 0
      );`,
      `CREATE TABLE IF NOT EXISTS servers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        host TEXT NOT NULL,
        port INTEGER NOT NULL DEFAULT 22,
        username TEXT NOT NULL,
        identity_file TEXT NOT NULL DEFAULT '',
        password TEXT NOT NULL DEFAULT '',
        position INTEGER NOT NULL DEFAULT 0,
        commands TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );`,
      `CREATE TABLE IF NOT EXISTS server_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
        status TEXT NOT NULL,
        exit_code INTEGER,
        output TEXT NOT NULL DEFAULT '',
        started_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        finished_at TEXT
      );`,
      `CREATE INDEX IF NOT EXISTS server_runs_server_id_id_idx
        ON server_runs (server_id, id DESC);`,
    ],
  },
  {
    version: 2,
    name: "fixture_compare",
    statements: [
      `CREATE TABLE IF NOT EXISTS fixture_profiles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        method TEXT NOT NULL DEFAULT 'GET',
        url_template TEXT NOT NULL,
        headers_json TEXT NOT NULL DEFAULT '{}',
        body_template TEXT NOT NULL DEFAULT '{"requestId":"{{requestId}}"}',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );`,
      `CREATE TABLE IF NOT EXISTS fixture_files (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        profile_id INTEGER NOT NULL REFERENCES fixture_profiles(id) ON DELETE CASCADE,
        file_name TEXT NOT NULL,
        relative_path TEXT NOT NULL,
        content TEXT NOT NULL
      );`,
      `CREATE INDEX IF NOT EXISTS fixture_files_profile_name_idx
        ON fixture_files (profile_id, file_name);`,
    ],
  },
];

let activeDb: DatabaseSync | null = null;

export function getDbPath(): string {
  return (
    process.env.UTILITY_DB_PATH || path.resolve(process.cwd(), "data/utility.db")
  );
}

export function runMigrations(db: DatabaseSync): number[] {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);

  const rows = db.prepare("SELECT version FROM schema_migrations").all();
  const applied = new Set(
    rows.map((row) => Number((row as { version: number }).version))
  );

  const ran: number[] = [];
  const insertMigration = db.prepare(
    "INSERT INTO schema_migrations (version, name) VALUES (?, ?)"
  );

  for (const migration of [...migrations].sort(
    (a, b) => a.version - b.version
  )) {
    if (applied.has(migration.version)) continue;
    db.exec("BEGIN");
    try {
      for (const statement of migration.statements) {
        db.exec(statement);
      }
      insertMigration.run(migration.version, migration.name);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
    ran.push(migration.version);
  }

  return ran;
}

export function initDb(dbPath = getDbPath()): DatabaseSync {
  if (activeDb) {
    activeDb.close();
    activeDb = null;
  }

  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  runMigrations(db);
  db.exec(`
    UPDATE server_runs
    SET status = 'stopped',
        finished_at = COALESCE(finished_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    WHERE status = 'running';
  `);

  activeDb = db;
  return db;
}

export function getDb(): DatabaseSync {
  if (!activeDb) {
    return initDb();
  }
  return activeDb;
}

export function closeDb(): void {
  if (activeDb) {
    activeDb.close();
    activeDb = null;
  }
}

export function withTransaction<T>(fn: (db: DatabaseSync) => T): T {
  const db = getDb();
  db.exec("BEGIN");
  try {
    const result = fn(db);
    db.exec("COMMIT");
    return result;
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Ignore rollback errors if transaction already aborted
    }
    throw err;
  }
}
