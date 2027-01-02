import { z } from "zod";
import {
  getDb,
  type TodoRow,
  type TodoSettingsRow,
  type TodoSubtaskRow,
  type TodoTemplateRow,
} from "../db.js";

export const todoStatusSchema = z.enum(["todo", "in-progress", "done"]);
export const todoPrioritySchema = z.enum(["high", "medium", "low"]);
export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date");
export const monthKeySchema = z
  .string()
  .regex(/^\d{4}-\d{2}$/, "Invalid month (expected YYYY-MM)");
export const reminderTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Invalid reminder time");
export const daysArraySchema = z
  .array(z.number().int().min(0).max(6))
  .min(1, "Select at least one day")
  .max(7);

export const jiraKeySchema = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase())
  .refine(
    (v) => v === "" || /^[A-Z][A-Z0-9_]*-\d+$/.test(v),
    "Jira key must look like SNOW-142"
  )
  .transform((v) => (v === "" ? null : v));

export const createTodoSchema = z.object({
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
  jiraKey: jiraKeySchema.nullable().optional(),
});

export const updateTodoSchema = z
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
    jiraKey: jiraKeySchema.nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "No fields provided to update",
  });

export const createSubtaskSchema = z.object({
  title: z.string().trim().min(1, "Step title is required").max(200),
});

export const updateSubtaskSchema = z
  .object({
    title: z.string().trim().min(1, "Step title is required").max(200).optional(),
    done: z.boolean().optional(),
    completedDate: isoDateSchema.nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "No fields provided to update",
  });

export const reorderTodosSchema = z.object({
  ids: z.array(z.number().int().positive()).min(1).max(2000),
});

export const templateCreateSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(200),
  description: z.string().max(2000).optional().default(""),
  priority: todoPrioritySchema.optional().default("medium"),
  estimateMin: z.number().int().positive().max(1440).nullable().optional(),
  days: daysArraySchema.optional().default([0, 1, 2, 3, 4, 5, 6]),
  enabled: z.boolean().optional().default(true),
  reminderTime: reminderTimeSchema.nullable().optional(),
  reminderEnabled: z.boolean().optional(),
});

export const templateUpdateSchema = z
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

export const settingsUpdateSchema = z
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

export const syncPayloadSchema = z.object({
  date: isoDateSchema.optional(),
});

export const SELECT_COLUMNS =
  "id, title, description, status, priority, tags, due_label, pinned, position, estimate_min, template_id, template_date, reminder_time, reminder_enabled, completed_date, jira_key, jira_started, jira_status, jira_worklog_id, jira_error, created_at";

export const SUBTASK_COLUMNS =
  "id, todo_id, title, done, completed_date, sort_order, created_at";

export const TEMPLATE_COLUMNS =
  "id, title, description, priority, estimate_min, days_json, enabled, position, reminder_time, reminder_enabled, created_at";

export const SETTINGS_COLUMNS =
  "id, auto_rollover, default_view, week_start, hide_weekends, daily_capacity_min, default_priority, default_estimate_min, notifications_enabled";

const ISO_DATE_SQL_EXPR = `COALESCE(
  CASE WHEN completed_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' THEN completed_date END,
  CASE WHEN due_label GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' THEN due_label END,
  substr(created_at, 1, 10)
)`;

export function parsePositiveIntId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

export function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getWeekday(isoDate: string): number {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(y ?? 2026, (m ?? 1) - 1, d ?? 1).getDay();
}

export function addDaysIso(isoDate: string, delta: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const next = new Date(y ?? 2026, (m ?? 1) - 1, (d ?? 1) + delta);
  const ny = next.getFullYear();
  const nm = String(next.getMonth() + 1).padStart(2, "0");
  const nd = String(next.getDate()).padStart(2, "0");
  return `${ny}-${nm}-${nd}`;
}

