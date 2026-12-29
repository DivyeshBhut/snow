import { Router } from "express";
import { z } from "zod";
import { encryptSecret } from "../crypto.js";
import {
  getDb,
  withTransaction,
  type FixtureFileRow,
  type FixtureProfileRow,
  type LinkRow,
  type ServerRow,
  type TodoRow,
  type TodoSettingsRow,
  type TodoTemplateRow,
} from "../db.js";
import { logError } from "../logger.js";

const router = Router();

const backupLinkSchema = z.object({
  title: z.string().trim().min(1).max(120),
  url: z.string().trim().url().max(2000),
  category: z.string().trim().max(40).optional().default("General"),
  pinned: z.boolean().optional().default(false),
});

const backupServerSchema = z.object({
  name: z.string().trim().min(1).max(100),
  host: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .regex(/^[A-Za-z0-9._:[\]-]+$/, "Invalid host"),
  port: z.number().int().min(1).max(65535).optional().default(22),
  username: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9._-]+$/, "Invalid username"),
  identityFile: z.string().trim().max(500).optional().default(""),
  commands: z.string().trim().min(1).max(100_000),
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
  reminderTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Invalid reminder time")
    .nullable()
    .optional(),
  reminderEnabled: z.boolean().optional(),
  completedDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  subtasks: z.array(backupTodoSubtaskSchema).max(200).optional(),
  templateTitle: z.string().trim().min(1).max(200).nullable().optional(),
  templateDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
});

const backupTodoTemplateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000).optional().default(""),
  priority: z.enum(["high", "medium", "low"]).optional().default("medium"),
  estimateMin: z.number().int().positive().max(1440).nullable().optional(),
  days: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
  enabled: z.boolean().optional().default(true),
  reminderTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Invalid reminder time")
    .nullable()
    .optional(),
  reminderEnabled: z.boolean().optional(),
});

