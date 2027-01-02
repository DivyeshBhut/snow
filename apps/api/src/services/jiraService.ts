import { decryptSecret, encryptSecret } from "../crypto.js";
import {
  getDb,
  type JiraIssueRow,
  type JiraSettingsRow,
  type TodoRow,
  type WorklogStatus,
} from "../db.js";
import type { FetchLike } from "./fixturesFetch.js";
import { normalizeJiraStatus } from "./todoService.js";

export interface JiraConfig {
  baseUrl: string;
  email: string;
  apiToken: string;
}

export interface JiraSettingsPublic {
  baseUrl: string;
  email: string;
  hasToken: boolean;
  updatedAt: string;
}

export interface FormattedWorklog {
  id: number;
  issueKey: string;
  taskTitle: string;
  workDate: string;
  started: string;
  seconds: number;
  comment: string;
  status: WorklogStatus;
  jiraWorklogId: string | null;
  error: string | null;
  createdAt: string;
}

export interface JiraTestResult {
  ok: boolean;
  status: number;
  displayName?: string;
  emailAddress?: string;
  error?: string;
}

export interface PushWorklogResultItem {
  id: number;
  status: WorklogStatus;
  jiraWorklogId: string | null;
  error: string | null;
  deduplicated?: boolean;
}

export interface PushWorklogsResult {
  results: PushWorklogResultItem[];
  stoppedEarly: boolean;
  authError?: string;
}

export const DONE_DATE_SQL_EXPR = `COALESCE(
  CASE WHEN completed_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' THEN completed_date END,
  CASE WHEN due_label GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' THEN due_label END,
  substr(created_at, 1, 10)
)`;

export function formatTaskAsWorklog(
  row: TodoRow & { effective_date?: string }
): FormattedWorklog {
  const workDate =
    row.effective_date ||
    row.completed_date ||
    row.created_at.slice(0, 10);
  const seconds = row.estimate_min && row.estimate_min > 0 ? row.estimate_min * 60 : 0;
  return {
    id: row.id,
    issueKey: (row.jira_key ?? "").trim(),
    taskTitle: row.title,
    workDate,
    started: row.jira_started || formatJiraStarted(workDate),
    seconds,
    comment: row.description.trim() || row.title,
    status: normalizeJiraStatus(row.jira_status),
    jiraWorklogId: row.jira_worklog_id ?? null,
    error: row.jira_error ?? null,
    createdAt: row.created_at,
  };
}

export function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const parsed = new URL(trimmed);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Jira URL must start with https:// or http://");
  }
  return parsed.toString().replace(/\/+$/, "");
}

/**
 * Generates Jira's required ISO timestamp with numeric timezone offset,
 * e.g. `2027-01-02T11:38:00.000+0530` (never trailing `Z`).
 */
export function formatJiraStarted(
  workDate: string,
  clockDate: Date = new Date(),
  tzOffsetMinutes: number = -clockDate.getTimezoneOffset()
): string {
  const hh = String(clockDate.getHours()).padStart(2, "0");
  const mm = String(clockDate.getMinutes()).padStart(2, "0");
  const sign = tzOffsetMinutes >= 0 ? "+" : "-";
  const abs = Math.abs(tzOffsetMinutes);
  const offH = String(Math.floor(abs / 60)).padStart(2, "0");
  const offM = String(abs % 60).padStart(2, "0");
  return `${workDate}T${hh}:${mm}:00.000${sign}${offH}${offM}`;
}

export function buildJiraHeaders(email: string, apiToken: string): Record<string, string> {
  const basic = Buffer.from(`${email}:${apiToken}`, "utf8").toString("base64");
  return {
    Authorization: `Basic ${basic}`,
    Accept: "application/json",
    "Content-Type": "application/json",
    "X-Atlassian-Token": "no-check",
    "User-Agent": "snow-app",
  };
}

