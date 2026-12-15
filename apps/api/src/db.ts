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

export async function initDb(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS links (
      id SERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'General',
      pinned BOOLEAN NOT NULL DEFAULT FALSE,
      position INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`
    ALTER TABLE links
    ADD COLUMN IF NOT EXISTS position INTEGER NOT NULL DEFAULT 0;
  `);

  await pool.query(`
    ALTER TABLE links
    ADD COLUMN IF NOT EXISTS pinned BOOLEAN NOT NULL DEFAULT FALSE;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS link_categories (
      name TEXT PRIMARY KEY,
      position INTEGER NOT NULL DEFAULT 0
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS servers (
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
    );
  `);

  await pool.query(`
    ALTER TABLE servers
    ADD COLUMN IF NOT EXISTS password TEXT NOT NULL DEFAULT '';
  `);

  await pool.query(`
    ALTER TABLE servers
    ADD COLUMN IF NOT EXISTS position INTEGER NOT NULL DEFAULT 0;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS server_runs (
      id SERIAL PRIMARY KEY,
      server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      status TEXT NOT NULL,
      exit_code INTEGER,
      output TEXT NOT NULL DEFAULT '',
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      finished_at TIMESTAMPTZ
    );
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS server_runs_server_id_id_idx
    ON server_runs (server_id, id DESC);
  `);

  await pool.query(`
    UPDATE server_runs
    SET status = 'stopped',
        finished_at = COALESCE(finished_at, NOW())
    WHERE status = 'running';
  `);
}
