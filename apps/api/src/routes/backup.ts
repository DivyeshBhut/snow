import { Router } from "express";
import { z } from "zod";
import { encryptSecret } from "../crypto.js";
import {
  getDb,
  withTransaction,
  type FixtureFileRow,
  type FixtureProfileRow,
  type LinkRow,
  type TodoRow,
} from "../db.js";
import { logError } from "../logger.js";

const router = Router();

const backupLinkSchema = z.object({
  title: z.string().trim().min(1).max(120),
  url: z.string().trim().url().max(2000),
  category: z.string().trim().max(40).optional().default("General"),
  pinned: z.boolean().optional().default(false),
});

const backupTodoSubtaskSchema = z.object({
  title: z.string().trim().min(1).max(200),
  done: z.boolean().optional().default(false),
  completedDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
});

const backupTodoSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000).optional().default(""),
  status: z.enum(["todo", "in-progress", "done"]).optional().default("todo"),
  priority: z.enum(["high", "medium", "low"]).optional().default("medium"),
  tags: z.array(z.string().trim().min(1).max(32)).max(12).optional().default([]),
  dueLabel: z.string().trim().max(40).optional().default(""),
  pinned: z.boolean().optional().default(false),
  estimateMin: z.number().int().positive().max(1440).nullable().optional(),
  completedDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  subtasks: z.array(backupTodoSubtaskSchema).max(200).optional(),
  // Legacy optional fields accepted on import for backward compatibility
  reminderTime: z.string().nullable().optional(),
  reminderEnabled: z.boolean().optional(),
  templateTitle: z.string().nullable().optional(),
  templateDate: z.string().nullable().optional(),
});

const backupFixtureFileSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  relativePath: z.string().trim().min(1).max(1000),
  content: z.string().max(5_000_000),
});

const backupFixtureProfileSchema = z.object({
  name: z.string().trim().min(1).max(80),
  method: z.enum(["GET", "POST"]).optional().default("GET"),
  urlTemplate: z
    .string()
    .trim()
    .min(1)
    .max(2000)
    .refine(
      (val) => val.startsWith("http://") || val.startsWith("https://"),
      "Endpoint URL must start with http:// or https://"
    ),
  bodyTemplate: z
    .string()
    .max(20_000)
    .optional()
    .default('{"requestId":"{{requestId}}"}'),
  files: z.array(backupFixtureFileSchema).max(2000).optional().default([]),
});

export const importSchema = z.object({
  mode: z.enum(["merge", "replace"]).default("merge"),
  backup: z.object({
    version: z.number().int().optional(),
    exportedAt: z.string().optional(),
    linkCategories: z.array(z.string().trim().min(1).max(40)).max(200).optional(),
    links: z.array(backupLinkSchema).max(2000).default([]),
    todos: z.array(backupTodoSchema).max(2000).optional(),
    fixtureProfiles: z.array(backupFixtureProfileSchema).max(200).optional(),
    // Legacy fields tolerated (and safely skipped) so older backups still restore cleanly
    servers: z.array(z.unknown()).max(500).optional(),
    todoTemplates: z.array(z.unknown()).max(200).optional(),
    todoSettings: z.unknown().optional(),
  }),
});

