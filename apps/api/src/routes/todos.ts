import { Router } from "express";
import { z } from "zod";
import {
  getDb,
  withTransaction,
  type TodoRow,
  type TodoSettingsRow,
  type TodoSubtaskRow,
  type TodoTemplateRow,
} from "../db.js";
import { parseTodoId, parseTodoTemplateId } from "../ids.js";
import { logError } from "../logger.js";

const router = Router();

const todoStatusSchema = z.enum(["todo", "in-progress", "done"]);
const todoPrioritySchema = z.enum(["high", "medium", "low"]);
const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date");
const reminderTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Invalid reminder time");
const daysArraySchema = z
  .array(z.number().int().min(0).max(6))
  .min(1, "Select at least one day")
  .max(7);

const createTodoSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(200),
  description: z.string().max(2000).optional().default(""),
  status: todoStatusSchema.optional().default("todo"),
  priority: todoPrioritySchema.optional().default("medium"),
  tags: z
    .array(z.string().trim().min(1).max(32))
    .max(12)
    .optional()
    .default([]),
  dueLabel: z.string().trim().max(40).optional().default("Today"),
  pinned: z.boolean().optional().default(false),
  estimateMin: z.number().int().positive().max(1440).nullable().optional(),
  reminderTime: reminderTimeSchema.nullable().optional(),
  reminderEnabled: z.boolean().optional(),
  completedDate: isoDateSchema.nullable().optional(),
});

const updateTodoSchema = z
  .object({
    title: z.string().trim().min(1, "Title is required").max(200).optional(),
    description: z.string().max(2000).optional(),
    status: todoStatusSchema.optional(),
    priority: todoPrioritySchema.optional(),
    tags: z.array(z.string().trim().min(1).max(32)).max(12).optional(),
    dueLabel: z.string().trim().max(40).optional(),
    pinned: z.boolean().optional(),
    estimateMin: z.number().int().positive().max(1440).nullable().optional(),
    reminderTime: reminderTimeSchema.nullable().optional(),
    reminderEnabled: z.boolean().optional(),
    completedDate: isoDateSchema.nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "No fields provided to update",
  });

const createSubtaskSchema = z.object({
  title: z.string().trim().min(1, "Step title is required").max(200),
});

const updateSubtaskSchema = z
  .object({
    title: z.string().trim().min(1, "Step title is required").max(200).optional(),
    done: z.boolean().optional(),
    completedDate: isoDateSchema.nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "No fields provided to update",
  });

function parsePositiveIntId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

const reorderTodosSchema = z.object({
  ids: z.array(z.number().int().positive()).min(1).max(2000),
});

const templateCreateSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(200),
  description: z.string().max(2000).optional().default(""),
  priority: todoPrioritySchema.optional().default("medium"),
  estimateMin: z.number().int().positive().max(1440).nullable().optional(),
  days: daysArraySchema.optional().default([0, 1, 2, 3, 4, 5, 6]),
  enabled: z.boolean().optional().default(true),
  reminderTime: reminderTimeSchema.nullable().optional(),
  reminderEnabled: z.boolean().optional(),
});

const templateUpdateSchema = z
  .object({
    title: z.string().trim().min(1, "Title is required").max(200).optional(),
    description: z.string().max(2000).optional(),
    priority: todoPrioritySchema.optional(),
    estimateMin: z.number().int().positive().max(1440).nullable().optional(),
    days: daysArraySchema.optional(),
    enabled: z.boolean().optional(),
    reminderTime: reminderTimeSchema.nullable().optional(),
    reminderEnabled: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "No fields provided to update",
  });

const settingsUpdateSchema = z
  .object({
    autoRollover: z.boolean().optional(),
    defaultView: z.enum(["board", "calendar"]).optional(),
    weekStart: z.enum(["monday", "sunday"]).optional(),
    hideWeekends: z.boolean().optional(),
    dailyCapacityMin: z.number().int().positive().max(1440).nullable().optional(),
    defaultPriority: todoPrioritySchema.optional(),
    defaultEstimateMin: z
      .number()
      .int()
      .positive()
      .max(1440)
      .nullable()
      .optional(),
    notificationsEnabled: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "No settings provided to update",
  });

