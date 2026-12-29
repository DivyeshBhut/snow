import type { Task } from "@/lib/tasksApi";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export type ReportFormat = "plain" | "markdown";

export interface CompletedTaskItem {
  key: string;
  id: number;
  title: string;
  notes: string;
  date: string;
  stepsDone: string[];
  totalSteps: number;
}

export interface OngoingProgressItem {
  key: string;
  id: number;
  title: string;
  notes: string;
  doneTotal: number;
  totalSteps: number;
  stepsInPeriod: { id: number; title: string; date: string }[];
  latestDate: string;
}

export interface PeriodReportData {
  periodKey: string;
  periodLabel: string;
  tasks: CompletedTaskItem[];
  ongoing: OngoingProgressItem[];
}

export function getTaskCompletedDate(task: Task, fallbackIso: string): string {
  if (task.completedDate && ISO_DATE_RE.test(task.completedDate)) {
    return task.completedDate;
  }
  if (ISO_DATE_RE.test(task.dueLabel)) return task.dueLabel;
  const fromCreated = task.createdAt.slice(0, 10);
  return ISO_DATE_RE.test(fromCreated) ? fromCreated : fallbackIso;
}

function parseIso(iso: string): Date {
  const [y = 2026, m = 1, d = 1] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function toIso(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatMonthLabel(monthKey: string): string {
  const [y = 2026, m = 1] = monthKey.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });
}