function safeParseStringArray(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

router.get("/", (_req, res) => {
  try {
    const db = getDb();
    const categories = db
      .prepare("SELECT name FROM link_categories ORDER BY position ASC, name ASC")
      .all() as Array<{ name: string }>;
    const links = db
      .prepare(
        "SELECT title, url, category, pinned FROM links ORDER BY pinned DESC, position ASC, id DESC"
      )
      .all() as Array<Pick<LinkRow, "title" | "url" | "category" | "pinned">>;

    const todos = db
      .prepare(
        "SELECT id, title, description, status, priority, tags, due_label, pinned, estimate_min, completed_date FROM todos ORDER BY position ASC, id DESC"
      )
      .all() as Array<
      Pick<
        TodoRow,
        | "id"
        | "title"
        | "description"
        | "status"
        | "priority"
        | "tags"
        | "due_label"
        | "pinned"
        | "estimate_min"
        | "completed_date"
      >
    >;
    const subtaskRows = db
      .prepare(
        "SELECT todo_id, title, done, completed_date FROM todo_subtasks ORDER BY todo_id ASC, sort_order ASC, id ASC"
      )
      .all() as Array<{
      todo_id: number;
      title: string;
      done: number | boolean;
      completed_date: string | null;
    }>;
    const subtasksByTodoId = new Map<
      number,
      Array<{ title: string; done: boolean; completedDate: string | null }>
    >();
    for (const st of subtaskRows) {
      const list = subtasksByTodoId.get(Number(st.todo_id)) ?? [];
      list.push({
        title: st.title,
        done: Boolean(st.done),
        completedDate: st.completed_date ?? null,
      });
      subtasksByTodoId.set(Number(st.todo_id), list);
    }

    const fixtureProfiles = db
      .prepare(
        "SELECT id, name, method, url_template, body_template FROM fixture_profiles ORDER BY id ASC"
      )
      .all() as Array<
      Pick<
        FixtureProfileRow,
        "id" | "name" | "method" | "url_template" | "body_template"
      >
    >;
    const fixtureFiles = db
      .prepare(
        "SELECT profile_id, file_name, relative_path, content FROM fixture_files ORDER BY id ASC"
      )
      .all() as Array<
      Pick<
        FixtureFileRow,
        "profile_id" | "file_name" | "relative_path" | "content"
      >
    >;
    const filesByProfile = new Map<
      number,
      Array<{ fileName: string; relativePath: string; content: string }>
    >();
    for (const file of fixtureFiles) {
      const pid = Number(file.profile_id);
      let list = filesByProfile.get(pid);
      if (!list) {
        list = [];
        filesByProfile.set(pid, list);
      }
      list.push({
        fileName: file.file_name,
        relativePath: file.relative_path,
        content: file.content,
      });
    }

    res.json({
      version: 4,
      exportedAt: new Date().toISOString(),
      linkCategories: categories.map((r) => r.name),
      links: links.map((l) => ({
        title: l.title,
        url: l.url,
        category: l.category,
        pinned: Boolean(l.pinned),
      })),
      todos: todos.map((t) => ({
        title: t.title,
        description: t.description,
        status: t.status,
        priority: t.priority,
        tags: safeParseStringArray(t.tags),
        dueLabel: t.due_label,
        pinned: Boolean(t.pinned),
        estimateMin: t.estimate_min ?? null,
        completedDate: t.completed_date ?? null,
        subtasks: subtasksByTodoId.get(Number(t.id)) ?? [],
      })),
      fixtureProfiles: fixtureProfiles.map((p) => ({
        name: p.name,
        method: p.method === "POST" ? "POST" : "GET",
        urlTemplate: p.url_template,
        bodyTemplate: p.body_template,
        files: filesByProfile.get(Number(p.id)) ?? [],
      })),
    });
  } catch (err) {
    logError("backup_export_failed", err);
    res.status(500).json({ error: "Failed to export backup" });
  }
});

router.post("/import", (req, res) => {
  const parsed = importSchema.safeParse(req.body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path?.length ? ` (${issue.path.join(".")})` : "";
    res.status(400).json({
      error: `${issue?.message || "Invalid backup file"}${where}`,
    });
    return;
  }

  const { mode, backup } = parsed.data;
  const skippedLegacyServers = backup.servers?.length ?? 0;

  try {
    const result = withTransaction((db) => {
      if (mode === "replace") {
        db.exec(
          "DELETE FROM links; DELETE FROM link_categories; DELETE FROM todo_subtasks; DELETE FROM todos; DELETE FROM fixture_files; DELETE FROM fixture_profiles;"
        );
      }

      const categorySet = new Set<string>();
      for (const cat of backup.linkCategories ?? []) {
        categorySet.add(cat.trim() || "General");
      }
      for (const link of backup.links) {
        categorySet.add(link.category.trim() || "General");
      }
      const categories = [...categorySet];
      let nextCatPos = 0;
      if (mode === "merge") {
        const row = db
          .prepare(
            "SELECT COALESCE(MAX(position) + 1, 0) AS next_pos FROM link_categories"
          )
          .get() as { next_pos: number } | undefined;
        nextCatPos = row?.next_pos ?? 0;
      }
      if (categories.length > 0) {
        const insertCat = db.prepare(
          "INSERT INTO link_categories (name, position) VALUES (?, ?) ON CONFLICT (name) DO NOTHING"
        );
        for (let index = 0; index < categories.length; index += 1) {
          const name = categories[index];
          if (name !== undefined) {
            insertCat.run(name, nextCatPos + index);
          }
        }
      }

      const existingLinkKeys = new Set<string>();
      let nextLinkPos = 0;
      if (mode === "merge") {
        const existingLinks = db
          .prepare("SELECT url, category FROM links")
          .all() as Array<{ url: string; category: string }>;
        for (const row of existingLinks) {
          existingLinkKeys.add(`${row.category}\0${row.url}`);
        }
        const posRow = db
          .prepare("SELECT COALESCE(MAX(position) + 1, 0) AS next_pos FROM links")
          .get() as { next_pos: number } | undefined;
        nextLinkPos = posRow?.next_pos ?? 0;
      }

      const linksToInsert: Array<{
        title: string;
        url: string;
        category: string;
        pinned: boolean;
      }> = [];
      for (const link of backup.links) {
        const category = link.category.trim() || "General";
        const key = `${category}\0${link.url}`;
        if (mode === "merge" && existingLinkKeys.has(key)) continue;
        existingLinkKeys.add(key);
        linksToInsert.push({
          title: link.title,
          url: link.url,
          category,
          pinned: Boolean(link.pinned),
        });
      }
      if (linksToInsert.length > 0) {
        const insertLink = db.prepare(
          "INSERT INTO links (title, url, category, pinned, position) VALUES (?, ?, ?, ?, ?)"
        );
        for (let index = 0; index < linksToInsert.length; index += 1) {
          const link = linksToInsert[index];
          if (!link) continue;
          insertLink.run(
            link.title,
            link.url,
            link.category,
            link.pinned ? 1 : 0,
            nextLinkPos + index
          );
        }
      }

      let importedTodos = 0;
      let importedSubtasks = 0;
      const incomingTodos = backup.todos ?? [];
      if (incomingTodos.length > 0) {
        const existingTodoKeys = new Set<string>();
        let nextTodoPos = 0;
        if (mode === "merge") {
          const rows = db
            .prepare("SELECT title, due_label, completed_date FROM todos")
            .all() as Array<{
            title: string;
            due_label: string;
            completed_date: string | null;
          }>;
          for (const row of rows) {
            existingTodoKeys.add(
              `${row.title}\0${row.due_label}\0${row.completed_date ?? ""}`
            );
          }
          const posRow = db
            .prepare("SELECT COALESCE(MAX(position) + 1, 0) AS next_pos FROM todos")
            .get() as { next_pos: number } | undefined;
          nextTodoPos = posRow?.next_pos ?? 0;
        }
        const insertTodo = db.prepare(
          "INSERT INTO todos (title, description, status, priority, tags, due_label, pinned, estimate_min, position, completed_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id"
        );
        const insertSubtask = db.prepare(
          "INSERT INTO todo_subtasks (todo_id, title, done, completed_date, sort_order) VALUES (?, ?, ?, ?, ?)"
        );
        for (const todo of incomingTodos) {
          const key = `${todo.title}\0${todo.dueLabel}\0${todo.completedDate ?? ""}`;
          if (mode === "merge" && existingTodoKeys.has(key)) continue;
          existingTodoKeys.add(key);

          const inserted = insertTodo.get(
            todo.title,
            todo.description,
            todo.status,
            todo.priority,
            JSON.stringify(todo.tags ?? []),
            todo.dueLabel,
            todo.pinned ? 1 : 0,
            todo.estimateMin ?? null,
            nextTodoPos + importedTodos,
            todo.completedDate ?? null
          ) as { id: number } | undefined;
          if (inserted && todo.subtasks && todo.subtasks.length > 0) {
            todo.subtasks.forEach((st, idx) => {
              insertSubtask.run(
                inserted.id,
                st.title,
                st.done ? 1 : 0,
                st.completedDate ?? null,
                idx
              );
              importedSubtasks += 1;
            });
          }
          importedTodos += 1;
        }
      }

      let importedFixtureProfiles = 0;
      let importedFixtureFiles = 0;
      const incomingProfiles = backup.fixtureProfiles ?? [];
      if (incomingProfiles.length > 0) {
        const existingProfileNames = new Set<string>();
        if (mode === "merge") {
          const rows = db
            .prepare("SELECT name FROM fixture_profiles")
            .all() as Array<{ name: string }>;
          for (const row of rows) existingProfileNames.add(row.name);
        }
        const emptyEncryptedHeaders = encryptSecret("{}");
        const insertProfile = db.prepare(
          "INSERT INTO fixture_profiles (name, method, url_template, headers_json, body_template) VALUES (?, ?, ?, ?, ?) RETURNING id"
        );
        const insertFile = db.prepare(
          "INSERT INTO fixture_files (profile_id, file_name, relative_path, content) VALUES (?, ?, ?, ?)"
        );
        for (const profile of incomingProfiles) {
          if (mode === "merge" && existingProfileNames.has(profile.name)) {
            continue;
          }
          existingProfileNames.add(profile.name);
          const inserted = insertProfile.get(
            profile.name,
            profile.method,
            profile.urlTemplate,
            emptyEncryptedHeaders,
            profile.bodyTemplate
          ) as { id: number } | undefined;
          if (!inserted) continue;
          importedFixtureProfiles += 1;
          for (const file of profile.files ?? []) {
            insertFile.run(
              inserted.id,
              file.fileName,
              file.relativePath,
              file.content
            );
            importedFixtureFiles += 1;
          }
        }
      }

      return {
        mode,
        importedLinks: linksToInsert.length,
        importedTodos,
        importedSubtasks,
        importedFixtureProfiles,
        importedFixtureFiles,
        skippedLegacyServers,
      };
    });

    res.json(result);
  } catch (err) {
    logError("backup_import_failed", err, { mode });
    res.status(500).json({ error: "Failed to import backup" });
  }
});

export default router;
