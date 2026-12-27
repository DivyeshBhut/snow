import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { ArrowRight, Check, Flame, Plus, Trash2 } from "lucide-react";
import { formatDuration } from "@/lib/duration";
import type { TodoId } from "@/lib/ids";
import { getRecurringOccurrencesForDay } from "@/lib/todoRecurring";
import type { Todo, TodoPriority, TodoStatus, TodoTemplate } from "@/lib/todosApi";
import { cn } from "@/lib/utils";

interface TodoCalendarViewProps {
  todos: Todo[];
  templates?: TodoTemplate[];
  weekStart: Date;
  hideWeekends?: boolean;
  dailyCapacityMin?: number | null;
  scrollToTodayKey?: number;
  onAddQuick: (title: string, isoDate: string) => Promise<void>;
  onEditTodo: (todo: Todo) => void;
  onToggleDone: (todo: Todo) => void;
  onMaterializeScheduled?: (
    template: TodoTemplate,
    dateIso: string,
    action: "edit" | "toggleDone"
  ) => void;
  onDeleteRequest: (todo: Todo) => void;
  onMoveToDate: (todo: Todo, isoDate: string, status?: TodoStatus) => void;
  onMoveUnfinishedToToday?: () => void;
  onReorderTask: (
    draggedId: TodoId,
    targetId: TodoId,
    position: "before" | "after",
    targetIso: string
  ) => void;
}

type CalendarRowItem =
  | { kind: "todo"; todo: Todo }
  | { kind: "scheduled"; template: TodoTemplate; dateIso: string };

const PRIORITY_RING_CLASS: Record<TodoPriority, string> = {
  high: "border-rose-500",
  medium: "border-amber-500",
  low: "border-[#6b8fd4] dark:border-[#9eb7e5]",
};

const PRIORITY_DOT_CLASS: Record<TodoPriority, string> = {
  high: "bg-rose-500",
  medium: "bg-amber-500",
  low: "bg-[#6b8fd4] dark:bg-[#9eb7e5]",
};

const STATUS_ORDER: Record<TodoStatus, number> = {
  "in-progress": 0,
  todo: 1,
  done: 2,
};

const PRIORITY_ORDER: Record<TodoPriority, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

export function toIsoDateLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getStartOfWeek(
  date: Date,
  weekStartsOn: "monday" | "sunday" = "monday"
): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = copy.getDay();
  const diff = weekStartsOn === "sunday" ? -day : day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  return copy;
}

export function getMondayOfWeek(date: Date): Date {
  return getStartOfWeek(date, "monday");
}

function addDaysIso(iso: string, delta: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const next = new Date(y ?? 2026, (m ?? 1) - 1, (d ?? 1) + delta);
  return toIsoDateLocal(next);
}

function resolveTaskIso(
  todo: Todo,
  todayIso: string,
  tomorrowIso: string
): string | null {
  const raw = todo.dueLabel.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  if (raw === "Today") return todayIso;
  if (raw === "Tomorrow") return tomorrowIso;
  if (raw === "Completed" && todo.createdAt) {
    const parsed = new Date(todo.createdAt);
    if (!Number.isNaN(parsed.getTime())) return toIsoDateLocal(parsed);
  }
  return null;
}

