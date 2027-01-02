import type { TaskId } from "@/lib/ids";
import type { Task } from "@/lib/tasksApi";

export type RailView = "today" | "later" | "log" | "jira";

export type LogDragState =
  | { kind: "task"; taskId: TaskId; fromDate: string }
  | { kind: "step"; parentTaskId: TaskId; stepId: number; fromDate: string };

export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const URL_RE = /https?:\/\/[^\s<>"')]+/gi;

export function toLocalIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getErrorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

export function extractUrls(text: string): string[] {
  const matches = text.match(URL_RE);
  if (!matches) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of matches) {
    const clean = raw.replace(/[.,;:!?]+$/, "");
    if (!seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

export function shortUrlLabel(url: string): string {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname === "/" ? "" : parsed.pathname;
    const combined = `${parsed.hostname}${path}`;
    return combined.length > 42 ? `${combined.slice(0, 41)}…` : combined;
  } catch {
    return url.length > 42 ? `${url.slice(0, 41)}…` : url;
  }
}

export function getTaskCompletedDate(task: Task, fallbackIso: string): string {
  if (task.completedDate && ISO_DATE_RE.test(task.completedDate)) {
    return task.completedDate;
  }
  if (ISO_DATE_RE.test(task.dueLabel)) {
    return task.dueLabel;
  }
  const fromCreated = task.createdAt.slice(0, 10);
  if (ISO_DATE_RE.test(fromCreated)) {
    return fromCreated;
  }
  return fallbackIso;
}

export function isLaterTask(task: Task): boolean {
  return task.dueLabel.trim().toLowerCase() === "later";
}

export function formatDateHeading(
  iso: string,
  todayIso: string,
  yesterdayIso: string
): string {
  if (iso === todayIso) return "Today";
  if (iso === yesterdayIso) return "Yesterday";
  const [y = 2026, m = 1, d = 1] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export function formatShortDate(
  iso: string,
  todayIso: string,
  yesterdayIso: string
): string {
  if (iso === todayIso) return "Today";
  if (iso === yesterdayIso) return "Yesterday";
  const [y = 2026, m = 1, d = 1] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

export function formatMonthHeading(monthKey: string): string {
  const [y = 2026, m = 1] = monthKey.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });
}