export function getJiraSettingsPublic(): JiraSettingsPublic {
  const row = getDb()
    .prepare(
      "SELECT id, base_url, email, api_token_enc, updated_at FROM jira_settings WHERE id = 1"
    )
    .get() as unknown as JiraSettingsRow | undefined;

  if (!row) {
    return {
      baseUrl: "",
      email: "",
      hasToken: false,
      updatedAt: "",
    };
  }
  return {
    baseUrl: row.base_url,
    email: row.email,
    hasToken: Boolean(row.api_token_enc),
    updatedAt: row.updated_at,
  };
}

export function getJiraConfigDecrypted(): JiraConfig | null {
  const row = getDb()
    .prepare(
      "SELECT id, base_url, email, api_token_enc, updated_at FROM jira_settings WHERE id = 1"
    )
    .get() as unknown as JiraSettingsRow | undefined;

  if (!row || !row.base_url || !row.email || !row.api_token_enc) {
    return null;
  }
  const apiToken = decryptSecret(row.api_token_enc);
  if (!apiToken) return null;
  return {
    baseUrl: row.base_url,
    email: row.email,
    apiToken,
  };
}

export function saveJiraSettings(input: {
  baseUrl: string;
  email: string;
  apiToken?: string;
  clearToken?: boolean;
}): JiraSettingsPublic {
  const normalizedUrl = input.baseUrl ? normalizeBaseUrl(input.baseUrl) : "";
  const email = input.email.trim();
  const db = getDb();
  const existing = db
    .prepare("SELECT api_token_enc FROM jira_settings WHERE id = 1")
    .get() as { api_token_enc: string } | undefined;

  let nextEnc = existing?.api_token_enc ?? "";
  if (input.clearToken) {
    nextEnc = "";
  } else if (typeof input.apiToken === "string" && input.apiToken.trim().length > 0) {
    nextEnc = encryptSecret(input.apiToken.trim());
  }

  db.prepare(
    `INSERT INTO jira_settings (id, base_url, email, api_token_enc, updated_at)
     VALUES (1, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
     ON CONFLICT(id) DO UPDATE SET
       base_url = excluded.base_url,
       email = excluded.email,
       api_token_enc = excluded.api_token_enc,
       updated_at = excluded.updated_at`
  ).run(normalizedUrl, email, nextEnc);

  return getJiraSettingsPublic();
}

export function extractJiraErrorMessage(status: number, bodyText: string): string {
  const trimmed = bodyText.trim();
  if (trimmed) {
    try {
      const parsed = JSON.parse(trimmed) as {
        errorMessages?: unknown;
        errors?: Record<string, unknown>;
        message?: unknown;
      };
      if (Array.isArray(parsed.errorMessages) && parsed.errorMessages.length > 0) {
        const msg = parsed.errorMessages.filter((v) => typeof v === "string").join("; ");
        if (msg) return `${status}: ${msg}`;
      }
      if (parsed.errors && typeof parsed.errors === "object") {
        const parts = Object.entries(parsed.errors)
          .filter(([, v]) => typeof v === "string")
          .map(([k, v]) => `${k}: ${String(v)}`);
        if (parts.length > 0) return `${status}: ${parts.join("; ")}`;
      }
      if (typeof parsed.message === "string" && parsed.message.trim()) {
        return `${status}: ${parsed.message.trim()}`;
      }
    } catch {
      // Fall through to plain text slice
    }
    return `${status}: ${trimmed.slice(0, 220)}`;
  }
  if (status === 401) return "401: Invalid Jira email or API token";
  if (status === 403) return "403: Access denied by Jira (check permissions or token)";
  if (status === 404) return "404: Issue or endpoint not found in Jira";
  return `Jira returned HTTP ${status}`;
}

export async function testJiraConnection(
  config: JiraConfig,
  fetcher: FetchLike = fetch
): Promise<JiraTestResult> {
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const url = `${baseUrl}/rest/api/2/myself`;
  try {
    const res = await fetcher(url, {
      method: "GET",
      headers: buildJiraHeaders(config.email, config.apiToken),
    });
    const text = await res.text();
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: extractJiraErrorMessage(res.status, text),
      };
    }
    try {
      const data = JSON.parse(text) as {
        displayName?: string;
        emailAddress?: string;
      };
      return {
        ok: true,
        status: res.status,
        displayName: data.displayName,
        emailAddress: data.emailAddress,
      };
    } catch {
      return { ok: true, status: res.status };
    }
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : "Could not reach Jira server",
    };
  }
}