const syncPayloadSchema = z.object({
  date: isoDateSchema.optional(),
});

const SELECT_COLUMNS =
  "id, title, description, status, priority, tags, due_label, pinned, position, estimate_min, template_id, template_date, reminder_time, reminder_enabled, completed_date, created_at";

const SUBTASK_COLUMNS =
  "id, todo_id, title, done, completed_date, sort_order, created_at";

const TEMPLATE_COLUMNS =
  "id, title, description, priority, estimate_min, days_json, enabled, position, reminder_time, reminder_enabled, created_at";

const SETTINGS_COLUMNS =
  "id, auto_rollover, default_view, week_start, hide_weekends, daily_capacity_min, default_priority, default_estimate_min, notifications_enabled";

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getWeekday(isoDate: string): number {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(y ?? 2026, (m ?? 1) - 1, d ?? 1).getDay();
}

function addDaysIso(isoDate: string, delta: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const next = new Date(y ?? 2026, (m ?? 1) - 1, (d ?? 1) + delta);
  const ny = next.getFullYear();
  const nm = String(next.getMonth() + 1).padStart(2, "0");
  const nd = String(next.getDate()).padStart(2, "0");
  return `${ny}-${nm}-${nd}`;
}

function parseTags(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

function parseDays(raw: string): number[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [0, 1, 2, 3, 4, 5, 6];
    const valid = parsed.filter(
      (n): n is number =>
        typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 6
    );
    return valid.length > 0
      ? [...new Set(valid)].sort((a, b) => a - b)
      : [0, 1, 2, 3, 4, 5, 6];
  } catch {
    return [0, 1, 2, 3, 4, 5, 6];
  }
}

function normalizeStatus(raw: string): "todo" | "in-progress" | "done" {
  if (raw === "in-progress" || raw === "done") return raw;
  return "todo";
}

function normalizePriority(raw: string): "high" | "medium" | "low" {
  if (raw === "high" || raw === "low") return raw;
  return "medium";
}

