export interface RecurringTemplateLike {
  id: number;
  days: number[];
  enabled: boolean;
}

export function getRecurringOccurrencesForDay<T extends RecurringTemplateLike>(
  templates: readonly T[],
  dateIso: string,
  weekday: number,
  materialized: ReadonlySet<string>,
  todayIso: string
): T[] {
  if (dateIso < todayIso) return [];
  return templates.filter(
    (tpl) =>
      tpl.enabled &&
      tpl.days.includes(weekday) &&
      !materialized.has(`${tpl.id}:${dateIso}`)
  );
}