interface JiraWorklogItem {
  id?: string | number;
  started?: string;
  timeSpentSeconds?: number;
  comment?: string;
}

function normalizeStartedMinute(started: string): string {
  return started.slice(0, 16);
}

export function findMatchingWorklogId(
  items: JiraWorklogItem[],
  target: { started: string; seconds: number; comment: string }
): string | null {
  const targetPrefix = normalizeStartedMinute(target.started);
  const targetComment = target.comment.trim();
  for (const item of items) {
    if (item.id === undefined || item.id === null) continue;
    const sameSeconds = Number(item.timeSpentSeconds) === target.seconds;
    const sameStarted =
      typeof item.started === "string" &&
      normalizeStartedMinute(item.started) === targetPrefix;
    const itemComment = typeof item.comment === "string" ? item.comment.trim() : "";
    if (sameSeconds && sameStarted && itemComment === targetComment) {
      return String(item.id);
    }
  }
  return null;
}

async function lookupExistingWorklogId(
  config: JiraConfig,
  issueKey: string,
  target: { started: string; seconds: number; comment: string },
  fetcher: FetchLike
): Promise<string | null> {
  const url = `${config.baseUrl}/rest/api/2/issue/${encodeURIComponent(issueKey)}/worklog`;
  try {
    const res = await fetcher(url, {
      method: "GET",
      headers: buildJiraHeaders(config.email, config.apiToken),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { worklogs?: JiraWorklogItem[] };
    if (!Array.isArray(data.worklogs)) return null;
    return findMatchingWorklogId(data.worklogs, target);
  } catch {
    return null;
  }
}

export async function pushWorklogsSequentially(
  ids: number[],
  fetcher: FetchLike = fetch
): Promise<PushWorklogsResult> {
  const config = getJiraConfigDecrypted();
  if (!config) {
    throw new Error("Jira is not configured. Add URL, email, and API token in Settings.");
  }

  const db = getDb();
  const selectRow = db.prepare(
    `SELECT *, ${DONE_DATE_SQL_EXPR} AS effective_date FROM todos WHERE id = ?`
  );
  const markPushing = db.prepare(
    "UPDATE todos SET jira_status = 'pushing', jira_started = ?, jira_error = NULL WHERE id = ?"
  );
  const markPushed = db.prepare(
    "UPDATE todos SET jira_status = 'pushed', jira_worklog_id = ?, jira_error = NULL WHERE id = ?"
  );
  const markFailed = db.prepare(
    "UPDATE todos SET jira_status = 'failed', jira_error = ? WHERE id = ?"
  );

  const results: PushWorklogResultItem[] = [];
  let stoppedEarly = false;
  let authError: string | undefined;

  for (const id of ids) {
    const row = selectRow.get(id) as unknown as
      | (TodoRow & { effective_date: string })
      | undefined;
    if (!row || row.status !== "done" || row.jira_status === "pushed") continue;

    const issueKey = (row.jira_key ?? "").trim().toUpperCase();
    const seconds = row.estimate_min && row.estimate_min > 0 ? row.estimate_min * 60 : 0;
    if (!issueKey || !/^[A-Z][A-Z0-9_]*-\d+$/.test(issueKey)) {
      const msg = "Add a Jira key (like SNOW-142) before pushing.";
      markFailed.run(msg, id);
      results.push({ id, status: "failed", jiraWorklogId: null, error: msg });
      continue;
    }
    if (seconds < 60) {
      const msg = "Add time spent (like 1h 30m) before pushing.";
      markFailed.run(msg, id);
      results.push({ id, status: "failed", jiraWorklogId: null, error: msg });
      continue;
    }

    const started = row.jira_started || formatJiraStarted(row.effective_date);
    const comment = row.description.trim() || row.title;
    markPushing.run(started, id);

    const url = `${config.baseUrl}/rest/api/2/issue/${encodeURIComponent(issueKey)}/worklog`;
    const payload = {
      started,
      timeSpentSeconds: seconds,
      comment,
    };

    try {
      const res = await fetcher(url, {
        method: "POST",
        headers: buildJiraHeaders(config.email, config.apiToken),
        body: JSON.stringify(payload),
      });
      const text = await res.text();

      if (res.status === 201 || res.status === 200) {
        let jiraId = "";
        try {
          const created = JSON.parse(text) as { id?: string | number };
          if (created.id !== undefined && created.id !== null) {
            jiraId = String(created.id);
          }
        } catch {
          // Accept 201 even if body is empty
        }
        markPushed.run(jiraId || null, id);
        results.push({
          id,
          status: "pushed",
          jiraWorklogId: jiraId || null,
          error: null,
        });
        continue;
      }

      const errorMessage = extractJiraErrorMessage(res.status, text);

      if (res.status === 401 || res.status === 403) {
        markFailed.run(errorMessage, id);
        results.push({
          id,
          status: "failed",
          jiraWorklogId: null,
          error: errorMessage,
        });
        stoppedEarly = true;
        authError = errorMessage;
        break;
      }

      // 5xx: check if Jira actually recorded the worklog before failing
      if (res.status >= 500) {
        const matchedId = await lookupExistingWorklogId(
          config,
          issueKey,
          { started, seconds, comment },
          fetcher
        );
        if (matchedId) {
          markPushed.run(matchedId, id);
          results.push({
            id,
            status: "pushed",
            jiraWorklogId: matchedId,
            error: null,
            deduplicated: true,
          });
          continue;
        }
      }

      markFailed.run(errorMessage, id);
      results.push({
        id,
        status: "failed",
        jiraWorklogId: null,
        error: errorMessage,
      });
    } catch (err) {
      const matchedId = await lookupExistingWorklogId(
        config,
        issueKey,
        { started, seconds, comment },
        fetcher
      );
      if (matchedId) {
        markPushed.run(matchedId, id);
        results.push({
          id,
          status: "pushed",
          jiraWorklogId: matchedId,
          error: null,
          deduplicated: true,
        });
        continue;
      }
      const message =
        err instanceof Error
          ? `Network error: ${err.message}`
          : "Network error while pushing to Jira";
      markFailed.run(message, id);
      results.push({
        id,
        status: "failed",
        jiraWorklogId: null,
        error: message,
      });
    }
  }

  return { results, stoppedEarly, authError };
}

export interface FormattedJiraIssue {
  key: string;
  summary: string;
  statusName: string;
  source: "jira" | "custom";
  pinned: boolean;
  parentKey: string | null;
  parentSummary: string | null;
  issueType: string | null;
  updatedAt: string;
}

function formatJiraIssue(row: JiraIssueRow): FormattedJiraIssue {
  return {
    key: row.key,
    summary: row.summary,
    statusName: row.status_name,
    source: row.source === "custom" ? "custom" : "jira",
    pinned: Boolean(row.pinned),
    parentKey: row.parent_key ?? null,
    parentSummary: row.parent_summary ?? null,
    issueType: row.issue_type ?? null,
    updatedAt: row.updated_at,
  };
}

export function listJiraIssues(): FormattedJiraIssue[] {
  const rows = getDb()
    .prepare(
      `SELECT key, summary, status_name, source, pinned, parent_key, parent_summary, issue_type, updated_at
       FROM jira_issues
       ORDER BY pinned DESC, CASE WHEN source = 'custom' THEN 0 ELSE 1 END ASC, updated_at DESC, key ASC`
    )
    .all() as unknown as JiraIssueRow[];
  return rows.map(formatJiraIssue);
}

export function upsertCustomJiraIssue(input: {
  key: string;
  summary?: string;
  pinned?: boolean;
}): FormattedJiraIssue {
  const key = input.key.trim().toUpperCase();
  const summary = (input.summary ?? "").trim();
  const pinned = input.pinned === undefined ? 1 : input.pinned ? 1 : 0;

  const row = getDb()
    .prepare(
      `INSERT INTO jira_issues (key, summary, status_name, source, pinned, updated_at)
       VALUES (?, ?, '', 'custom', ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
       ON CONFLICT(key) DO UPDATE SET
         summary = CASE WHEN excluded.summary != '' THEN excluded.summary ELSE jira_issues.summary END,
         pinned = excluded.pinned,
         updated_at = excluded.updated_at
       RETURNING key, summary, status_name, source, pinned, updated_at`
    )
    .get(key, summary, pinned) as unknown as JiraIssueRow;

  return formatJiraIssue(row);
}

export function toggleJiraIssuePin(key: string, pinned: boolean): FormattedJiraIssue | null {
  const row = getDb()
    .prepare(
      `UPDATE jira_issues SET pinned = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE key = ?
       RETURNING key, summary, status_name, source, pinned, updated_at`
    )
    .get(pinned ? 1 : 0, key.trim().toUpperCase()) as unknown as JiraIssueRow | undefined;
  return row ? formatJiraIssue(row) : null;
}

export function deleteJiraIssue(key: string): boolean {
  const res = getDb()
    .prepare("DELETE FROM jira_issues WHERE key = ?")
    .run(key.trim().toUpperCase());
  return res.changes > 0;
}

export async function syncAssignedJiraIssues(
  fetcher: FetchLike = fetch
): Promise<{ syncedCount: number; issues: FormattedJiraIssue[] }> {
  const config = getJiraConfigDecrypted();
  if (!config) {
    throw new Error("Jira is not configured. Add URL, email, and API token in Settings.");
  }

  const jql = encodeURIComponent(
    "assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC"
  );
  const url = `${config.baseUrl}/rest/api/2/search?jql=${jql}&maxResults=50&fields=summary,status,issuetype,parent`;

  const res = await fetcher(url, {
    method: "GET",
    headers: buildJiraHeaders(config.email, config.apiToken),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(extractJiraErrorMessage(res.status, text));
  }

  const data = JSON.parse(text) as {
    issues?: Array<{
      key?: string;
      fields?: {
        summary?: string;
        status?: { name?: string };
        issuetype?: { name?: string };
        parent?: { key?: string; fields?: { summary?: string } };
      };
    }>;
  };
  const items = Array.isArray(data.issues) ? data.issues : [];

  const db = getDb();
  const upsert = db.prepare(
    `INSERT INTO jira_issues (key, summary, status_name, source, pinned, parent_key, parent_summary, issue_type, updated_at)
     VALUES (?, ?, ?, 'jira', 0, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
     ON CONFLICT(key) DO UPDATE SET
       summary = excluded.summary,
       status_name = excluded.status_name,
       parent_key = excluded.parent_key,
       parent_summary = excluded.parent_summary,
       issue_type = excluded.issue_type,
       updated_at = excluded.updated_at`
  );

  let syncedCount = 0;
  for (const item of items) {
    const key = typeof item.key === "string" ? item.key.trim().toUpperCase() : "";
    if (!key) continue;
    const summary = typeof item.fields?.summary === "string" ? item.fields.summary.trim() : "";
    const statusName =
      typeof item.fields?.status?.name === "string" ? item.fields.status.name.trim() : "";
    const issueType =
      typeof item.fields?.issuetype?.name === "string" ? item.fields.issuetype.name.trim() : null;
    const parentKey =
      typeof item.fields?.parent?.key === "string"
        ? item.fields.parent.key.trim().toUpperCase()
        : null;
    const parentSummary =
      typeof item.fields?.parent?.fields?.summary === "string"
        ? item.fields.parent.fields.summary.trim()
        : null;
    upsert.run(key, summary, statusName, parentKey, parentSummary, issueType);
    syncedCount += 1;
  }

  return { syncedCount, issues: listJiraIssues() };
}