function computeTemplateStreaks(
  todayIso = getLocalTodayIso()
): Map<number, number> {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT template_id, template_date
       FROM todos
       WHERE template_id IS NOT NULL
         AND template_date IS NOT NULL
         AND status = 'done'
       ORDER BY template_date DESC`
    )
    .all() as Array<{ template_id: number; template_date: string }>;

  const completedDatesByTemplate = new Map<number, Set<string>>();
  for (const row of rows) {
    let set = completedDatesByTemplate.get(row.template_id);
    if (!set) {
      set = new Set<string>();
      completedDatesByTemplate.set(row.template_id, set);
    }
    set.add(row.template_date);
  }

  const streaks = new Map<number, number>();
  const yesterdayIso = addDaysIso(todayIso, -1);

  for (const [templateId, dates] of completedDatesByTemplate) {
    let cursor = dates.has(todayIso)
      ? todayIso
      : dates.has(yesterdayIso)
        ? yesterdayIso
        : null;
    if (!cursor) {
      streaks.set(templateId, 0);
      continue;
    }
    let count = 0;
    while (cursor && dates.has(cursor)) {
      count += 1;
      cursor = addDaysIso(cursor, -1);
    }
    streaks.set(templateId, count);
  }

  return streaks;
}

function formatSubtask(row: TodoSubtaskRow) {
  return {
    id: row.id,
    todoId: row.todo_id,
    title: row.title,
    done: Boolean(row.done),
    completedDate: row.completed_date ?? null,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
  };
}

function loadSubtasksMap(todoId?: number) {
  const db = getDb();
  const rows = (
    todoId !== undefined
      ? db
          .prepare(
            `SELECT ${SUBTASK_COLUMNS} FROM todo_subtasks WHERE todo_id = ? ORDER BY sort_order ASC, id ASC`
          )
          .all(todoId)
      : db
          .prepare(
            `SELECT ${SUBTASK_COLUMNS} FROM todo_subtasks ORDER BY todo_id ASC, sort_order ASC, id ASC`
          )
          .all()
  ) as unknown as TodoSubtaskRow[];

  const map = new Map<number, ReturnType<typeof formatSubtask>[]>();
  for (const row of rows) {
    const key = Number(row.todo_id);
    const list = map.get(key) ?? [];
    list.push(formatSubtask(row));
    map.set(key, list);
  }
  return map;
}

function formatTodo(
  row: TodoRow,
  streaks?: Map<number, number>,
  subtasks?: ReturnType<typeof formatSubtask>[]
) {
  const templateId = row.template_id ?? null;
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    status: normalizeStatus(row.status),
    priority: normalizePriority(row.priority),
    tags: parseTags(row.tags),
    dueLabel: row.due_label,
    pinned: Boolean(row.pinned),
    position: row.position,
    estimateMin: row.estimate_min ?? null,
    templateId,
    templateDate: row.template_date ?? null,
    reminderTime: row.reminder_time ?? null,
    reminderEnabled:
      row.reminder_enabled === undefined
        ? Boolean(row.reminder_time)
        : Boolean(row.reminder_enabled),
    completedDate: row.completed_date ?? null,
    subtasks: subtasks ?? [],
    streak: templateId !== null ? streaks?.get(templateId) ?? 0 : 0,
    createdAt: row.created_at,
  };
}

function formatTemplate(row: TodoTemplateRow, streaks?: Map<number, number>) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    priority: normalizePriority(row.priority),
    estimateMin: row.estimate_min ?? null,
    days: parseDays(row.days_json),
    enabled: Boolean(row.enabled),
    reminderTime: row.reminder_time ?? null,
    reminderEnabled:
      row.reminder_enabled === undefined
        ? Boolean(row.reminder_time)
        : Boolean(row.reminder_enabled),
    streak: streaks?.get(row.id) ?? 0,
    createdAt: row.created_at,
  };
}

function formatSettings(row: TodoSettingsRow) {
  return {
    autoRollover: Boolean(row.auto_rollover),
    defaultView: row.default_view === "calendar" ? "calendar" : "board",
    weekStart: row.week_start === "sunday" ? "sunday" : "monday",
    hideWeekends: Boolean(row.hide_weekends),
    dailyCapacityMin: row.daily_capacity_min ?? null,
    defaultPriority: normalizePriority(row.default_priority),
    defaultEstimateMin: row.default_estimate_min ?? null,
    notificationsEnabled:
      row.notifications_enabled === undefined
        ? true
        : Boolean(row.notifications_enabled),
  };
}

function readSettingsRow(): TodoSettingsRow {
  const db = getDb();
  const select = `SELECT ${SETTINGS_COLUMNS} FROM todo_settings WHERE id = 1`;
  let row = db.prepare(select).get() as unknown as TodoSettingsRow | undefined;

  if (!row) {
    db.prepare("INSERT OR IGNORE INTO todo_settings (id) VALUES (1)").run();
    row = db.prepare(select).get() as unknown as TodoSettingsRow;
  }
  return row;
}

// --- Settings ---
router.get("/settings", (_req, res) => {
  try {
    res.json(formatSettings(readSettingsRow()));
  } catch (err) {
    logError("todo_settings_get_failed", err);
    res.status(500).json({ error: "Failed to fetch todo settings" });
  }
});

router.patch("/settings", (req, res) => {
  const parsed = settingsUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid todo settings payload",
    });
    return;
  }

  try {
    const current = readSettingsRow();
    const d = parsed.data;
    const updated = getDb()
      .prepare(
        `UPDATE todo_settings
         SET auto_rollover = ?,
             default_view = ?,
             week_start = ?,
             hide_weekends = ?,
             daily_capacity_min = ?,
             default_priority = ?,
             default_estimate_min = ?,
             notifications_enabled = ?
         WHERE id = 1
         RETURNING id, auto_rollover, default_view, week_start, hide_weekends, daily_capacity_min, default_priority, default_estimate_min, notifications_enabled`
      )
      .get(
        d.autoRollover !== undefined
          ? d.autoRollover
            ? 1
            : 0
          : current.auto_rollover
            ? 1
            : 0,
        d.defaultView ?? current.default_view,
        d.weekStart ?? current.week_start,
        d.hideWeekends !== undefined
          ? d.hideWeekends
            ? 1
            : 0
          : current.hide_weekends
            ? 1
            : 0,
        d.dailyCapacityMin !== undefined
          ? d.dailyCapacityMin
          : current.daily_capacity_min,
        d.defaultPriority ?? current.default_priority,
        d.defaultEstimateMin !== undefined
          ? d.defaultEstimateMin
          : current.default_estimate_min,
        d.notificationsEnabled !== undefined
          ? d.notificationsEnabled
            ? 1
            : 0
          : current.notifications_enabled === undefined
            ? 1
            : current.notifications_enabled
              ? 1
              : 0
      ) as unknown as TodoSettingsRow;

    res.json(formatSettings(updated));
  } catch (err) {
    logError("todo_settings_update_failed", err);
    res.status(500).json({ error: "Failed to update todo settings" });
  }
});

// --- Daily Templates ---
router.get("/templates", (_req, res) => {
  try {
    const rows = getDb()
      .prepare(
        `SELECT ${TEMPLATE_COLUMNS} FROM todo_templates ORDER BY position ASC, id ASC`
      )
      .all() as unknown as TodoTemplateRow[];
    const streaks = computeTemplateStreaks();
    res.json(rows.map((row) => formatTemplate(row, streaks)));
  } catch (err) {
    logError("todo_templates_list_failed", err);
    res.status(500).json({ error: "Failed to fetch daily templates" });
  }
});

router.post("/templates", (req, res) => {
  const parsed = templateCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid template payload",
    });
    return;
  }

  const {
    title,
    description,
    priority,
    estimateMin,
    days,
    enabled,
    reminderTime,
    reminderEnabled,
  } = parsed.data;
  const uniqueDays = [...new Set(days)].sort((a, b) => a - b);
  const reminderOn = reminderEnabled ?? Boolean(reminderTime);
  if (reminderOn && !reminderTime) {
    res
      .status(400)
      .json({ error: "Reminder time is required when reminder is enabled" });
    return;
  }

  try {
    const row = getDb()
      .prepare(
        `INSERT INTO todo_templates (title, description, priority, estimate_min, days_json, enabled, reminder_time, reminder_enabled)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         RETURNING ${TEMPLATE_COLUMNS}`
      )
      .get(
        title,
        description,
        priority,
        estimateMin ?? null,
        JSON.stringify(uniqueDays),
        enabled ? 1 : 0,
        reminderTime ?? null,
        reminderOn ? 1 : 0
      ) as unknown as TodoTemplateRow | undefined;

    if (!row) {
      res.status(500).json({ error: "Failed to create daily template" });
      return;
    }
    res.status(201).json(formatTemplate(row));
  } catch (err) {
    logError("todo_template_create_failed", err);
    res.status(500).json({ error: "Failed to create daily template" });
  }
});

router.patch("/templates/:id", (req, res) => {
  const id = parseTodoTemplateId(req.params.id);
  if (id === null) {
    res.status(400).json({ error: "Invalid template id" });
    return;
  }

  const parsed = templateUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error:
        parsed.error.issues[0]?.message || "Invalid template update payload",
    });
    return;
  }

  const db = getDb();
  const existing = db
    .prepare(`SELECT ${TEMPLATE_COLUMNS} FROM todo_templates WHERE id = ?`)
    .get(id) as unknown as TodoTemplateRow | undefined;

  if (!existing) {
    res.status(404).json({ error: "Daily template not found" });
    return;
  }

  const d = parsed.data;
  const nextDays =
    d.days !== undefined
      ? JSON.stringify([...new Set(d.days)].sort((a, b) => a - b))
      : existing.days_json;
  const nextReminderTime =
    d.reminderTime !== undefined
      ? d.reminderTime
      : existing.reminder_time ?? null;
  const nextReminderEnabled =
    d.reminderEnabled !== undefined
      ? d.reminderEnabled
      : existing.reminder_enabled === undefined
        ? Boolean(existing.reminder_time)
        : Boolean(existing.reminder_enabled);
  if (nextReminderEnabled && !nextReminderTime) {
    res
      .status(400)
      .json({ error: "Reminder time is required when reminder is enabled" });
    return;
  }

  try {
    const updated = db
      .prepare(
        `UPDATE todo_templates
         SET title = ?, description = ?, priority = ?, estimate_min = ?, days_json = ?, enabled = ?, reminder_time = ?, reminder_enabled = ?
         WHERE id = ?
         RETURNING ${TEMPLATE_COLUMNS}`
      )
      .get(
        d.title ?? existing.title,
        d.description ?? existing.description,
        d.priority ?? existing.priority,
        d.estimateMin !== undefined ? d.estimateMin : existing.estimate_min,
        nextDays,
        d.enabled !== undefined
          ? d.enabled
            ? 1
            : 0
          : existing.enabled
            ? 1
            : 0,
        nextReminderTime,
        nextReminderEnabled ? 1 : 0,
        id
      ) as unknown as TodoTemplateRow;

    const streaks = computeTemplateStreaks();
    res.json(formatTemplate(updated, streaks));
  } catch (err) {
    logError("todo_template_update_failed", err);
    res.status(500).json({ error: "Failed to update daily template" });
  }
});

router.delete("/templates/:id", (req, res) => {
  const id = parseTodoTemplateId(req.params.id);
  if (id === null) {
    res.status(400).json({ error: "Invalid template id" });
    return;
  }

  try {
    const result = getDb()
      .prepare("DELETE FROM todo_templates WHERE id = ?")
      .run(id);
    if (result.changes === 0) {
      res.status(404).json({ error: "Daily template not found" });
      return;
    }
    res.status(204).end();
  } catch (err) {
    logError("todo_template_delete_failed", err);
    res.status(500).json({ error: "Failed to delete daily template" });
  }
});

// --- Daily Generation & Rollover ---
router.post("/sync-daily", (req, res) => {
  const parsed = syncPayloadSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid date payload" });
    return;
  }

  const todayIso = parsed.data.date ?? getLocalTodayIso();
  const weekday = getWeekday(todayIso);

  try {
    const result = withTransaction((db) => {
      const templates = db
        .prepare(
          `SELECT ${TEMPLATE_COLUMNS} FROM todo_templates WHERE enabled = 1 ORDER BY position ASC, id ASC`
        )
        .all() as unknown as TodoTemplateRow[];

      const insertStmt = db.prepare(
        `INSERT OR IGNORE INTO todos (title, description, status, priority, due_label, estimate_min, template_id, template_date, reminder_time, reminder_enabled)
         VALUES (?, ?, 'todo', ?, ?, ?, ?, ?, ?, ?)`
      );

      let createdCount = 0;
      for (const tpl of templates) {
        const days = parseDays(tpl.days_json);
        if (!days.includes(weekday)) continue;
        const info = insertStmt.run(
          tpl.title,
          tpl.description,
          normalizePriority(tpl.priority),
          todayIso,
          tpl.estimate_min ?? null,
          tpl.id,
          todayIso,
          tpl.reminder_time ?? null,
          tpl.reminder_enabled === undefined
            ? tpl.reminder_time
              ? 1
              : 0
            : tpl.reminder_enabled
              ? 1
              : 0
        );
        createdCount += Number(info.changes);
      }

      const settings = readSettingsRow();
      let rolledOverCount = 0;
      if (settings.auto_rollover) {
        const rollInfo = db
          .prepare(
            `UPDATE todos
             SET due_label = ?
             WHERE status != 'done'
               AND due_label GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
               AND due_label < ?`
          )
          .run(todayIso, todayIso);
        rolledOverCount = Number(rollInfo.changes);
      }

      return { createdCount, rolledOverCount };
    });

    res.json(result);
  } catch (err) {
    logError("todo_sync_daily_failed", err);
    res.status(500).json({ error: "Failed to sync daily tasks" });
  }
});

router.post("/rollover", (req, res) => {
  const parsed = syncPayloadSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid date payload" });
    return;
  }

  const todayIso = parsed.data.date ?? getLocalTodayIso();
  try {
    const info = getDb()
      .prepare(
        `UPDATE todos
         SET due_label = ?
         WHERE status != 'done'
           AND due_label GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
           AND due_label < ?`
      )
      .run(todayIso, todayIso);

    res.json({ rolledOverCount: Number(info.changes) });
  } catch (err) {
    logError("todo_rollover_failed", err);
    res.status(500).json({ error: "Failed to move unfinished tasks" });
  }
});

// --- Todos CRUD ---
router.get("/", (_req, res) => {
  try {
    const rows = getDb()
      .prepare(
        `SELECT ${SELECT_COLUMNS} FROM todos ORDER BY position ASC, id DESC`
      )
      .all() as unknown as TodoRow[];
    const streaks = computeTemplateStreaks();
    const subtasksMap = loadSubtasksMap();
    res.json(
      rows.map((row) =>
        formatTodo(row, streaks, subtasksMap.get(Number(row.id)) ?? [])
      )
    );
  } catch (err) {
    logError("todos_list_failed", err);
    res.status(500).json({ error: "Failed to fetch todos" });
  }
});

router.patch("/reorder", (req, res) => {
  const parsed = reorderTodosSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid reorder payload",
    });
    return;
  }

  try {
    withTransaction((db) => {
      const updatePosition = db.prepare(
        "UPDATE todos SET position = ? WHERE id = ?"
      );
      parsed.data.ids.forEach((id, index) => {
        updatePosition.run(index, id);
      });
    });
    res.status(204).end();
  } catch (err) {
    logError("todos_reorder_failed", err);
    res.status(500).json({ error: "Failed to reorder todos" });
  }
});

router.post("/", (req, res) => {
  const parsed = createTodoSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid todo payload",
    });
    return;
  }

  const {
    title,
    description,
    status,
    priority,
    tags,
    dueLabel,
    pinned,
    estimateMin,
    reminderTime,
    reminderEnabled,
    completedDate,
  } = parsed.data;
  const reminderOn = reminderEnabled ?? Boolean(reminderTime);
  if (reminderOn && !reminderTime) {
    res
      .status(400)
      .json({ error: "Reminder time is required when reminder is enabled" });
    return;
  }
  const nextCompletedDate =
    completedDate !== undefined
      ? completedDate
      : status === "done"
        ? getLocalTodayIso()
        : null;

  try {
    const row = getDb()
      .prepare(
        `INSERT INTO todos (title, description, status, priority, tags, due_label, pinned, estimate_min, reminder_time, reminder_enabled, completed_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         RETURNING ${SELECT_COLUMNS}`
      )
      .get(
        title,
        description,
        status,
        priority,
        JSON.stringify(tags),
        dueLabel,
        pinned ? 1 : 0,
        estimateMin ?? null,
        reminderTime ?? null,
        reminderOn ? 1 : 0,
        nextCompletedDate
      ) as unknown as TodoRow | undefined;

    if (!row) {
      res.status(500).json({ error: "Failed to create todo" });
      return;
    }
    res.status(201).json(formatTodo(row, undefined, []));
  } catch (err) {
    logError("todo_create_failed", err);
    res.status(500).json({ error: "Failed to create todo" });
  }
});

router.patch("/:id", (req, res) => {
  const id = parseTodoId(req.params.id);
  if (id === null) {
    res.status(400).json({ error: "Invalid todo id" });
    return;
  }

  const parsed = updateTodoSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid todo update payload",
    });
    return;
  }

  const db = getDb();
  const existing = db
    .prepare(`SELECT ${SELECT_COLUMNS} FROM todos WHERE id = ?`)
    .get(id) as unknown as TodoRow | undefined;

  if (!existing) {
    res.status(404).json({ error: "Todo not found" });
    return;
  }

  const data = parsed.data;
  const nextTitle = data.title ?? existing.title;
  const nextDescription = data.description ?? existing.description;
  const nextStatus = data.status ?? existing.status;
  const nextPriority = data.priority ?? existing.priority;
  const nextTags =
    data.tags !== undefined ? JSON.stringify(data.tags) : existing.tags;
  const nextDueLabel = data.dueLabel ?? existing.due_label;
  const nextPinned =
    data.pinned !== undefined ? (data.pinned ? 1 : 0) : existing.pinned ? 1 : 0;
  const nextEstimate =
    data.estimateMin !== undefined ? data.estimateMin : existing.estimate_min;
  const nextReminderTime =
    data.reminderTime !== undefined
      ? data.reminderTime
      : existing.reminder_time ?? null;
  const nextReminderEnabled =
    data.reminderEnabled !== undefined
      ? data.reminderEnabled
      : existing.reminder_enabled === undefined
        ? Boolean(existing.reminder_time)
        : Boolean(existing.reminder_enabled);
  if (nextReminderEnabled && !nextReminderTime) {
    res
      .status(400)
      .json({ error: "Reminder time is required when reminder is enabled" });
    return;
  }
  const nextCompletedDate =
    data.completedDate !== undefined
      ? data.completedDate
      : data.status !== undefined
        ? data.status === "done"
          ? existing.completed_date ?? getLocalTodayIso()
          : null
        : existing.completed_date ?? null;

  try {
    const updated = db
      .prepare(
        `UPDATE todos
         SET title = ?, description = ?, status = ?, priority = ?, tags = ?, due_label = ?, pinned = ?, estimate_min = ?, reminder_time = ?, reminder_enabled = ?, completed_date = ?
         WHERE id = ?
         RETURNING ${SELECT_COLUMNS}`
      )
      .get(
        nextTitle,
        nextDescription,
        nextStatus,
        nextPriority,
        nextTags,
        nextDueLabel,
        nextPinned,
        nextEstimate ?? null,
        nextReminderTime,
        nextReminderEnabled ? 1 : 0,
        nextCompletedDate,
        id
      ) as unknown as TodoRow | undefined;

    if (!updated) {
      res.status(404).json({ error: "Todo not found" });
      return;
    }
    const streaks = computeTemplateStreaks();
    const subtasksMap = loadSubtasksMap(Number(updated.id));
    res.json(
      formatTodo(updated, streaks, subtasksMap.get(Number(updated.id)) ?? [])
    );
  } catch (err) {
    logError("todo_update_failed", err);
    res.status(500).json({ error: "Failed to update todo" });
  }
});

router.delete("/:id", (req, res) => {
  const id = parseTodoId(req.params.id);
  if (id === null) {
    res.status(400).json({ error: "Invalid todo id" });
    return;
  }

  try {
    const result = getDb().prepare("DELETE FROM todos WHERE id = ?").run(id);
    if (result.changes === 0) {
      res.status(404).json({ error: "Todo not found" });
      return;
    }
    res.status(204).end();
  } catch (err) {
    logError("todo_delete_failed", err);
    res.status(500).json({ error: "Failed to delete todo" });
  }
});

// --- Todo Subtasks ---
router.post("/:id/subtasks", (req, res) => {
  const todoId = parseTodoId(req.params.id);
  if (todoId === null) {
    res.status(400).json({ error: "Invalid todo id" });
    return;
  }

  const parsed = createSubtaskSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid step payload",
    });
    return;
  }

  const db = getDb();
  const parent = db
    .prepare("SELECT id FROM todos WHERE id = ?")
    .get(todoId) as { id: number } | undefined;
  if (!parent) {
    res.status(404).json({ error: "Todo not found" });
    return;
  }

  try {
    const orderRow = db
      .prepare(
        "SELECT COALESCE(MAX(sort_order) + 1, 0) AS next_order FROM todo_subtasks WHERE todo_id = ?"
      )
      .get(todoId) as { next_order: number } | undefined;
    const row = db
      .prepare(
        `INSERT INTO todo_subtasks (todo_id, title, sort_order)
         VALUES (?, ?, ?)
         RETURNING ${SUBTASK_COLUMNS}`
      )
      .get(todoId, parsed.data.title, orderRow?.next_order ?? 0) as unknown as
      | TodoSubtaskRow
      | undefined;

    if (!row) {
      res.status(500).json({ error: "Failed to add step" });
      return;
    }
    res.status(201).json(formatSubtask(row));
  } catch (err) {
    logError("todo_subtask_create_failed", err);
    res.status(500).json({ error: "Failed to add step" });
  }
});

router.patch("/:id/subtasks/:subtaskId", (req, res) => {
  const todoId = parseTodoId(req.params.id);
  const subtaskId = parsePositiveIntId(req.params.subtaskId);
  if (todoId === null || subtaskId === null) {
    res.status(400).json({ error: "Invalid subtask id" });
    return;
  }

  const parsed = updateSubtaskSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid step update payload",
    });
    return;
  }

  const db = getDb();
  const existing = db
    .prepare(
      `SELECT ${SUBTASK_COLUMNS} FROM todo_subtasks WHERE id = ? AND todo_id = ?`
    )
    .get(subtaskId, todoId) as unknown as TodoSubtaskRow | undefined;
  if (!existing) {
    res.status(404).json({ error: "Step not found" });
    return;
  }

  const d = parsed.data;
  const nextDone = d.done !== undefined ? d.done : Boolean(existing.done);
  const nextCompletedDate =
    d.completedDate !== undefined
      ? d.completedDate
      : d.done !== undefined
        ? d.done
          ? existing.completed_date ?? getLocalTodayIso()
          : null
        : existing.completed_date ?? null;

  try {
    const updated = db
      .prepare(
        `UPDATE todo_subtasks
         SET title = ?, done = ?, completed_date = ?
         WHERE id = ? AND todo_id = ?
         RETURNING ${SUBTASK_COLUMNS}`
      )
      .get(
        d.title ?? existing.title,
        nextDone ? 1 : 0,
        nextCompletedDate,
        subtaskId,
        todoId
      ) as unknown as TodoSubtaskRow;

    res.json(formatSubtask(updated));
  } catch (err) {
    logError("todo_subtask_update_failed", err);
    res.status(500).json({ error: "Failed to update step" });
  }
});

router.delete("/:id/subtasks/:subtaskId", (req, res) => {
  const todoId = parseTodoId(req.params.id);
  const subtaskId = parsePositiveIntId(req.params.subtaskId);
  if (todoId === null || subtaskId === null) {
    res.status(400).json({ error: "Invalid subtask id" });
    return;
  }

  try {
    const result = getDb()
      .prepare("DELETE FROM todo_subtasks WHERE id = ? AND todo_id = ?")
      .run(subtaskId, todoId);
    if (result.changes === 0) {
      res.status(404).json({ error: "Step not found" });
      return;
    }
    res.status(204).end();
  } catch (err) {
    logError("todo_subtask_delete_failed", err);
    res.status(500).json({ error: "Failed to delete step" });
  }
});

export default router;