export function parseTags(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

export function parseDays(raw: string): number[] {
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

export function normalizeStatus(raw: string): "todo" | "in-progress" | "done" {
  if (raw === "in-progress" || raw === "done") return raw;
  return "todo";
}

export function normalizeJiraStatus(
  raw: string | null | undefined
): "draft" | "pushing" | "pushed" | "failed" {
  if (raw === "pushing" || raw === "pushed" || raw === "failed") return raw;
  return "draft";
}

export function normalizePriority(raw: string): "high" | "medium" | "low" {
  if (raw === "high" || raw === "low") return raw;
  return "medium";
}

export function computeTemplateStreaks(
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

export function formatSubtask(row: TodoSubtaskRow) {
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

export function loadSubtasksMap(todoIds?: number[]) {
  const db = getDb();
  let rows: TodoSubtaskRow[];

  if (todoIds !== undefined) {
    if (todoIds.length === 0) return new Map<number, ReturnType<typeof formatSubtask>[]>();
    const placeholders = todoIds.map(() => "?").join(", ");
    rows = db
      .prepare(
        `SELECT ${SUBTASK_COLUMNS} FROM todo_subtasks WHERE todo_id IN (${placeholders}) ORDER BY todo_id ASC, sort_order ASC, id ASC`
      )
      .all(...todoIds) as unknown as TodoSubtaskRow[];
  } else {
    rows = db
      .prepare(
        `SELECT ${SUBTASK_COLUMNS} FROM todo_subtasks ORDER BY todo_id ASC, sort_order ASC, id ASC`
      )
      .all() as unknown as TodoSubtaskRow[];
  }

  const map = new Map<number, ReturnType<typeof formatSubtask>[]>();
  for (const row of rows) {
    const key = Number(row.todo_id);
    const list = map.get(key) ?? [];
    list.push(formatSubtask(row));
    map.set(key, list);
  }
  return map;
}

export function formatTodo(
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
    jiraKey: row.jira_key ?? null,
    jiraStatus: normalizeJiraStatus(row.jira_status),
    jiraWorklogId: row.jira_worklog_id ?? null,
    jiraError: row.jira_error ?? null,
    subtasks: subtasks ?? [],
    streak: templateId !== null ? streaks?.get(templateId) ?? 0 : 0,
    createdAt: row.created_at,
  };
}

export function formatTemplate(
  row: TodoTemplateRow,
  streaks?: Map<number, number>
) {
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

export function formatSettings(row: TodoSettingsRow) {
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

export function readSettingsRow(): TodoSettingsRow {
  const db = getDb();
  const select = `SELECT ${SETTINGS_COLUMNS} FROM todo_settings WHERE id = 1`;
  let row = db.prepare(select).get() as unknown as TodoSettingsRow | undefined;

  if (!row) {
    db.prepare("INSERT OR IGNORE INTO todo_settings (id) VALUES (1)").run();
    row = db.prepare(select).get() as unknown as TodoSettingsRow;
  }
  return row;
}

export function listOpenTodos() {
  const rows = getDb()
    .prepare(
      `SELECT ${SELECT_COLUMNS} FROM todos WHERE status != 'done' ORDER BY position ASC, id DESC`
    )
    .all() as unknown as TodoRow[];
  const streaks = computeTemplateStreaks();
  const subtasksMap = loadSubtasksMap(rows.map((r) => Number(r.id)));
  return rows.map((row) =>
    formatTodo(row, streaks, subtasksMap.get(Number(row.id)) ?? [])
  );
}

export function listAllTodos() {
  const rows = getDb()
    .prepare(
      `SELECT ${SELECT_COLUMNS} FROM todos ORDER BY position ASC, id DESC`
    )
    .all() as unknown as TodoRow[];
  const streaks = computeTemplateStreaks();
  const subtasksMap = loadSubtasksMap();
  return rows.map((row) =>
    formatTodo(row, streaks, subtasksMap.get(Number(row.id)) ?? [])
  );
}

export interface LogMonthSummary {
  monthKey: string;
  count: number;
}

export function getLogSummary(): {
  totalCount: number;
  months: LogMonthSummary[];
} {
  const db = getDb();
  const doneTaskCounts = db
    .prepare(
      `SELECT substr(${ISO_DATE_SQL_EXPR}, 1, 7) AS month_key, COUNT(*) AS count
       FROM todos
       WHERE status = 'done'
       GROUP BY month_key`
    )
    .all() as Array<{ month_key: string; count: number }>;

  const doneStepCounts = db
    .prepare(
      `SELECT substr(s.completed_date, 1, 7) AS month_key, COUNT(*) AS count
       FROM todo_subtasks s
       INNER JOIN todos t ON t.id = s.todo_id
       WHERE t.status != 'done'
         AND s.done = 1
         AND s.completed_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
       GROUP BY month_key`
    )
    .all() as Array<{ month_key: string; count: number }>;

  const countsByMonth = new Map<string, number>();
  for (const row of doneTaskCounts) {
    if (!row.month_key || !/^\d{4}-\d{2}$/.test(row.month_key)) continue;
    countsByMonth.set(
      row.month_key,
      (countsByMonth.get(row.month_key) ?? 0) + Number(row.count)
    );
  }
  for (const row of doneStepCounts) {
    if (!row.month_key || !/^\d{4}-\d{2}$/.test(row.month_key)) continue;
    countsByMonth.set(
      row.month_key,
      (countsByMonth.get(row.month_key) ?? 0) + Number(row.count)
    );
  }

  const months = Array.from(countsByMonth.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([monthKey, count]) => ({ monthKey, count }));

  const totalCount = months.reduce((sum, item) => sum + item.count, 0);
  return { totalCount, months };
}

export function listLogMonth(monthKey: string) {
  const db = getDb();
  const pattern = `${monthKey}-%`;
  const taskRows = db
    .prepare(
      `SELECT ${SELECT_COLUMNS}
       FROM todos
       WHERE status = 'done'
         AND ${ISO_DATE_SQL_EXPR} LIKE ?
       ORDER BY position ASC, id DESC`
    )
    .all(pattern) as unknown as TodoRow[];

  const streaks = computeTemplateStreaks();
  const subtasksMap = loadSubtasksMap(taskRows.map((r) => Number(r.id)));
  const tasks = taskRows.map((row) =>
    formatTodo(row, streaks, subtasksMap.get(Number(row.id)) ?? [])
  );

  const stepRows = db
    .prepare(
      `SELECT s.id AS step_id,
              s.title AS step_title,
              s.completed_date AS completed_date,
              t.id AS parent_task_id,
              t.title AS parent_title,
              t.due_label AS parent_due_label
       FROM todo_subtasks s
       INNER JOIN todos t ON t.id = s.todo_id
       WHERE t.status != 'done'
         AND s.done = 1
         AND s.completed_date LIKE ?
       ORDER BY s.completed_date DESC, s.sort_order ASC, s.id ASC`
    )
    .all(pattern) as Array<{
    step_id: number;
    step_title: string;
    completed_date: string;
    parent_task_id: number;
    parent_title: string;
    parent_due_label: string;
  }>;

  const steps = stepRows.map((row) => ({
    stepId: Number(row.step_id),
    stepTitle: row.step_title,
    completedDate: row.completed_date,
    parentTaskId: Number(row.parent_task_id),
    parentTitle: row.parent_title,
    parentIsLater: row.parent_due_label.trim().toLowerCase() === "later",
  }));

  return { monthKey, tasks, steps };
}
