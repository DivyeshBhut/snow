import { Router } from "express";
import { z } from "zod";
import { getDb, type TodoRow } from "../db.js";
import { parseTodoId } from "../ids.js";
import { logError } from "../logger.js";
import type { FetchLike } from "../services/fixturesFetch.js";
import {
  DONE_DATE_SQL_EXPR,
  formatJiraStarted,
  formatTaskAsWorklog,
  pushWorklogsSequentially,
} from "../services/jiraService.js";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;
const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/;

const worklogUpdateSchema = z.object({
  issueKey: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => v === "" || ISSUE_KEY_RE.test(v), "Issue key must look like SNOW-142"),
  workDate: z.string().regex(ISO_DATE_RE, "Date must be YYYY-MM-DD").optional(),
  seconds: z
    .number()
    .int()
    .min(0, "Duration cannot be negative")
    .max(24 * 3600, "Duration cannot exceed 24 hours"),
  comment: z.string().trim().max(2000).optional(),
});

const pushInputSchema = z.object({
  ids: z.array(z.number().int().positive()).min(1).max(100),
});

export function createWorklogsRouter(fetcher?: FetchLike) {
  const router = Router();

  router.get("/", (req, res) => {
    const date = typeof req.query.date === "string" ? req.query.date.trim() : "";

    try {
      let rows: Array<TodoRow & { effective_date: string }>;
      if (date) {
        if (!ISO_DATE_RE.test(date)) {
          res.status(400).json({ error: "Invalid date format (expected YYYY-MM-DD)" });
          return;
        }
        rows = getDb()
          .prepare(
            `SELECT *, ${DONE_DATE_SQL_EXPR} AS effective_date
             FROM todos
             WHERE status = 'done' AND ${DONE_DATE_SQL_EXPR} = ?
             ORDER BY position ASC, id ASC`
          )
          .all(date) as unknown as Array<TodoRow & { effective_date: string }>;
      } else {
        rows = getDb()
          .prepare(
            `SELECT *, ${DONE_DATE_SQL_EXPR} AS effective_date
             FROM todos
             WHERE status = 'done'
             ORDER BY effective_date DESC, id ASC
             LIMIT 200`
          )
          .all() as unknown as Array<TodoRow & { effective_date: string }>;
      }
      res.json(rows.map(formatTaskAsWorklog));
    } catch (err) {
      logError("worklogs_list_failed", err);
      res.status(500).json({ error: "Failed to load worklogs" });
    }
  });

  router.get("/summary", (req, res) => {
    const month = typeof req.query.month === "string" ? req.query.month.trim() : "";
    if (!MONTH_RE.test(month)) {
      res.status(400).json({ error: "Invalid month format (expected YYYY-MM)" });
      return;
    }

    try {
      const rows = getDb()
        .prepare(
          `SELECT
             ${DONE_DATE_SQL_EXPR} AS work_date,
             SUM(COALESCE(estimate_min, 0) * 60) AS total_seconds,
             COUNT(*) AS count,
             MAX(CASE WHEN jira_status = 'draft' OR jira_status IS NULL THEN 1 ELSE 0 END) AS has_draft,
             MAX(CASE WHEN jira_status = 'failed' THEN 1 ELSE 0 END) AS has_failed
           FROM todos
           WHERE status = 'done' AND substr(${DONE_DATE_SQL_EXPR}, 1, 7) = ?
           GROUP BY work_date
           ORDER BY work_date ASC`
        )
        .all(month) as Array<{
        work_date: string;
        total_seconds: number;
        count: number;
        has_draft: number;
        has_failed: number;
      }>;

      res.json(
        rows.map((r) => ({
          workDate: r.work_date,
          totalSeconds: Number(r.total_seconds ?? 0),
          count: Number(r.count ?? 0),
          hasDraft: Boolean(r.has_draft),
          hasFailed: Boolean(r.has_failed),
        }))
      );
    } catch (err) {
      logError("worklogs_summary_failed", err);
      res.status(500).json({ error: "Failed to load worklog summary" });
    }
  });

  router.put("/:id", (req, res) => {
    const id = parseTodoId(req.params.id);
    if (!id) {
      res.status(400).json({ error: "Invalid worklog ID" });
      return;
    }

    const parsed = worklogUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Invalid worklog payload",
      });
      return;
    }

    try {
      const db = getDb();
      const existing = db
        .prepare(
          `SELECT *, ${DONE_DATE_SQL_EXPR} AS effective_date FROM todos WHERE id = ?`
        )
        .get(id) as unknown as (TodoRow & { effective_date: string }) | undefined;

      if (!existing || existing.status !== "done") {
        res.status(404).json({ error: "Completed task not found" });
        return;
      }
      if (existing.jira_status === "pushed") {
        res.status(409).json({ error: "Pushed worklogs cannot be edited" });
        return;
      }

      const nextJiraKey = parsed.data.issueKey ? parsed.data.issueKey : null;
      const nextDate = parsed.data.workDate ?? existing.effective_date;
      const nextEstimateMin =
        parsed.data.seconds > 0 ? Math.max(1, Math.round(parsed.data.seconds / 60)) : null;
      const nextDescription =
        parsed.data.comment !== undefined ? parsed.data.comment : existing.description;
      const nextStarted =
        nextDate !== existing.effective_date
          ? formatJiraStarted(nextDate)
          : existing.jira_started ?? formatJiraStarted(nextDate);

      const updated = db
        .prepare(
          `UPDATE todos
           SET jira_key = ?, completed_date = ?, estimate_min = ?, description = ?,
               jira_started = ?, jira_status = 'draft', jira_error = NULL
           WHERE id = ?
           RETURNING *, ${DONE_DATE_SQL_EXPR} AS effective_date`
        )
        .get(
          nextJiraKey,
          nextDate,
          nextEstimateMin,
          nextDescription,
          nextStarted,
          id
        ) as unknown as (TodoRow & { effective_date: string }) | undefined;

      if (!updated) {
        res.status(500).json({ error: "Failed to update worklog" });
        return;
      }
      res.json(formatTaskAsWorklog(updated));
    } catch (err) {
      logError("worklog_update_failed", err, { taskId: id });
      res.status(500).json({ error: "Failed to update worklog" });
    }
  });

  router.post("/push", async (req, res) => {
    const parsed = pushInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Select at least one worklog to push",
      });
      return;
    }

    try {
      const uniqueIds = [...new Set(parsed.data.ids)];
      const outcome = await pushWorklogsSequentially(uniqueIds, fetcher);
      res.json(outcome);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to push worklogs";
      if (/not configured/i.test(message)) {
        res.status(400).json({ error: message });
        return;
      }
      logError("worklogs_push_failed", err);
      res.status(500).json({ error: message });
    }
  });

  return router;
}

export default createWorklogsRouter;
