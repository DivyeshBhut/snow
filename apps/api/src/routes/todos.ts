import { Router } from "express";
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
import {
  computeTemplateStreaks,
  createSubtaskSchema,
  createTodoSchema,
  formatSettings,
  formatSubtask,
  formatTemplate,
  formatTodo,
  getLocalTodayIso,
  getLogSummary,
  getWeekday,
  listAllTodos,
  listLogMonth,
  listOpenTodos,
  loadSubtasksMap,
  monthKeySchema,
  normalizePriority,
  parseDays,
  parsePositiveIntId,
  readSettingsRow,
  reorderTodosSchema,
  SELECT_COLUMNS,
  settingsUpdateSchema,
  SUBTASK_COLUMNS,
  syncPayloadSchema,
  TEMPLATE_COLUMNS,
  templateCreateSchema,
  templateUpdateSchema,
  updateSubtaskSchema,
  updateTodoSchema,
} from "../services/todoService.js";

const router = Router();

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

// --- Lazy Logbook endpoints ---
router.get("/log/summary", (_req, res) => {
  try {
    res.json(getLogSummary());
  } catch (err) {
    logError("todos_log_summary_failed", err);
    res.status(500).json({ error: "Failed to load logbook summary" });
  }
});

router.get("/log", (req, res) => {
  const rawMonth = typeof req.query.month === "string" ? req.query.month : "";
  const parsed = monthKeySchema.safeParse(rawMonth);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid month parameter (expected YYYY-MM)" });
    return;
  }

  try {
    res.json(listLogMonth(parsed.data));
  } catch (err) {
    logError("todos_log_month_failed", err);
    res.status(500).json({ error: "Failed to load logbook month" });
  }
});

// --- Todos CRUD ---
router.get("/", (req, res) => {
  try {
    if (req.query.scope === "open") {
      res.json(listOpenTodos());
      return;
    }
    res.json(listAllTodos());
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
    jiraKey,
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
        `INSERT INTO todos (title, description, status, priority, tags, due_label, pinned, estimate_min, reminder_time, reminder_enabled, completed_date, jira_key)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
        nextCompletedDate,
        jiraKey ?? null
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

  const nextJiraKey =
    data.jiraKey !== undefined ? data.jiraKey : existing.jira_key ?? null;

  try {
    const updated = db
      .prepare(
        `UPDATE todos
         SET title = ?, description = ?, status = ?, priority = ?, tags = ?, due_label = ?, pinned = ?, estimate_min = ?, reminder_time = ?, reminder_enabled = ?, completed_date = ?, jira_key = ?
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
        nextJiraKey,
        id
      ) as unknown as TodoRow | undefined;

    if (!updated) {
      res.status(404).json({ error: "Todo not found" });
      return;
    }
    const streaks = computeTemplateStreaks();
    const subtasksMap = loadSubtasksMap([Number(updated.id)]);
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