const backupTodoSettingsSchema = z.object({
  autoRollover: z.boolean().optional(),
  defaultView: z.enum(["board", "calendar"]).optional(),
  weekStart: z.enum(["monday", "sunday"]).optional(),
  hideWeekends: z.boolean().optional(),
  dailyCapacityMin: z.number().int().positive().max(1440).nullable().optional(),
  defaultPriority: z.enum(["high", "medium", "low"]).optional(),
  defaultEstimateMin: z.number().int().positive().max(1440).nullable().optional(),
  notificationsEnabled: z.boolean().optional(),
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
    linkCategories: z.array(z.string().trim().min(1).max(40)).max(200).optional(),
    links: z.array(backupLinkSchema).max(2000).default([]),
    servers: z.array(backupServerSchema).max(500).default([]),
    todos: z.array(backupTodoSchema).max(2000).optional(),
    todoTemplates: z.array(backupTodoTemplateSchema).max(200).optional(),
    todoSettings: backupTodoSettingsSchema.optional(),
    fixtureProfiles: z.array(backupFixtureProfileSchema).max(200).optional(),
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
    const servers = db
      .prepare(
        "SELECT name, host, port, username, identity_file, commands FROM servers ORDER BY position ASC, id ASC"
      )
      .all() as Array<
      Pick<
        ServerRow,
        "name" | "host" | "port" | "username" | "identity_file" | "commands"
      >
    >;
    const todoTemplates = db
      .prepare(
        "SELECT id, title, description, priority, estimate_min, days_json, enabled, reminder_time, reminder_enabled FROM todo_templates ORDER BY position ASC, id ASC"
      )
      .all() as Array<
      Pick<
        TodoTemplateRow,
        | "id"
        | "title"
        | "description"
        | "priority"
        | "estimate_min"
        | "days_json"
        | "enabled"
        | "reminder_time"
        | "reminder_enabled"
      >
    >;
    const templateTitleById = new Map<number, string>();
    for (const tpl of todoTemplates) {
      templateTitleById.set(Number(tpl.id), tpl.title);
    }

    const todos = db
      .prepare(
        "SELECT id, title, description, status, priority, tags, due_label, pinned, estimate_min, template_id, template_date, reminder_time, reminder_enabled, completed_date FROM todos ORDER BY position ASC, id DESC"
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
        | "template_id"
        | "template_date"
        | "reminder_time"
        | "reminder_enabled"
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
    const todoSettings = db
      .prepare(
        "SELECT auto_rollover, default_view, week_start, hide_weekends, daily_capacity_min, default_priority, default_estimate_min, notifications_enabled FROM todo_settings WHERE id = 1"
      )
      .get() as unknown as Omit<TodoSettingsRow, "id"> | undefined;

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
      version: 3,
      exportedAt: new Date().toISOString(),
      linkCategories: categories.map((r) => r.name),
      links: links.map((l) => ({
        title: l.title,
        url: l.url,
        category: l.category,
        pinned: Boolean(l.pinned),
      })),
      servers: servers.map((s) => ({
        name: s.name,
        host: s.host,
        port: s.port,
        username: s.username,
        identityFile: s.identity_file,
        commands: s.commands,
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
        reminderTime: t.reminder_time ?? null,
        reminderEnabled:
          t.reminder_enabled === undefined
            ? Boolean(t.reminder_time)
            : Boolean(t.reminder_enabled),
        completedDate: t.completed_date ?? null,
        subtasks: subtasksByTodoId.get(Number(t.id)) ?? [],
        templateTitle:
          t.template_id !== null && t.template_id !== undefined
            ? templateTitleById.get(Number(t.template_id)) ?? null
            : null,
        templateDate: t.template_date ?? null,
      })),
      todoTemplates: todoTemplates.map((tpl) => {
        let days: number[] = [0, 1, 2, 3, 4, 5, 6];
        try {
          const parsed: unknown = JSON.parse(tpl.days_json);
          if (Array.isArray(parsed)) {
            days = parsed.filter((n): n is number => typeof n === "number");
          }
        } catch {
          // keep default
        }
        return {
          title: tpl.title,
          description: tpl.description,
          priority: tpl.priority,
          estimateMin: tpl.estimate_min ?? null,
          days,
          enabled: Boolean(tpl.enabled),
          reminderTime: tpl.reminder_time ?? null,
          reminderEnabled:
            tpl.reminder_enabled === undefined
              ? Boolean(tpl.reminder_time)
              : Boolean(tpl.reminder_enabled),
        };
      }),
      ...(todoSettings
        ? {
            todoSettings: {
              autoRollover: Boolean(todoSettings.auto_rollover),
              defaultView:
                todoSettings.default_view === "calendar" ? "calendar" : "board",
              weekStart:
                todoSettings.week_start === "sunday" ? "sunday" : "monday",
              hideWeekends: Boolean(todoSettings.hide_weekends),
              dailyCapacityMin: todoSettings.daily_capacity_min ?? null,
              defaultPriority: todoSettings.default_priority,
              defaultEstimateMin: todoSettings.default_estimate_min ?? null,
              notificationsEnabled:
                todoSettings.notifications_enabled === undefined
                  ? true
                  : Boolean(todoSettings.notifications_enabled),
            },
          }
        : {}),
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
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid backup file",
    });
    return;
  }

  const { mode, backup } = parsed.data;

  try {
    const result = withTransaction((db) => {
      if (mode === "replace") {
        db.exec(
          "DELETE FROM links; DELETE FROM link_categories; DELETE FROM servers; DELETE FROM todos; DELETE FROM todo_templates; DELETE FROM fixture_files; DELETE FROM fixture_profiles;"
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

      const existingServerKeys = new Set<string>();
      let nextServerPos = 0;
      if (mode === "merge") {
        const existingServers = db
          .prepare("SELECT name, host, port, username FROM servers")
          .all() as Array<{
          name: string;
          host: string;
          port: number;
          username: string;
        }>;
        for (const row of existingServers) {
          existingServerKeys.add(
            `${row.name}\0${row.host}\0${row.port}\0${row.username}`
          );
        }
        const posRow = db
          .prepare("SELECT COALESCE(MAX(position) + 1, 0) AS next_pos FROM servers")
          .get() as { next_pos: number } | undefined;
        nextServerPos = posRow?.next_pos ?? 0;
      }

      const serversToInsert: Array<{
        name: string;
        host: string;
        port: number;
        username: string;
        identityFile: string;
        commands: string;
      }> = [];
      for (const server of backup.servers) {
        const key = `${server.name}\0${server.host}\0${server.port}\0${server.username}`;
        if (mode === "merge" && existingServerKeys.has(key)) continue;
        existingServerKeys.add(key);
        serversToInsert.push(server);
      }
      if (serversToInsert.length > 0) {
        const insertServer = db.prepare(
          "INSERT INTO servers (name, host, port, username, identity_file, position, commands) VALUES (?, ?, ?, ?, ?, ?, ?)"
        );
        for (let index = 0; index < serversToInsert.length; index += 1) {
          const server = serversToInsert[index];
          if (!server) continue;
          insertServer.run(
            server.name,
            server.host,
            server.port,
            server.username,
            server.identityFile,
            nextServerPos + index,
            server.commands
          );
        }
      }

      // Import templates BEFORE todos so we can link template_id for streak preservation
      const templateIdByTitle = new Map<string, number>();
      const existingTemplates = db
        .prepare("SELECT id, title FROM todo_templates")
        .all() as Array<{ id: number; title: string }>;
      for (const row of existingTemplates) {
        templateIdByTitle.set(row.title, Number(row.id));
      }

      let importedTemplates = 0;
      const incomingTemplates = backup.todoTemplates ?? [];
      if (incomingTemplates.length > 0) {
        const insertTpl = db.prepare(
          "INSERT INTO todo_templates (title, description, priority, estimate_min, days_json, enabled, reminder_time, reminder_enabled) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id"
        );
        for (const tpl of incomingTemplates) {
          if (mode === "merge" && templateIdByTitle.has(tpl.title)) continue;
          const inserted = insertTpl.get(
            tpl.title,
            tpl.description,
            tpl.priority,
            tpl.estimateMin ?? null,
            JSON.stringify(tpl.days ?? [0, 1, 2, 3, 4, 5, 6]),
            tpl.enabled ? 1 : 0,
            tpl.reminderTime ?? null,
            (tpl.reminderEnabled ?? Boolean(tpl.reminderTime)) ? 1 : 0
          ) as { id: number } | undefined;
          if (inserted) {
            templateIdByTitle.set(tpl.title, Number(inserted.id));
            importedTemplates += 1;
          }
        }
      }

      let importedTodos = 0;
      const incomingTodos = backup.todos ?? [];
      if (incomingTodos.length > 0) {
        const existingTodoKeys = new Set<string>();
        const existingTemplateDates = new Set<string>();
        let nextTodoPos = 0;
        if (mode === "merge") {
          const rows = db
            .prepare("SELECT title, due_label, template_id, template_date FROM todos")
            .all() as Array<{
            title: string;
            due_label: string;
            template_id: number | null;
            template_date: string | null;
          }>;
          for (const row of rows) {
            existingTodoKeys.add(`${row.title}\0${row.due_label}`);
            if (row.template_id !== null && row.template_date) {
              existingTemplateDates.add(`${row.template_id}\0${row.template_date}`);
            }
          }
          const posRow = db
            .prepare("SELECT COALESCE(MAX(position) + 1, 0) AS next_pos FROM todos")
            .get() as { next_pos: number } | undefined;
          nextTodoPos = posRow?.next_pos ?? 0;
        }
        const insertTodo = db.prepare(
          "INSERT INTO todos (title, description, status, priority, tags, due_label, pinned, estimate_min, position, template_id, template_date, reminder_time, reminder_enabled, completed_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id"
        );
        const insertSubtask = db.prepare(
          "INSERT INTO todo_subtasks (todo_id, title, done, completed_date, sort_order) VALUES (?, ?, ?, ?, ?)"
        );
        for (const todo of incomingTodos) {
          const linkedTemplateId = todo.templateTitle
            ? templateIdByTitle.get(todo.templateTitle) ?? null
            : null;
          const templateDate =
            linkedTemplateId !== null ? todo.templateDate ?? null : null;

          const key = `${todo.title}\0${todo.dueLabel}`;
          const tplKey =
            linkedTemplateId !== null && templateDate
              ? `${linkedTemplateId}\0${templateDate}`
              : null;

          if (mode === "merge") {
            if (existingTodoKeys.has(key)) continue;
            if (tplKey && existingTemplateDates.has(tplKey)) continue;
          }
          existingTodoKeys.add(key);
          if (tplKey) existingTemplateDates.add(tplKey);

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
            linkedTemplateId,
            templateDate,
            todo.reminderTime ?? null,
            (todo.reminderEnabled ?? Boolean(todo.reminderTime)) ? 1 : 0,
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
            });
          }
          importedTodos += 1;
        }
      }

      if (backup.todoSettings) {
        const s = backup.todoSettings;
        db.prepare("INSERT OR IGNORE INTO todo_settings (id) VALUES (1)").run();
        const cur = db
          .prepare(
            "SELECT auto_rollover, default_view, week_start, hide_weekends, daily_capacity_min, default_priority, default_estimate_min, notifications_enabled FROM todo_settings WHERE id = 1"
          )
          .get() as unknown as Omit<TodoSettingsRow, "id">;
        db.prepare(
          `UPDATE todo_settings
           SET auto_rollover = ?, default_view = ?, week_start = ?, hide_weekends = ?, daily_capacity_min = ?, default_priority = ?, default_estimate_min = ?, notifications_enabled = ?
           WHERE id = 1`
        ).run(
          s.autoRollover !== undefined
            ? s.autoRollover
              ? 1
              : 0
            : cur.auto_rollover
              ? 1
              : 0,
          s.defaultView ?? cur.default_view,
          s.weekStart ?? cur.week_start,
          s.hideWeekends !== undefined
            ? s.hideWeekends
              ? 1
              : 0
            : cur.hide_weekends
              ? 1
              : 0,
          s.dailyCapacityMin !== undefined
            ? s.dailyCapacityMin
            : cur.daily_capacity_min,
          s.defaultPriority ?? cur.default_priority,
          s.defaultEstimateMin !== undefined
            ? s.defaultEstimateMin
            : cur.default_estimate_min,
          s.notificationsEnabled !== undefined
            ? s.notificationsEnabled
              ? 1
              : 0
            : cur.notifications_enabled === undefined
              ? 1
              : cur.notifications_enabled
                ? 1
                : 0
        );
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
        importedServers: serversToInsert.length,
        importedTodos,
        importedTemplates,
        importedFixtureProfiles,
        importedFixtureFiles,
      };
    });

    res.json(result);
  } catch (err) {
    logError("backup_import_failed", err, { mode });
    res.status(500).json({ error: "Failed to import backup" });
  }
});

export default router;
