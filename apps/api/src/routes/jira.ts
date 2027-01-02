import { Router } from "express";
import { z } from "zod";
import { logError } from "../logger.js";
import type { FetchLike } from "../services/fixturesFetch.js";
import {
  deleteJiraIssue,
  getJiraConfigDecrypted,
  getJiraSettingsPublic,
  listJiraIssues,
  normalizeBaseUrl,
  saveJiraSettings,
  syncAssignedJiraIssues,
  testJiraConnection,
  toggleJiraIssuePin,
  upsertCustomJiraIssue,
} from "../services/jiraService.js";

const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/;

const customIssueSchema = z.object({
  key: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => ISSUE_KEY_RE.test(v), "Jira key must look like SNOW-142"),
  summary: z.string().trim().max(240).optional().default(""),
  pinned: z.boolean().optional().default(true),
});

const pinIssueSchema = z.object({
  pinned: z.boolean(),
});

const jiraSettingsInputSchema = z.object({
  baseUrl: z.string().trim().max(500),
  email: z.string().trim().max(254),
  apiToken: z.string().max(1000).optional(),
  clearToken: z.boolean().optional(),
});

const jiraTestInputSchema = z
  .object({
    baseUrl: z.string().trim().max(500).optional(),
    email: z.string().trim().max(254).optional(),
    apiToken: z.string().max(1000).optional(),
  })
  .optional();

export function createJiraRouter(fetcher?: FetchLike) {
  const router = Router();

  router.get("/settings", (_req, res) => {
    try {
      res.json(getJiraSettingsPublic());
    } catch (err) {
      logError("jira_settings_get_failed", err);
      res.status(500).json({ error: "Failed to load Jira settings" });
    }
  });

  router.put("/settings", (req, res) => {
    const parsed = jiraSettingsInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Invalid Jira settings",
      });
      return;
    }

    try {
      if (parsed.data.baseUrl) {
        normalizeBaseUrl(parsed.data.baseUrl);
      }
      const saved = saveJiraSettings(parsed.data);
      res.json(saved);
    } catch (err) {
      if (err instanceof Error && /URL/i.test(err.message)) {
        res.status(400).json({ error: err.message });
        return;
      }
      logError("jira_settings_save_failed", err);
      res.status(500).json({ error: "Failed to save Jira settings" });
    }
  });

  router.post("/test", async (req, res) => {
    const parsed = jiraTestInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid test payload" });
      return;
    }

    try {
      const saved = getJiraConfigDecrypted();
      const baseUrl = parsed.data?.baseUrl?.trim() || saved?.baseUrl || "";
      const email = parsed.data?.email?.trim() || saved?.email || "";
      const apiToken = parsed.data?.apiToken?.trim() || saved?.apiToken || "";

      if (!baseUrl || !email || !apiToken) {
        res.status(400).json({
          error: "Enter Jira URL, email, and API token to test connection.",
        });
        return;
      }

      const result = await testJiraConnection(
        { baseUrl, email, apiToken },
        fetcher
      );
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err) {
      if (err instanceof Error && /URL/i.test(err.message)) {
        res.status(400).json({ error: err.message });
        return;
      }
      logError("jira_test_failed", err);
      res.status(500).json({ error: "Failed to test Jira connection" });
    }
  });

  router.get("/issues", (_req, res) => {
    try {
      res.json(listJiraIssues());
    } catch (err) {
      logError("jira_issues_list_failed", err);
      res.status(500).json({ error: "Failed to load Jira issues" });
    }
  });

  router.post("/issues/sync", async (_req, res) => {
    try {
      const outcome = await syncAssignedJiraIssues(fetcher);
      res.json(outcome);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to sync Jira issues";
      if (/not configured/i.test(message)) {
        res.status(400).json({ error: message });
        return;
      }
      logError("jira_issues_sync_failed", err);
      res.status(502).json({ error: message });
    }
  });

  router.post("/issues", (req, res) => {
    const parsed = customIssueSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Invalid Jira key",
      });
      return;
    }
    try {
      const saved = upsertCustomJiraIssue(parsed.data);
      res.status(201).json(saved);
    } catch (err) {
      logError("jira_issue_create_failed", err);
      res.status(500).json({ error: "Failed to save Jira key" });
    }
  });

  router.patch("/issues/:key", (req, res) => {
    const parsed = pinIssueSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid pin payload" });
      return;
    }
    try {
      const updated = toggleJiraIssuePin(req.params.key ?? "", parsed.data.pinned);
      if (!updated) {
        res.status(404).json({ error: "Jira issue not found" });
        return;
      }
      res.json(updated);
    } catch (err) {
      logError("jira_issue_pin_failed", err);
      res.status(500).json({ error: "Failed to update Jira issue" });
    }
  });

  router.delete("/issues/:key", (req, res) => {
    try {
      const deleted = deleteJiraIssue(req.params.key ?? "");
      if (!deleted) {
        res.status(404).json({ error: "Jira issue not found" });
        return;
      }
      res.status(204).send();
    } catch (err) {
      logError("jira_issue_delete_failed", err);
      res.status(500).json({ error: "Failed to delete Jira issue" });
    }
  });

  return router;
}

export default createJiraRouter;
