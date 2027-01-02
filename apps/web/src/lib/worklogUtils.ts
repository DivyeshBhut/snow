export function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function todayIso(): string {
  return toIsoDate(new Date());
}

export function toYearMonth(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function parseIsoDate(iso: string): Date {
  const [y = 2027, m = 1, d = 1] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function formatDuration(seconds: number): string {
  const mins = Math.round(seconds / 60);
  if (mins <= 0) return "0m";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function parseDurationToSeconds(raw: string): number | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  let totalMin = 0;
  const hMatch = s.match(/(\d+(?:\.\d+)?)\s*h/);
  const mMatch = s.match(/(\d+)\s*m/);
  if (hMatch?.[1]) totalMin += Math.round(parseFloat(hMatch[1]) * 60);
  if (mMatch?.[1]) totalMin += parseInt(mMatch[1], 10);
  if (!hMatch && !mMatch && /^\d+(?:\.\d+)?$/.test(s)) {
    totalMin = Math.round(parseFloat(s) * 60);
  }
  return totalMin > 0 && totalMin <= 24 * 60 ? totalMin * 60 : null;
}

export function formatDayHeader(iso: string, today: string) {
  const dt = parseIsoDate(iso);
  return {
    day: dt.getDate(),
    title:
      iso === today
        ? "Today"
        : dt.toLocaleDateString(undefined, { weekday: "short" }),
    shortLabel:
      iso === today
        ? "Today"
        : `${dt.toLocaleDateString(undefined, { weekday: "short" })} ${dt.getDate()}`,
    full: `${dt.toLocaleDateString(undefined, { weekday: "long" })}, ${dt.toLocaleDateString(undefined, { month: "long" })}`,
  };
}

export interface CalendarCell {
  iso: string;
  day: number;
  outside: boolean;
}

/**
 * Sunday-first month matrix matching the approved C1 heatmap calendar.
 */
export function buildMonthGrid(year: number, monthIndex: number): CalendarCell[][] {
  const firstDay = new Date(year, monthIndex, 1);
  const startDow = firstDay.getDay(); // 0 = Sun
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const totalCells = Math.ceil((startDow + daysInMonth) / 7) * 7;

  const cells: CalendarCell[] = [];
  for (let i = 0; i < totalCells; i += 1) {
    const dt = new Date(year, monthIndex, 1 - startDow + i);
    cells.push({
      iso: toIsoDate(dt),
      day: dt.getDate(),
      outside: dt.getMonth() !== monthIndex,
    });
  }

  const rows: CalendarCell[][] = [];
  for (let r = 0; r < cells.length; r += 7) {
    rows.push(cells.slice(r, r + 7));
  }
  return rows;
}

export function getWeekBounds(iso: string): { from: string; to: string; months: string[] } {
  const dt = parseIsoDate(iso);
  const dow = dt.getDay();
  const start = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() - dow);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
  const months = new Set([toYearMonth(start), toYearMonth(end)]);
  return {
    from: toIsoDate(start),
    to: toIsoDate(end),
    months: [...months],
  };
}
