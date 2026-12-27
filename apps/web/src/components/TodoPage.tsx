import { useEffect, useState, type DragEvent } from "react";
import {
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  Columns3,
  Flame,
  Menu,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  TodoCalendarView,
  getStartOfWeek,
  toIsoDateLocal,
} from "@/components/todo/TodoCalendarView";
import { WindowControls } from "@/components/WindowControls";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DueDatePicker, formatDueLabel } from "@/components/ui/due-date-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ReminderTimePicker } from "@/components/ui/reminder-time-picker";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatDuration, parseDurationMinutes } from "@/lib/duration";
import type { TodoId } from "@/lib/ids";
import { parseReminderTime } from "@/lib/reminderTime";
import {
  createTodo,
  deleteTodo,
  getTodoSettings,
  listTodoTemplates,
  listTodos,
  reorderTodos,
  rolloverTodos,
  syncDailyTodos,
  updateTodo,
  type Todo,
  type TodoPriority,
  type TodoSettings,
  type TodoStatus,
  type TodoTemplate,
  type UpdateTodoInput,
} from "@/lib/todosApi";
import { cn } from "@/lib/utils";

interface TodoPageProps {
  onOpenMobileNav?: () => void;
}

const STATUS_COLUMNS: ReadonlyArray<{
  id: TodoStatus;
  label: string;
  dotClass: string;
}> = [
  { id: "todo", label: "To Do", dotClass: "bg-zinc-400" },
  {
    id: "in-progress",
    label: "In Progress",
    dotClass: "bg-[#6b8fd4] dark:bg-[#9eb7e5]",
  },
  { id: "done", label: "Done", dotClass: "bg-emerald-500" },
];

const PRIORITIES: readonly TodoPriority[] = ["high", "medium", "low"];

const PRIORITY_META: Record<
  TodoPriority,
  {
    label: string;
    swimlaneTitle: string;
    ringClass: string;
  }
> = {
  high: {
    label: "High",
    swimlaneTitle: "Must Do Today",
    ringClass: "border-rose-500",
  },
  medium: {
    label: "Medium",
    swimlaneTitle: "Next Up",
    ringClass: "border-amber-500",
  },
  low: {
    label: "Low",
    swimlaneTitle: "Later / Backlog",
    ringClass: "border-[#6b8fd4] dark:border-[#9eb7e5]",
  },
};

function getErrorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