export function TodoCalendarView({
  todos,
  templates = [],
  weekStart,
  hideWeekends = false,
  dailyCapacityMin = null,
  scrollToTodayKey = 0,
  onAddQuick,
  onEditTodo,
  onToggleDone,
  onMaterializeScheduled,
  onDeleteRequest,
  onMoveToDate,
  onMoveUnfinishedToToday,
  onReorderTask,
}: TodoCalendarViewProps) {
  const [addingDate, setAddingDate] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [draggedId, setDraggedId] = useState<TodoId | null>(null);
  const [dropIso, setDropIso] = useState<string | null>(null);
  const [dropHint, setDropHint] = useState<{
    id: TodoId;
    position: "before" | "after";
  } | null>(null);
  const todaySectionRef = useRef<HTMLElement | null>(null);

  const today = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);
  const todayIso = toIsoDateLocal(today);
  const tomorrowIso = useMemo(() => {
    const t = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() + 1
    );
    return toIsoDateLocal(t);
  }, [today]);

  const days = useMemo(() => {
    const all = Array.from({ length: 7 }, (_, idx) => {
      const date = new Date(
        weekStart.getFullYear(),
        weekStart.getMonth(),
        weekStart.getDate() + idx
      );
      const iso = toIsoDateLocal(date);
      return {
        date,
        iso,
        isToday: iso === todayIso,
      };
    });
    if (!hideWeekends) return all;
    return all.filter((d) => {
      const wd = d.date.getDay();
      return wd !== 0 && wd !== 6;
    });
  }, [weekStart, todayIso, hideWeekends]);

  const hasTodayInWeek = useMemo(
    () => days.some((d) => d.isToday),
    [days]
  );

  useEffect(() => {
    if (!hasTodayInWeek) return;
    const frame = requestAnimationFrame(() => {
      todaySectionRef.current?.scrollIntoView({
        behavior: scrollToTodayKey > 0 ? "smooth" : "auto",
        block: "start",
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [hasTodayInWeek, scrollToTodayKey]);

  const itemsByDate = useMemo(() => {
    const todosMap = new Map<string, Todo[]>();
    const scheduledMap = new Map<string, TodoTemplate[]>();
    const materialized = new Set<string>();
    for (const day of days) {
      todosMap.set(day.iso, []);
      scheduledMap.set(day.iso, []);
    }
    for (const todo of todos) {
      if (todo.templateId && todo.templateDate) {
        materialized.add(`${todo.templateId}:${todo.templateDate}`);
      }
      const iso = resolveTaskIso(todo, todayIso, tomorrowIso);
      if (iso && todosMap.has(iso)) {
        todosMap.get(iso)!.push(todo);
      }
    }
    for (const list of todosMap.values()) {
      list.sort((a, b) => {
        const doneDiff =
          Number(a.status === "done") - Number(b.status === "done");
        if (doneDiff !== 0) return doneDiff;
        const posDiff = (a.position ?? 0) - (b.position ?? 0);
        if (posDiff !== 0) return posDiff;
        const statusDiff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
        if (statusDiff !== 0) return statusDiff;
        return PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
      });
    }

    const result = new Map<string, CalendarRowItem[]>();
    for (const day of days) {
      const pending = getRecurringOccurrencesForDay(
        templates,
        day.iso,
        day.date.getDay(),
        materialized,
        todayIso
      );
      const dayTodos = todosMap.get(day.iso) ?? [];
      result.set(day.iso, [
        ...dayTodos.map((todo): CalendarRowItem => ({ kind: "todo", todo })),
        ...pending.map(
          (template): CalendarRowItem => ({
            kind: "scheduled",
            template,
            dateIso: day.iso,
          })
        ),
      ]);
    }
    return result;
  }, [todos, templates, days, todayIso, tomorrowIso]);

  async function submitAdd(iso: string) {
    const title = draft.trim();
    if (!title || submitting) return;
    setSubmitting(true);
    try {
      await onAddQuick(title, iso);
      setDraft("");
      setAddingDate(null);
    } finally {
      setSubmitting(false);
    }
  }

  function handleDragStart(event: DragEvent<HTMLElement>, id: TodoId) {
    setDraggedId(id);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", String(id));
  }

  function handleDrop(event: DragEvent<HTMLElement>, iso: string) {
    event.preventDefault();
    const rawId = draggedId ?? Number(event.dataTransfer.getData("text/plain"));
    const target = todos.find((t) => t.id === rawId);
    if (target) {
      onMoveToDate(target, iso);
    }
    setDraggedId(null);
    setDropIso(null);
    setDropHint(null);
  }

  function handleDropOnTask(
    event: DragEvent<HTMLLIElement>,
    targetTask: Todo,
    targetIso: string
  ) {
    event.preventDefault();
    event.stopPropagation();
    const rawId = draggedId ?? Number(event.dataTransfer.getData("text/plain"));
    const dragged = todos.find((t) => t.id === rawId);
    if (dragged && dragged.id !== targetTask.id) {
      const rect = event.currentTarget.getBoundingClientRect();
      const position: "before" | "after" =
        event.clientY < rect.top + rect.height / 2 ? "before" : "after";
      onReorderTask(dragged.id, targetTask.id, position, targetIso);
    }
    setDraggedId(null);
    setDropIso(null);
    setDropHint(null);
  }

  return (
    <div className="flex-1 overflow-y-auto bg-background">
      <div className="mx-auto max-w-5xl divide-y divide-border/70 px-6 py-2 pb-12 sm:px-10">
        {days.map((day) => {
          const dayItems = itemsByDate.get(day.iso) ?? [];
          const doneCount = dayItems.filter(
            (item) => item.kind === "todo" && item.todo.status === "done"
          ).length;
          const doneMin = dayItems.reduce(
            (sum, item) =>
              sum +
              (item.kind === "todo" && item.todo.status === "done"
                ? item.todo.estimateMin ?? 0
                : 0),
            0
          );
          const remainingMin = dayItems.reduce((sum, item) => {
            if (item.kind === "scheduled") {
              return sum + (item.template.estimateMin ?? 0);
            }
            return (
              sum +
              (item.todo.status === "done" ? 0 : item.todo.estimateMin ?? 0)
            );
          }, 0);
          const isPast = day.iso < todayIso;
          const unfinishedCount = dayItems.length - doneCount;
          const totalPlannedMin = doneMin + remainingMin;
          const overCapacity =
            dailyCapacityMin !== null &&
            dailyCapacityMin > 0 &&
            totalPlannedMin > dailyCapacityMin;
          const isOver = dropIso === day.iso;

          return (
            <section
              key={day.iso}
              ref={day.isToday ? todaySectionRef : undefined}
              aria-label={day.date.toLocaleDateString(undefined, {
                weekday: "long",
                month: "short",
                day: "numeric",
              })}
              onDragOver={(e) => {
                e.preventDefault();
                if (dropIso !== day.iso) setDropIso(day.iso);
              }}
              onDragLeave={() => setDropIso(null)}
              onDrop={(e) => handleDrop(e, day.iso)}
              className={cn(
                "-mx-3 grid grid-cols-1 gap-4 rounded-xl px-3 py-6 transition-colors md:grid-cols-[148px_1fr] md:gap-8",
                isOver && "bg-[#9eb7e5]/[0.08] ring-1 ring-[#9eb7e5]/40"
              )}
            >
              {/* Left Typographic Date Gutter */}
              <div className="flex items-baseline justify-between md:flex-col md:justify-start">
                <div className="flex items-baseline gap-2.5 md:flex-col md:gap-0.5">
                  <span
                    className={cn(
                      "text-[11px] font-semibold uppercase tracking-[0.14em]",
                      day.isToday
                        ? "text-[#4a6eb0] dark:text-[#9eb7e5]"
                        : "text-muted-foreground"
                    )}
                  >
                    {day.isToday
                      ? "Today"
                      : day.date.toLocaleDateString(undefined, {
                          weekday: "short",
                        })}
                  </span>
                  <div className="flex items-baseline gap-1.5">
                    <span
                      className={cn(
                        "text-3xl leading-none font-semibold tracking-tight tabular-nums",
                        day.isToday ? "text-foreground" : "text-foreground/85"
                      )}
                    >
                      {day.date.getDate()}
                    </span>
                    <span className="text-xs font-medium text-muted-foreground">
                      {day.date.toLocaleDateString(undefined, {
                        month: "short",
                      })}
                    </span>
                  </div>
                </div>

                {dayItems.length > 0 && (
                  <div className="space-y-0.5 text-[11px] tabular-nums text-muted-foreground md:mt-2">
                    <p>
                      {doneCount}/{dayItems.length} done
                      {doneMin > 0 ? ` · ${formatDuration(doneMin)}` : ""}
                    </p>
                    {remainingMin > 0 && (
                      <p className="text-muted-foreground/75">
                        {formatDuration(remainingMin)} left
                      </p>
                    )}
                    {overCapacity && dailyCapacityMin && (
                      <p className="font-medium text-amber-600 dark:text-amber-400">
                        {formatDuration(totalPlannedMin)} /{" "}
                        {formatDuration(dailyCapacityMin)}
                      </p>
                    )}
                    {isPast && unfinishedCount > 0 && onMoveUnfinishedToToday && (
                      <button
                        type="button"
                        onClick={onMoveUnfinishedToToday}
                        className="mt-1 inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-[#4a6eb0] transition-colors hover:bg-[#9eb7e5]/15 dark:text-[#9eb7e5]"
                      >
                        Move to Today
                        <ArrowRight className="size-2.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Right Unboxed Task Ledger */}
              <div className="min-w-0">
                {dayItems.length > 0 ? (
                  <ul className="divide-y divide-border/50 border-t border-b border-border/50">
                    {dayItems.map((item) => {
                      if (item.kind === "scheduled") {
                        const tpl = item.template;
                        return (
                          <li
                            key={`${day.iso}-tpl-${tpl.id}`}
                            onClick={() =>
                              onMaterializeScheduled?.(tpl, day.iso, "edit")
                            }
                            className="group -mx-3 flex cursor-pointer items-center gap-3.5 rounded-lg px-3 py-3 transition-colors hover:bg-muted/35"
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onMaterializeScheduled?.(
                                  tpl,
                                  day.iso,
                                  "toggleDone"
                                );
                              }}
                              aria-label="Mark as done"
                              className={cn(
                                "flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-full border-[1.75px] bg-transparent transition-colors",
                                PRIORITY_RING_CLASS[tpl.priority]
                              )}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <p className="text-[14px] leading-snug font-medium text-foreground">
                                  {tpl.title}
                                </p>
                                <span className="inline-flex shrink-0 items-center rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                  Daily
                                </span>
                                {tpl.streak > 0 && (
                                  <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-amber-600 dark:text-amber-400">
                                    <Flame className="size-2.5" />
                                    {tpl.streak}d
                                  </span>
                                )}
                              </div>
                              {tpl.description && (
                                <p className="mt-0.5 text-xs text-muted-foreground">
                                  {tpl.description}
                                </p>
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-2.5">
                              {tpl.estimateMin && (
                                <span className="text-xs tabular-nums text-muted-foreground">
                                  {formatDuration(tpl.estimateMin)}
                                </span>
                              )}
                            </div>
                          </li>
                        );
                      }

                      const task = item.todo;
                      const isDone = task.status === "done";
                      const isDoing = task.status === "in-progress";
                      const showBefore =
                        dropHint?.id === task.id &&
                        dropHint.position === "before";
                      const showAfter =
                        dropHint?.id === task.id &&
                        dropHint.position === "after";

                      return (
                        <li
                          key={`${day.iso}-${task.id}`}
                          draggable
                          onDragStart={(e) => handleDragStart(e, task.id)}
                          onDragOver={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (draggedId === task.id) return;
                            const rect =
                              e.currentTarget.getBoundingClientRect();
                            const position: "before" | "after" =
                              e.clientY < rect.top + rect.height / 2
                                ? "before"
                                : "after";
                            if (
                              dropHint?.id !== task.id ||
                              dropHint.position !== position
                            ) {
                              setDropIso(null);
                              setDropHint({ id: task.id, position });
                            }
                          }}
                          onDragLeave={(e) => {
                            e.stopPropagation();
                            if (dropHint?.id === task.id) setDropHint(null);
                          }}
                          onDrop={(e) => handleDropOnTask(e, task, day.iso)}
                          onDragEnd={() => {
                            setDraggedId(null);
                            setDropIso(null);
                            setDropHint(null);
                          }}
                          onClick={() => onEditTodo(task)}
                          className={cn(
                            "group relative -mx-3 flex cursor-grab items-center gap-3.5 rounded-lg px-3 py-3 transition-colors hover:bg-muted/35 active:cursor-grabbing",
                            draggedId === task.id && "opacity-40"
                          )}
                        >
                          {showBefore && (
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute top-0 right-3 left-3 h-0.5 rounded-full bg-[#6b8fd4] dark:bg-[#9eb7e5]"
                            />
                          )}
                          {showAfter && (
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute right-3 bottom-0 left-3 h-0.5 rounded-full bg-[#6b8fd4] dark:bg-[#9eb7e5]"
                            />
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleDone(task);
                            }}
                            aria-label={
                              isDone ? "Mark as to do" : "Mark as done"
                            }
                            className={cn(
                              "flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-full border-[1.75px] transition-colors",
                              isDone
                                ? "border-emerald-500 bg-emerald-500 text-white"
                                : PRIORITY_RING_CLASS[task.priority]
                            )}
                          >
                            {isDone ? (
                              <Check className="size-2.5 stroke-[3]" />
                            ) : isDoing ? (
                              <span
                                className={cn(
                                  "size-1.5 rounded-full",
                                  PRIORITY_DOT_CLASS[task.priority]
                                )}
                              />
                            ) : null}
                          </button>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <p
                                className={cn(
                                  "text-[14px] leading-snug font-medium",
                                  isDone
                                    ? "text-muted-foreground line-through"
                                    : "text-foreground"
                                )}
                              >
                                {task.title}
                              </p>
                              {task.streak > 0 && (
                                <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-amber-600 dark:text-amber-400">
                                  <Flame className="size-2.5" />
                                  {task.streak}d
                                </span>
                              )}
                            </div>
                            {task.description && !isDone && (
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {task.description}
                              </p>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-2.5">
                            {isDoing && (
                              <span className="text-[11px] font-medium text-[#4a6eb0] dark:text-[#9eb7e5]">
                                In progress
                              </span>
                            )}
                            {task.estimateMin && (
                              <span className="text-xs tabular-nums text-muted-foreground">
                                {formatDuration(task.estimateMin)}
                              </span>
                            )}

                            <div className="hidden items-center gap-1 group-hover:flex">
                              <button
                                type="button"
                                title="Move to next day"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onMoveToDate(task, addDaysIso(day.iso, 1));
                                }}
                                className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                              >
                                Next day
                                <ArrowRight className="size-3" />
                              </button>
                              <button
                                type="button"
                                aria-label="Delete task"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeleteRequest(task);
                                }}
                                className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-rose-500/10 hover:text-rose-500"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="py-1.5 text-xs text-muted-foreground/60">
                    Open day — nothing scheduled yet.
                  </p>
                )}

                {addingDate === day.iso ? (
                  <div className="mt-2.5 flex items-center gap-2">
                    <input
                      autoFocus
                      value={draft}
                      disabled={submitting}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void submitAdd(day.iso);
                        if (e.key === "Escape") setAddingDate(null);
                      }}
                      placeholder="Write a task and press Enter..."
                      className="h-9 flex-1 rounded-lg border border-border bg-card px-3 text-sm text-foreground outline-none focus:border-[#9eb7e5]"
                    />
                    <button
                      type="button"
                      disabled={submitting || !draft.trim()}
                      onClick={() => void submitAdd(day.iso)}
                      className="h-9 cursor-pointer rounded-lg bg-[#9eb7e5] px-3 text-xs font-semibold text-[#16181c] disabled:opacity-50"
                    >
                      Add
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setAddingDate(day.iso);
                      setDraft("");
                    }}
                    className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-md px-1 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                  >
                    <Plus className="size-3.5" />
                    Add task
                  </button>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
