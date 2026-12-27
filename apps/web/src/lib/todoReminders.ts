const REMINDER_WINDOW_MS = 15 * 60 * 1000;

export interface ReminderTodo {
  id: number;
  title: string;
  status: string;
  dueLabel: string;
  reminderTime?: string | null;
  reminderEnabled?: boolean;
}

export interface DueReminder {
  key: string;
  title: string;
  time: string;
}

function toIsoDateLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDaysIso(now: Date, delta: number): string {
  return toIsoDateLocal(
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + delta)
  );
}

function resolveDueIso(dueLabel: string, now: Date): string | null {
  const raw = dueLabel.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  if (raw === "Today") return toIsoDateLocal(now);
  if (raw === "Tomorrow") return addDaysIso(now, 1);
  return null;
}

export function getDueReminder(
  todo: ReminderTodo,
  now: Date
): DueReminder | null {
  if (todo.status === "done") return null;
  if (todo.reminderEnabled === false) return null;
  const time = todo.reminderTime?.trim() ?? "";
  const timeMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!timeMatch) return null;
  const dueIso = resolveDueIso(todo.dueLabel, now);
  if (!dueIso) return null;

  const [year, month, day] = dueIso.split("-").map(Number);
  const due = new Date(
    year ?? 2000,
    (month ?? 1) - 1,
    day ?? 1,
    Number(timeMatch[1]),
    Number(timeMatch[2]),
    0,
    0
  );
  if (Number.isNaN(due.getTime())) return null;

  const diff = now.getTime() - due.getTime();
  if (diff < 0 || diff > REMINDER_WINDOW_MS) return null;

  return {
    key: `${todo.id}:${dueIso}:${time}`,
    title: todo.title,
    time,
  };
}
