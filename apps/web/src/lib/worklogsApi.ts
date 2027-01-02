import { z } from "zod";
import { apiFetch, readApiErrorMessage, requestJson, requestVoid } from "@/lib/http";

export const jiraSettingsSchema = z.object({
  baseUrl: z.string(),
  email: z.string(),
  hasToken: z.boolean(),
  updatedAt: z.string(),
});

export type JiraSettings = z.infer<typeof jiraSettingsSchema>;

export const jiraTestResultSchema = z.object({
  ok: z.boolean(),
  status: z.number(),
  displayName: z.string().optional(),
  emailAddress: z.string().optional(),
  error: z.string().optional(),
});

export type JiraTestResult = z.infer<typeof jiraTestResultSchema>;

export const worklogStatusSchema = z.enum(["draft", "pushing", "pushed", "failed"]);
export type WorklogStatus = z.infer<typeof worklogStatusSchema>;

export const worklogSchema = z.object({
  id: z.number().int().positive(),
  issueKey: z.string(),
  taskTitle: z.string(),
  workDate: z.string(),
  started: z.string(),
  seconds: z.number().int().nonnegative(),
  comment: z.string(),
  status: worklogStatusSchema,
  jiraWorklogId: z.string().nullable(),
  error: z.string().nullable(),
  createdAt: z.string(),
});

export type Worklog = z.infer<typeof worklogSchema>;

export const worklogDaySummarySchema = z.object({
  workDate: z.string(),
  totalSeconds: z.number(),
  count: z.number(),
  hasDraft: z.boolean(),
  hasFailed: z.boolean(),
});

export type WorklogDaySummary = z.infer<typeof worklogDaySummarySchema>;

export const pushResultSchema = z.object({
  results: z.array(
    z.object({
      id: z.number(),
      status: worklogStatusSchema,
      jiraWorklogId: z.string().nullable(),
      error: z.string().nullable(),
      deduplicated: z.boolean().optional(),
    })
  ),
  stoppedEarly: z.boolean(),
  authError: z.string().optional(),
});

export type PushResult = z.infer<typeof pushResultSchema>;

export function getJiraSettings(): Promise<JiraSettings> {
  return requestJson({
    url: "/api/jira/settings",
    schema: jiraSettingsSchema,
    fallbackError: "Failed to load Jira settings",
  });
}

export function saveJiraSettings(input: {
  baseUrl: string;
  email: string;
  apiToken?: string;
  clearToken?: boolean;
}): Promise<JiraSettings> {
  return requestJson({
    url: "/api/jira/settings",
    schema: jiraSettingsSchema,
    init: {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    fallbackError: "Failed to save Jira settings",
  });
}

export async function testJiraConnection(input?: {
  baseUrl?: string;
  email?: string;
  apiToken?: string;
}): Promise<JiraTestResult> {
  const res = await apiFetch("/api/jira/test", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input ?? {}),
  });
  const raw: unknown = await res.json().catch(() => null);
  const parsed = jiraTestResultSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: await readApiErrorMessage(res, "Jira connection test failed"),
    };
  }
  return { ok: true, status: res.status };
}

export function listWorklogsByDate(date: string): Promise<Worklog[]> {
  return requestJson({
    url: `/api/worklogs?date=${encodeURIComponent(date)}`,
    schema: z.array(worklogSchema),
    fallbackError: "Failed to load worklogs",
  });
}

export function getWorklogMonthSummary(month: string): Promise<WorklogDaySummary[]> {
  return requestJson({
    url: `/api/worklogs/summary?month=${encodeURIComponent(month)}`,
    schema: z.array(worklogDaySummarySchema),
    fallbackError: "Failed to load worklog summary",
  });
}

export function updateWorklog(
  id: number,
  input: {
    issueKey: string;
    workDate?: string;
    seconds: number;
    comment?: string;
  }
): Promise<Worklog> {
  return requestJson({
    url: `/api/worklogs/${id}`,
    schema: worklogSchema,
    init: {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    fallbackError: "Failed to update worklog",
  });
}

export function pushWorklogs(ids: number[]): Promise<PushResult> {
  return requestJson({
    url: "/api/worklogs/push",
    schema: pushResultSchema,
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    },
    fallbackError: "Failed to push worklogs to Jira",
  });
}

export const jiraIssueSchema = z.object({
  key: z.string(),
  summary: z.string(),
  statusName: z.string(),
  source: z.enum(["jira", "custom"]),
  pinned: z.boolean(),
  parentKey: z.string().nullable().optional().default(null),
  parentSummary: z.string().nullable().optional().default(null),
  issueType: z.string().nullable().optional().default(null),
  updatedAt: z.string(),
});

export type JiraIssue = z.infer<typeof jiraIssueSchema>;

const jiraSyncResultSchema = z.object({
  syncedCount: z.number(),
  issues: z.array(jiraIssueSchema),
});

export function listJiraIssues(): Promise<JiraIssue[]> {
  return requestJson({
    url: "/api/jira/issues",
    schema: z.array(jiraIssueSchema),
    fallbackError: "Failed to load Jira issues",
  });
}

export function syncJiraIssues(): Promise<{
  syncedCount: number;
  issues: JiraIssue[];
}> {
  return requestJson({
    url: "/api/jira/issues/sync",
    schema: jiraSyncResultSchema,
    init: { method: "POST" },
    fallbackError: "Failed to sync Jira issues",
  });
}

export function addCustomJiraIssue(input: {
  key: string;
  summary?: string;
  pinned?: boolean;
}): Promise<JiraIssue> {
  return requestJson({
    url: "/api/jira/issues",
    schema: jiraIssueSchema,
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    fallbackError: "Failed to save Jira key",
  });
}

export function setJiraIssuePinned(key: string, pinned: boolean): Promise<JiraIssue> {
  return requestJson({
    url: `/api/jira/issues/${encodeURIComponent(key)}`,
    schema: jiraIssueSchema,
    init: {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pinned }),
    },
    fallbackError: "Failed to update pin state",
  });
}

export function deleteJiraIssue(key: string): Promise<void> {
  return requestVoid({
    url: `/api/jira/issues/${encodeURIComponent(key)}`,
    init: { method: "DELETE" },
    fallbackError: "Failed to remove Jira issue",
  });
}