export function TodoPage({ onOpenMobileNav }: TodoPageProps) {
  const [todos, setTodos] = useState<Todo[]>([]);
  const [templates, setTemplates] = useState<TodoTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<TodoSettings>({
    autoRollover: false,
    defaultView: "board",
    weekStart: "monday",
    hideWeekends: false,
    dailyCapacityMin: null,
    defaultPriority: "medium",
    defaultEstimateMin: null,
    notificationsEnabled: true,
  });
  const [viewMode, setViewMode] = useState<"board" | "calendar">("board");
  const [weekStart, setWeekStart] = useState<Date>(() =>
    getStartOfWeek(new Date(), "monday")
  );
  const [scrollToTodayKey, setScrollToTodayKey] = useState(0);
  const [draggedId, setDraggedId] = useState<TodoId | null>(null);
  const [dropCell, setDropCell] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingTodo, setEditingTodo] = useState<Todo | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formStatus, setFormStatus] = useState<TodoStatus>("todo");
  const [formPriority, setFormPriority] = useState<TodoPriority>("high");
  const [formDueLabel, setFormDueLabel] = useState("Today");
  const [formEstimate, setFormEstimate] = useState("");
  const [formReminderTime, setFormReminderTime] = useState("");
  const [formReminderEnabled, setFormReminderEnabled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Todo | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const todayIso = toIsoDateLocal(new Date());

    (async () => {
      try {
        const [loadedSettings, syncRes, loadedTemplates] = await Promise.all([
          getTodoSettings().catch(() => null),
          syncDailyTodos(todayIso).catch(() => null),
          listTodoTemplates().catch(() => []),
        ]);
        const rows = await listTodos();
        if (cancelled) return;
        if (loadedSettings) {
          setSettings(loadedSettings);
          setViewMode(loadedSettings.defaultView);
          setWeekStart(getStartOfWeek(new Date(), loadedSettings.weekStart));
        }
        setTemplates(loadedTemplates);
        setTodos(rows);
        if (syncRes && syncRes.createdCount > 0) {
          toast.success(
            `Added ${syncRes.createdCount} daily ${
              syncRes.createdCount === 1 ? "task" : "tasks"
            }`
          );
        }
      } catch (err) {
        if (!cancelled) {
          toast.error(getErrorMessage(err, "Failed to load tasks"));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  async function handleMoveUnfinishedToToday() {
    const todayIso = toIsoDateLocal(new Date());
    try {
      const { rolledOverCount } = await rolloverTodos(todayIso);
      if (rolledOverCount > 0) {
        const rows = await listTodos();
        setTodos(rows);
        toast.success(
          `Moved ${rolledOverCount} unfinished ${
            rolledOverCount === 1 ? "task" : "tasks"
          } to Today`
        );
      }
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to move unfinished tasks"));
    }
  }

  function openAddDialog(
    priority?: TodoPriority,
    status: TodoStatus = "todo",
    dueDate?: string
  ) {
    const nextPriority = priority ?? settings.defaultPriority;
    setEditingTodo(null);
    setFormTitle("");
    setFormDescription("");
    setFormStatus(status);
    setFormPriority(nextPriority);
    setFormDueLabel(
      dueDate ?? (nextPriority === "high" ? toIsoDateLocal(new Date()) : "")
    );
    setFormEstimate(
      settings.defaultEstimateMin
        ? formatDuration(settings.defaultEstimateMin)
        : ""
    );
    setFormReminderTime("");
    setFormReminderEnabled(false);
    setDialogOpen(true);
  }

  async function materializePreviewTodo(todo: Todo): Promise<Todo | null> {
    if (todo.id > 0) return todo;
    if (!todo.templateDate) return null;
    try {
      await syncDailyTodos(todo.templateDate);
      const rows = await listTodos();
      setTodos(rows);
      return (
        rows.find(
          (row) =>
            row.templateId === todo.templateId &&
            row.templateDate === todo.templateDate
        ) ?? null
      );
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to create daily task"));
      return null;
    }
  }

  function openEditDialog(todo: Todo) {
    setEditingTodo(todo);
    setFormTitle(todo.title);
    setFormDescription(todo.description);
    setFormStatus(todo.status);
    setFormPriority(todo.priority);
    setFormDueLabel(todo.dueLabel);
    setFormEstimate(todo.estimateMin ? formatDuration(todo.estimateMin) : "");
    setFormReminderTime(todo.reminderTime ?? "");
    setFormReminderEnabled(todo.reminderEnabled ?? Boolean(todo.reminderTime));
    setDialogOpen(true);
  }

  async function applyUpdate(id: TodoId, patch: UpdateTodoInput) {
    const prevSnapshot = todos;
    setTodos((prev) =>
      prev.map((task) => (task.id === id ? { ...task, ...patch } : task))
    );
    try {
      const updated = await updateTodo(id, patch);
      setTodos((prev) =>
        prev.map((task) => (task.id === id ? updated : task))
      );
    } catch (err) {
      setTodos(prevSnapshot);
      toast.error(getErrorMessage(err, "Failed to update task"));
    }
  }

  async function handleSaveForm() {
    const title = formTitle.trim();
    if (!title || saving) return;
    if (formReminderEnabled && !parseReminderTime(formReminderTime)) {
      toast.error("Pick a reminder time or turn the reminder off");
      return;
    }
    setSaving(true);

    const estimateMin = parseDurationMinutes(formEstimate);

    const payload = {
      title,
      description: formDescription,
      status: formStatus,
      priority: formPriority,
      dueLabel: formDueLabel.trim(),
      estimateMin,
      reminderTime: formReminderTime || null,
      reminderEnabled: formReminderEnabled,
    };

    try {
      if (editingTodo) {
        const updated = await updateTodo(editingTodo.id, payload);
        setTodos((prev) =>
          prev.map((task) => (task.id === editingTodo.id ? updated : task))
        );
      } else {
        const created = await createTodo(payload);
        setTodos((prev) => [created, ...prev]);
      }
      setDialogOpen(false);
      setEditingTodo(null);
    } catch (err) {
      toast.error(
        getErrorMessage(
          err,
          editingTodo ? "Failed to save task" : "Failed to add task"
        )
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: TodoId) {
    const prevSnapshot = todos;
    setTodos((prev) => prev.filter((task) => task.id !== id));
    if (editingTodo?.id === id) {
      setDialogOpen(false);
      setEditingTodo(null);
    }
    try {
      await deleteTodo(id);
    } catch (err) {
      setTodos(prevSnapshot);
      toast.error(getErrorMessage(err, "Failed to delete task"));
    }
  }

  function handleMoveTask(
    todo: Todo,
    status: TodoStatus,
    priority?: TodoPriority
  ) {
    const nextPriority = priority ?? todo.priority;
    if (todo.status === status && todo.priority === nextPriority) return;
    void applyUpdate(todo.id, { status, priority: nextPriority });
  }

  function cellKey(priority: TodoPriority, status: TodoStatus) {
    return `${priority}:${status}`;
  }

  function handleDragStart(event: DragEvent<HTMLElement>, id: TodoId) {
    setDraggedId(id);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", String(id));
  }

  function handleDrop(
    event: DragEvent<HTMLElement>,
    priority: TodoPriority,
    status: TodoStatus
  ) {
    event.preventDefault();
    const rawId = draggedId ?? Number(event.dataTransfer.getData("text/plain"));
    const target = todos.find((t) => t.id === rawId);
    if (target) {
      handleMoveTask(target, status, priority);
    }
    setDraggedId(null);
    setDropCell(null);
  }

  async function handleReorderTask(
    draggedId: TodoId,
    targetId: TodoId,
    position: "before" | "after",
    targetIso: string
  ) {
    if (draggedId === targetId) return;
    const prevSnapshot = todos;
    const sorted = [...todos].sort((a, b) => {
      const posDiff = (a.position ?? 0) - (b.position ?? 0);
      if (posDiff !== 0) return posDiff;
      return b.id - a.id;
    });

    const fromIndex = sorted.findIndex((t) => t.id === draggedId);
    const draggedItem = sorted[fromIndex];
    if (fromIndex === -1 || !draggedItem) return;

    const dateChanged = draggedItem.dueLabel !== targetIso;
    const updatedItem: Todo = dateChanged
      ? { ...draggedItem, dueLabel: targetIso }
      : draggedItem;

    sorted.splice(fromIndex, 1);
    const targetIndex = sorted.findIndex((t) => t.id === targetId);
    if (targetIndex === -1) return;

    const insertIndex = position === "after" ? targetIndex + 1 : targetIndex;
    sorted.splice(insertIndex, 0, updatedItem);

    const reindexed = sorted.map((item, idx) => ({ ...item, position: idx }));
    setTodos(reindexed);

    try {
      await Promise.all([
        reorderTodos(reindexed.map((item) => item.id)),
        ...(dateChanged
          ? [updateTodo(draggedId, { dueLabel: targetIso })]
          : []),
      ]);
    } catch (err) {
      setTodos(prevSnapshot);
      toast.error(getErrorMessage(err, "Failed to reorder tasks"));
    }
  }

  function shiftWeek(deltaDays: number) {
    setWeekStart(
      (prev) =>
        new Date(
          prev.getFullYear(),
          prev.getMonth(),
          prev.getDate() + deltaDays
        )
    );
  }

  const weekHeaderLabel = (() => {
    const end = new Date(
      weekStart.getFullYear(),
      weekStart.getMonth(),
      weekStart.getDate() + 6
    );
    const sameMonth = weekStart.getMonth() === end.getMonth();
    const startMonth = weekStart.toLocaleDateString(undefined, {
      month: "long",
    });
    const endMonth = end.toLocaleDateString(undefined, { month: "short" });
    if (sameMonth) {
      return `${startMonth} ${weekStart.getFullYear()}`;
    }
    return `${weekStart.toLocaleDateString(undefined, { month: "short" })} – ${endMonth} ${end.getFullYear()}`;
  })();

  return (
    <div className="flex min-h-full flex-col bg-background lg:h-full">
      {/* Minimal Top Navbar: Board/Calendar toggle (+ week nav) on left, Add Task + WindowControls on right */}
      <header className="app-drag flex h-14 shrink-0 items-center justify-between gap-4 border-b border-border/60 bg-background px-5 sm:px-6">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {onOpenMobileNav && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onOpenMobileNav}
              aria-label="Open navigation"
              className="app-no-drag -ml-2 size-8 shrink-0 md:hidden"
            >
              <Menu className="size-4" />
            </Button>
          )}

          <div className="app-no-drag inline-flex items-center gap-0.5 rounded-xl border border-border/70 bg-muted/50 p-1">
            <button
              type="button"
              onClick={() => setViewMode("board")}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors",
                viewMode === "board"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Columns3 className="size-4" />
              Board
            </button>
            <button
              type="button"
              onClick={() => setViewMode("calendar")}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors",
                viewMode === "calendar"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <CalendarDays className="size-4" />
              Calendar
            </button>
          </div>

          {viewMode === "calendar" && (
            <div className="app-no-drag flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setWeekStart(getStartOfWeek(new Date(), settings.weekStart));
                  setScrollToTodayKey((k) => k + 1);
                }}
                className="cursor-pointer rounded-md border border-border/70 px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted"
              >
                Today
              </button>
              <div className="flex items-center">
                <button
                  type="button"
                  aria-label="Previous week"
                  onClick={() => shiftWeek(-7)}
                  className="flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <ChevronLeft className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label="Next week"
                  onClick={() => shiftWeek(7)}
                  className="flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <ChevronRight className="size-4" />
                </button>
              </div>
              <span className="hidden text-sm font-semibold text-foreground sm:inline">
                {weekHeaderLabel}
              </span>
            </div>
          )}
        </div>

        <div className="app-no-drag flex shrink-0 items-center gap-2">
          <Button
            type="button"
            size="sm"
            onClick={() => openAddDialog()}
            className="h-8 cursor-pointer gap-1.5 rounded-full px-3.5 text-xs font-medium"
          >
            <Plus className="size-3.5" />
            Add task
          </Button>
          <WindowControls />
        </div>
      </header>

      {/* Main Content: Board or Weekly Calendar */}
      {loading ? (
        <div className="flex flex-1 items-center justify-center p-10 text-sm text-muted-foreground">
          Loading tasks...
        </div>
      ) : viewMode === "calendar" ? (
        <TodoCalendarView
          todos={todos}
          templates={templates}
          weekStart={weekStart}
          hideWeekends={settings.hideWeekends}
          dailyCapacityMin={settings.dailyCapacityMin}
          scrollToTodayKey={scrollToTodayKey}
          onAddQuick={async (title, isoDate) => {
            try {
              const created = await createTodo({
                title,
                status: "todo",
                priority: settings.defaultPriority,
                estimateMin: settings.defaultEstimateMin,
                dueLabel: isoDate,
              });
              setTodos((prev) => [created, ...prev]);
            } catch (err) {
              toast.error(getErrorMessage(err, "Failed to add task"));
            }
          }}
          onEditTodo={(todo) => {
            void materializePreviewTodo(todo).then((real) => {
              if (real) openEditDialog(real);
            });
          }}
          onToggleDone={(todo) => {
            void materializePreviewTodo(todo).then((real) => {
              if (real) {
                handleMoveTask(real, real.status === "done" ? "todo" : "done");
              }
            });
          }}
          onDeleteRequest={(todo) => {
            if (todo.id > 0) setDeleteTarget(todo);
          }}
          onMoveToDate={(todo, isoDate, status) => {
            const nextStatus = status ?? todo.status;
            if (todo.id > 0 && (todo.dueLabel !== isoDate || todo.status !== nextStatus)) {
              void applyUpdate(todo.id, {
                dueLabel: isoDate,
                status: nextStatus,
              });
            }
          }}
          onMoveUnfinishedToToday={() => void handleMoveUnfinishedToToday()}
          onReorderTask={(draggedId, targetId, position, targetIso) => {
            void handleReorderTask(draggedId, targetId, position, targetIso);
          }}
        />
      ) : (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto">
          <div className="min-w-[680px]">
            <div className="divide-y divide-border/60">
              {PRIORITIES.map((priority) => {
                const meta = PRIORITY_META[priority];
                const rowTasks = todos.filter((t) => t.priority === priority);

                return (
                  <section key={priority} className="px-5 py-4">
                    <div className="mb-3 flex items-center gap-2">
                      <span
                        className={cn(
                          "size-3 shrink-0 rounded-full border-[2.5px] bg-transparent",
                          meta.ringClass
                        )}
                      />
                      <h2 className="text-sm font-semibold text-foreground">
                        {meta.swimlaneTitle}
                      </h2>
                      <span className="text-xs text-muted-foreground">
                        {rowTasks.length}{" "}
                        {rowTasks.length === 1 ? "task" : "tasks"}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                      {STATUS_COLUMNS.map((col) => {
                        const key = cellKey(priority, col.id);
                        const cellTasks = rowTasks.filter(
                          (t) => t.status === col.id
                        );
                        const isOver = dropCell === key;

                        return (
                          <div
                            key={col.id}
                            aria-label={`${meta.swimlaneTitle} — ${col.label}`}
                            onDragOver={(e) => {
                              e.preventDefault();
                              if (dropCell !== key) setDropCell(key);
                            }}
                            onDragLeave={() => setDropCell(null)}
                            onDrop={(e) => handleDrop(e, priority, col.id)}
                            className={cn(
                              "flex min-h-28 flex-col gap-2 rounded-xl border p-2.5 transition-colors",
                              isOver
                                ? "border-[#9eb7e5] bg-[#9eb7e5]/10 ring-1 ring-[#9eb7e5]/40"
                                : "border-border/60 bg-muted/25 dark:bg-white/[0.02]"
                            )}
                          >
                            {cellTasks.map((task) => {
                              const isDone = task.status === "done";
                              return (
                                <article
                                  key={task.id}
                                  draggable
                                  onDragStart={(e) =>
                                    handleDragStart(e, task.id)
                                  }
                                  onDragEnd={() => {
                                    setDraggedId(null);
                                    setDropCell(null);
                                  }}
                                  onClick={() => openEditDialog(task)}
                                  className={cn(
                                    "group cursor-pointer rounded-lg border border-border/80 bg-card p-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-all hover:border-[#9eb7e5]/60",
                                    draggedId === task.id && "opacity-45"
                                  )}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <button
                                      type="button"
                                      aria-label={
                                        isDone
                                          ? "Mark as to do"
                                          : "Mark as done"
                                      }
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleMoveTask(
                                          task,
                                          isDone ? "todo" : "done"
                                        );
                                      }}
                                      className="mt-0.5 shrink-0 cursor-pointer text-muted-foreground hover:text-foreground"
                                    >
                                      {isDone ? (
                                        <CheckCircle2 className="size-3.5 text-emerald-500" />
                                      ) : (
                                        <Circle className="size-3.5" />
                                      )}
                                    </button>
                                    <p
                                      className={cn(
                                        "min-w-0 flex-1 text-xs leading-snug font-medium",
                                        isDone
                                          ? "text-muted-foreground line-through"
                                          : "text-card-foreground"
                                      )}
                                    >
                                      {task.title}
                                    </p>
                                  </div>

                                  <div className="mt-2 flex items-center justify-between gap-2 pl-5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {task.streak > 0 && (
                                        <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-amber-600 dark:text-amber-400">
                                          <Flame className="size-2.5" />
                                          {task.streak}d
                                        </span>
                                      )}
                                      {task.dueLabel && task.dueLabel !== "Completed" && (
                                        <span className="text-[10px] text-muted-foreground">
                                          {formatDueLabel(task.dueLabel)}
                                        </span>
                                      )}
                                      {task.estimateMin && (
                                        <span className="inline-flex items-center gap-0.5 text-[10px] text-muted-foreground">
                                          <Clock className="size-2.5" />
                                          {formatDuration(task.estimateMin)}
                                        </span>
                                      )}
                                    </div>

                                    <button
                                      type="button"
                                      aria-label="Delete task"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setDeleteTarget(task);
                                      }}
                                      className="cursor-pointer rounded p-0.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:bg-rose-500/10 hover:text-rose-500"
                                    >
                                      <Trash2 className="size-3" />
                                    </button>
                                  </div>
                                </article>
                              );
                            })}

                            {cellTasks.length === 0 && (
                              <button
                                type="button"
                                onClick={() => openAddDialog(priority, col.id)}
                                className="flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg border border-dashed border-border/50 p-2 text-[11px] text-muted-foreground/60 transition-colors hover:border-[#9eb7e5]/60 hover:text-foreground"
                              >
                                <Plus className="size-3" />
                                {col.label}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Task Dialog */}
      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) setEditingTodo(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editingTodo ? "Edit Task" : "Add Task"}</DialogTitle>
            <DialogDescription>
              {editingTodo
                ? "Update details, status, or priority for this task."
                : "Create a new task on your board."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1">
            <div className="space-y-1.5">
              <Label htmlFor="todo-form-title">Title</Label>
              <Input
                id="todo-form-title"
                autoFocus
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleSaveForm();
                }}
                placeholder="What needs to get done?"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="todo-form-desc">Notes</Label>
              <Textarea
                id="todo-form-desc"
                rows={3}
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                placeholder="Optional notes..."
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="todo-form-status">Status</Label>
                <Select
                  value={formStatus}
                  onValueChange={(value) => setFormStatus(value as TodoStatus)}
                >
                  <SelectTrigger id="todo-form-status" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    {STATUS_COLUMNS.map((col) => (
                      <SelectItem key={col.id} value={col.id}>
                        <span className={cn("size-2 rounded-full", col.dotClass)} />
                        <span>{col.label}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="todo-form-priority">Priority</Label>
                <Select
                  value={formPriority}
                  onValueChange={(value) =>
                    setFormPriority(value as TodoPriority)
                  }
                >
                  <SelectTrigger id="todo-form-priority" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    {PRIORITIES.map((priority) => (
                      <SelectItem key={priority} value={priority}>
                        <span
                          className={cn(
                            "size-2.5 shrink-0 rounded-full border-[2px] bg-transparent",
                            PRIORITY_META[priority].ringClass
                          )}
                        />
                        <span>{PRIORITY_META[priority].label}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="todo-form-due">Due</Label>
                <DueDatePicker
                  id="todo-form-due"
                  value={formDueLabel}
                  onChange={setFormDueLabel}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="todo-form-estimate">Estimate</Label>
                <Input
                  id="todo-form-estimate"
                  value={formEstimate}
                  onChange={(e) => setFormEstimate(e.target.value)}
                  placeholder="15m or 1h 30m"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="todo-form-reminder">Reminder time</Label>
              <ReminderTimePicker
                id="todo-form-reminder"
                value={formReminderTime}
                onChange={setFormReminderTime}
                enabled={formReminderEnabled}
                onEnabledChange={setFormReminderEnabled}
              />
            </div>
          </div>

          <DialogFooter className="flex items-center justify-between sm:justify-between">
            {editingTodo ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="cursor-pointer text-rose-600 hover:bg-rose-500/10 hover:text-rose-600 dark:text-rose-400"
                onClick={() => setDeleteTarget(editingTodo)}
              >
                <Trash2 className="size-3.5" />
                Delete
              </Button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={
                  saving ||
                  !formTitle.trim() ||
                  (formReminderEnabled &&
                    !parseReminderTime(formReminderTime))
                }
                onClick={() => void handleSaveForm()}
              >
                {editingTodo ? "Save" : "Add task"}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete task?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget
                ? `"${deleteTarget.title}" will be permanently removed.`
                : "This task will be permanently removed."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-rose-600 text-white hover:bg-rose-700"
              onClick={() => {
                if (!deleteTarget) return;
                const targetId = deleteTarget.id;
                setDeleteTarget(null);
                void handleDelete(targetId);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
