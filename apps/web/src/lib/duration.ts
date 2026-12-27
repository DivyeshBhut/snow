export function formatDuration(totalMinutes: number): string {
  if (!Number.isFinite(totalMinutes) || totalMinutes <= 0) return "";
  const mins = Math.round(totalMinutes);
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function parseDurationMinutes(raw: string): number | null {
  const input = raw.trim().toLowerCase();
  if (!input) return null;

  // Plain number = minutes (e.g., "45", "90")
  if (/^\d+$/.test(input)) {
    const mins = Number(input);
    return mins > 0 && mins <= 1440 ? mins : null;
  }

  // Matches formats like "1h 30m", "1h30m", "1.5h", "2h", "15m", "1 hr 20 min"
  const match =
    /^(?:(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours))?\s*(?:(\d+)\s*(?:m|min|mins|minute|minutes))?$/.exec(
      input
    );
  if (!match || (!match[1] && !match[2])) return null;

  const hours = match[1] ? Number(match[1]) : 0;
  const mins = match[2] ? Number(match[2]) : 0;
  const total = Math.round(hours * 60 + mins);
  if (!Number.isFinite(total) || total <= 0 || total > 1440) return null;
  return total;
}
