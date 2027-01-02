import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  FixtureFileId,
  FixtureProfileId,
  LinkId,
  TodoId,
  TodoTemplateId,
  WorklogId,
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

export interface TodoRow {
  id: TodoId;
  title: string;
  description: string;
  status: string;
  priority: string;
  tags: string;
  due_label: string;
  pinned: number | boolean;
  position: number;
  estimate_min: number | null;
  template_id?: TodoTemplateId | null;
  template_date?: string | null;
  reminder_time?: string | null;
  reminder_enabled?: number | boolean;
  completed_date?: string | null;
  jira_key?: string | null;
  jira_started?: string | null;
  jira_status?: string | null;
  jira_worklog_id?: string | null;
  jira_error?: string | null;
  created_at: string;
}

export interface TodoSubtaskRow {
  id: number;
  todo_id: TodoId;
  title: string;
  done: number | boolean;
  completed_date?: string | null;
  sort_order: number;
  created_at: string;
}

export interface TodoTemplateRow {
  id: TodoTemplateId;
  title: string;
  description: string;
  priority: string;
  estimate_min: number | null;
  days_json: string;
  enabled: number | boolean;
  position: number;
  reminder_time?: string | null;
  reminder_enabled?: number | boolean;
  completed_date?: string | null;
  created_at: string;
}

export interface TodoSettingsRow {
  id: number;
  auto_rollover: number | boolean;
  default_view: string;
  week_start: string;
  hide_weekends: number | boolean;
  daily_capacity_min: number | null;
  default_priority: string;
  default_estimate_min: number | null;
  notifications_enabled?: number | boolean;
}

export interface JiraSettingsRow {
  id: number;
  base_url: string;
  email: string;
  api_token_enc: string;
  updated_at: string;
}

export type WorklogStatus = "draft" | "pushing" | "pushed" | "failed";

export interface WorklogRow {
  id: WorklogId;
  issue_key: string;
  work_date: string;
  started: string;
  seconds: number;
  comment: string;
  status: WorklogStatus;
  jira_worklog_id: string | null;
  error: string | null;
  created_at: string;
}

