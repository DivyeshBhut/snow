export type Meridiem = "AM" | "PM";

export interface ReminderTimeParts {
  hour: number;
  minute: number;
  period: Meridiem;
}

export function parseReminderTime(value: string): ReminderTimeParts | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  if (!match) return null;
  const hour24 = Number(match[1]);
  const minute = Number(match[2]);
  return {
    hour: hour24 % 12 || 12,
    minute,
    period: hour24 >= 12 ? "PM" : "AM",
  };
}

export function formatReminderTime(parts: ReminderTimeParts): string {
  const hour24 = (parts.hour % 12) + (parts.period === "PM" ? 12 : 0);
  return `${String(hour24).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
}