export function formatShortDate(iso: string): string {
  return parseIso(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function getCurrentWeekStartIso(todayIso: string): string {
  const d = parseIso(todayIso);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return toIso(d);
}

function formatWeekRange(mondayIso: string): string {
  const start = parseIso(mondayIso);
  const end = new Date(
    start.getFullYear(),
    start.getMonth(),
    start.getDate() + 6
  );
  const s = start.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
  const e = end.toLocaleDateString(undefined, {
    month: start.getMonth() === end.getMonth() ? undefined : "short",
    day: "numeric",
  });
  return `${s} – ${e}`;
}

export function getAvailableReportMonths(
  tasks: Task[],
  todayIso: string
): string[] {
  const set = new Set<string>([todayIso.slice(0, 7)]);
  for (const task of tasks) {
    if (task.status === "done") {
      set.add(getTaskCompletedDate(task, todayIso).slice(0, 7));
    } else {
      for (const s of task.subtasks) {
        if (s.done && s.completedDate && ISO_DATE_RE.test(s.completedDate)) {
          set.add(s.completedDate.slice(0, 7));
        }
      }
    }
  }
  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

export function buildReportData(
  items: Task[],
  periodKey: string,
  todayIso: string
): PeriodReportData {
  const isWeek = periodKey === "week";
  const weekStart = getCurrentWeekStartIso(todayIso);

  const inPeriod = (dateIso: string): boolean =>
    isWeek
      ? dateIso >= weekStart && dateIso <= todayIso
      : dateIso.startsWith(periodKey);

  const tasks: CompletedTaskItem[] = [];
  const ongoing: OngoingProgressItem[] = [];

  for (const item of items) {
    if (item.status === "done") {
      const date = getTaskCompletedDate(item, todayIso);
      if (!inPeriod(date)) continue;
      tasks.push({
        key: `task-${item.id}`,
        id: item.id,
        title: item.title,
        notes: item.description.trim(),
        date,
        stepsDone: item.subtasks.filter((s) => s.done).map((s) => s.title),
        totalSteps: item.subtasks.length,
      });
    } else {
      const stepsInPeriod = item.subtasks
        .filter(
          (s) =>
            s.done &&
            s.completedDate &&
            ISO_DATE_RE.test(s.completedDate) &&
            inPeriod(s.completedDate)
        )
        .map((s) => ({
          id: s.id,
          title: s.title,
          date: s.completedDate ?? todayIso,
        }))
        .sort((a, b) => a.date.localeCompare(b.date));

      if (stepsInPeriod.length === 0) continue;
      ongoing.push({
        key: `ongoing-${item.id}`,
        id: item.id,
        title: item.title,
        notes: item.description.trim(),
        doneTotal: item.subtasks.filter((s) => s.done).length,
        totalSteps: item.subtasks.length,
        stepsInPeriod,
        latestDate: stepsInPeriod[0]?.date ?? todayIso,
      });
    }
  }

  tasks.sort((a, b) => a.date.localeCompare(b.date));
  ongoing.sort((a, b) => a.latestDate.localeCompare(b.latestDate));

  return {
    periodKey,
    periodLabel: isWeek
      ? `This Week (${formatWeekRange(weekStart)})`
      : formatMonthLabel(periodKey),
    tasks,
    ongoing,
  };
}

export function groupCompletedByDate(
  tasks: CompletedTaskItem[]
): { date: string; items: CompletedTaskItem[] }[] {
  const groups: { date: string; items: CompletedTaskItem[] }[] = [];
  for (const task of tasks) {
    const last = groups[groups.length - 1];
    if (last && last.date === task.date) {
      last.items.push(task);
    } else {
      groups.push({ date: task.date, items: [task] });
    }
  }
  return groups;
}

export function formatReportText(
  data: PeriodReportData,
  excludedKeys: Set<string>,
  format: ReportFormat,
  includeNotes: boolean,
  intro = ""
): string {
  const tasks = data.tasks.filter((t) => !excludedKeys.has(t.key));
  const ongoing = data.ongoing.filter((o) => !excludedKeys.has(o.key));
  const stepCount = ongoing.reduce((sum, o) => sum + o.stepsInPeriod.length, 0);

  const lines: string[] = [];
  const summary =
    stepCount > 0
      ? `${tasks.length} tasks completed · ${stepCount} ongoing steps`
      : `${tasks.length} tasks completed`;

  if (format === "markdown") {
    lines.push(`## ${data.periodLabel}`);
    lines.push(summary);
  } else {
    lines.push(`${data.periodLabel} — ${summary}`);
  }

  if (intro.trim()) {
    lines.push("");
    lines.push(intro.trim());
  }

  if (tasks.length > 0) {
    lines.push("");
    lines.push(format === "markdown" ? "### Completed tasks" : "Completed tasks");
    const bullet = format === "markdown" ? "-" : "•";
    for (const t of tasks) {
      const progress =
        t.totalSteps > 0 ? ` [${t.stepsDone.length}/${t.totalSteps}]` : "";
      lines.push(`${bullet} ${t.title}${progress} (${formatShortDate(t.date)})`);
      if (includeNotes && t.notes) {
        const firstLine = t.notes.split("\n")[0]?.trim() ?? "";
        if (firstLine) lines.push(`  Note: ${firstLine}`);
      }
      for (const s of t.stepsDone) {
        lines.push(`  - ${s}`);
      }
    }
  }

  if (ongoing.length > 0) {
    lines.push("");
    lines.push(
      format === "markdown"
        ? "### Progress on ongoing work"
        : "Progress on ongoing work"
    );
    const bullet = format === "markdown" ? "-" : "•";
    for (const o of ongoing) {
      lines.push(`${bullet} ${o.title} (${o.doneTotal}/${o.totalSteps} steps)`);
      if (includeNotes && o.notes) {
        const firstLine = o.notes.split("\n")[0]?.trim() ?? "";
        if (firstLine) lines.push(`  Note: ${firstLine}`);
      }
      for (const s of o.stepsInPeriod) {
        lines.push(`  - ${s.title} (${formatShortDate(s.date)})`);
      }
    }
  }

  if (tasks.length === 0 && ongoing.length === 0) {
    lines.push("");
    lines.push("No items selected.");
  }

  return lines.join("\n");
}

function csvEscape(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export function buildReportCsv(
  data: PeriodReportData,
  excludedKeys: Set<string>,
  includeNotes: boolean
): string {
  const header = includeNotes
    ? ["Date", "Type", "Task", "Step / Detail", "Progress", "Notes"]
    : ["Date", "Type", "Task", "Step / Detail", "Progress"];
  const rows: string[][] = [header];

  for (const t of data.tasks) {
    if (excludedKeys.has(t.key)) continue;
    rows.push([
      t.date,
      "Completed task",
      t.title,
      t.stepsDone.join("; "),
      t.totalSteps > 0 ? `${t.stepsDone.length}/${t.totalSteps}` : "Done",
      ...(includeNotes ? [t.notes.replace(/\r?\n/g, " ")] : []),
    ]);
  }
  for (const o of data.ongoing) {
    if (excludedKeys.has(o.key)) continue;
    for (const s of o.stepsInPeriod) {
      rows.push([
        s.date,
        "Ongoing step",
        o.title,
        s.title,
        `${o.doneTotal}/${o.totalSteps}`,
        ...(includeNotes ? [o.notes.replace(/\r?\n/g, " ")] : []),
      ]);
    }
  }
  return rows.map((r) => r.map(csvEscape).join(",")).join("\n");
}