export interface JiraIssueRow {
  key: string;
  summary: string;
  status_name: string;
  source: "jira" | "custom";
  pinned: number | boolean;
  parent_key?: string | null;
  parent_summary?: string | null;
  issue_type?: string | null;
  updated_at: string;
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
  {
    version: 3,
    name: "todos",
    statements: [
      `CREATE TABLE IF NOT EXISTS todos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'todo',
        priority TEXT NOT NULL DEFAULT 'medium',
        tags TEXT NOT NULL DEFAULT '[]',
        due_label TEXT NOT NULL DEFAULT 'Today',
        pinned INTEGER NOT NULL DEFAULT 0,
        position INTEGER NOT NULL DEFAULT 0,
        estimate_min INTEGER,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );`,
      `CREATE INDEX IF NOT EXISTS todos_status_priority_idx
        ON todos (status, priority, position ASC, id DESC);`,
    ],
  },
  {
    version: 4,
    name: "todo_templates_and_settings",
    statements: [
      `CREATE TABLE IF NOT EXISTS todo_templates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        priority TEXT NOT NULL DEFAULT 'medium',
        estimate_min INTEGER,
        days_json TEXT NOT NULL DEFAULT '[0,1,2,3,4,5,6]',
        enabled INTEGER NOT NULL DEFAULT 1,
        position INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );`,
      `CREATE TABLE IF NOT EXISTS todo_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        auto_rollover INTEGER NOT NULL DEFAULT 0,
        default_view TEXT NOT NULL DEFAULT 'board',
        week_start TEXT NOT NULL DEFAULT 'monday',
        hide_weekends INTEGER NOT NULL DEFAULT 0,
        daily_capacity_min INTEGER,
        default_priority TEXT NOT NULL DEFAULT 'medium',
        default_estimate_min INTEGER
      );`,
      `INSERT OR IGNORE INTO todo_settings (id) VALUES (1);`,
      `ALTER TABLE todos ADD COLUMN template_id INTEGER REFERENCES todo_templates(id) ON DELETE SET NULL;`,
      `ALTER TABLE todos ADD COLUMN template_date TEXT;`,
      `CREATE UNIQUE INDEX IF NOT EXISTS todos_template_date_unique_idx
        ON todos (template_id, template_date)
        WHERE template_id IS NOT NULL AND template_date IS NOT NULL;`,
    ],
  },
  {
    version: 5,
    name: "todo_reminders",
    statements: [
      `ALTER TABLE todos ADD COLUMN reminder_time TEXT;`,
      `ALTER TABLE todo_templates ADD COLUMN reminder_time TEXT;`,
      `ALTER TABLE todo_settings ADD COLUMN notifications_enabled INTEGER NOT NULL DEFAULT 1;`,
    ],
  },
  {
    version: 6,
    name: "todo_reminder_toggle",
    statements: [
      `ALTER TABLE todos ADD COLUMN reminder_enabled INTEGER NOT NULL DEFAULT 0;`,
      `ALTER TABLE todo_templates ADD COLUMN reminder_enabled INTEGER NOT NULL DEFAULT 0;`,
      `UPDATE todos SET reminder_enabled = 1 WHERE reminder_time IS NOT NULL;`,
      `UPDATE todo_templates SET reminder_enabled = 1 WHERE reminder_time IS NOT NULL;`,
    ],
  },
  {
    version: 7,
    name: "todo_subtasks_and_completed_date",
    statements: [
      `ALTER TABLE todos ADD COLUMN completed_date TEXT;`,
      `UPDATE todos
       SET completed_date = CASE
         WHEN due_label GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' THEN due_label
         ELSE substr(created_at, 1, 10)
       END
       WHERE status = 'done' AND completed_date IS NULL;`,
      `CREATE TABLE IF NOT EXISTS todo_subtasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        todo_id INTEGER NOT NULL REFERENCES todos(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        done INTEGER NOT NULL DEFAULT 0,
        completed_date TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );`,
      `CREATE INDEX IF NOT EXISTS todo_subtasks_todo_sort_idx
        ON todo_subtasks (todo_id, sort_order ASC, id ASC);`,
    ],
  },
  {
    version: 8,
    name: "jira_worklogs",
    statements: [
      `CREATE TABLE IF NOT EXISTS jira_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        base_url TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '',
        api_token_enc TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );`,
      `INSERT OR IGNORE INTO jira_settings (id) VALUES (1);`,
      `CREATE TABLE IF NOT EXISTS worklogs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        issue_key TEXT NOT NULL,
        work_date TEXT NOT NULL,
        started TEXT NOT NULL,
        seconds INTEGER NOT NULL,
        comment TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'draft',
        jira_worklog_id TEXT,
        error TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );`,
      `CREATE INDEX IF NOT EXISTS worklogs_date_idx
        ON worklogs (work_date, id ASC);`,
    ],
  },
  {
    version: 9,
    name: "todo_jira_fields",
    statements: [
      `ALTER TABLE todos ADD COLUMN jira_key TEXT;`,
      `ALTER TABLE todos ADD COLUMN jira_started TEXT;`,
      `ALTER TABLE todos ADD COLUMN jira_status TEXT NOT NULL DEFAULT 'draft';`,
      `ALTER TABLE todos ADD COLUMN jira_worklog_id TEXT;`,
      `ALTER TABLE todos ADD COLUMN jira_error TEXT;`,
    ],
  },
  {
    version: 10,
    name: "jira_issues_cache",
    statements: [
      `CREATE TABLE IF NOT EXISTS jira_issues (
        key TEXT PRIMARY KEY,
        summary TEXT NOT NULL DEFAULT '',
        status_name TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL DEFAULT 'jira',
        pinned INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );`,
    ],
  },
  {
    version: 11,
    name: "jira_issue_parent",
    statements: [
      `ALTER TABLE jira_issues ADD COLUMN parent_key TEXT;`,
      `ALTER TABLE jira_issues ADD COLUMN parent_summary TEXT;`,
      `ALTER TABLE jira_issues ADD COLUMN issue_type TEXT;`,
    ],
  },
];

let activeDb: DatabaseSync | null = null;

export function getDbPath(): string {
  return (
    process.env.SNOW_DB_PATH ||
    process.env.UTILITY_DB_PATH ||
    path.resolve(process.cwd(), "data/snow.db")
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
