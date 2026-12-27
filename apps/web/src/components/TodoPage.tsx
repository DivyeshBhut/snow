import { useEffect, useState, type DragEvent } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Menu,
  Plus,
} from "lucide-react";
import { toast } from "sonner";
import { TodoBoardView } from "@/components/todo/TodoBoardView";
import {
  TodoCalendarView,
  getStartOfWeek,
  toIsoDateLocal,
} from "@/components/todo/TodoCalendarView";
import { TodoFormDialog } from "@/components/todo/TodoFormDialog";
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
    setDialogOpen(true);
  }

  async function materializeScheduledTodo(
    templateId: number,
    dateIso: string
  ): Promise<Todo | null> {
    try {
      await syncDailyTodos(dateIso);
      const rows = await listTodos();
      setTodos(rows);
      return (
        rows.find(
          (row) =>
            row.templateId === templateId && row.templateDate === dateIso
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
    setSaving(true);

    const estimateMin = parseDurationMinutes(formEstimate);
    const hasReminder = Boolean(parseReminderTime(formReminderTime));

    const payload = {
      title,
      description: formDescription,
      status: formStatus,
      priority: formPriority,
      dueLabel: formDueLabel.trim(),
      estimateMin,
      reminderTime: hasReminder ? formReminderTime : null,
      reminderEnabled: hasReminder,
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

          <div className="app-no-drag inline-flex items-center rounded-lg border border-border/70 bg-muted/50 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("board")}
              className={cn(
                "flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                viewMode === "board"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Columns3 className="size-3.5" />
              Board
            </button>
            <button
              type="button"
              onClick={() => setViewMode("calendar")}
              className={cn(
                "flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                viewMode === "calendar"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <CalendarDays className="size-3.5" />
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
          onEditTodo={openEditDialog}
          onToggleDone={(todo) =>
            handleMoveTask(todo, todo.status === "done" ? "todo" : "done")
          }
          onMaterializeScheduled={(tpl, dateIso, action) => {
            void materializeScheduledTodo(tpl.id, dateIso).then((real) => {
              if (!real) return;
              if (action === "edit") {
                openEditDialog(real);
              } else {
                handleMoveTask(real, real.status === "done" ? "todo" : "done");
              }
            });
          }}
          onDeleteRequest={(todo) => setDeleteTarget(todo)}
          onMoveToDate={(todo, isoDate, status) => {
            const nextStatus = status ?? todo.status;
            if (todo.dueLabel !== isoDate || todo.status !== nextStatus) {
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
        <TodoBoardView
          todos={todos}
          draggedId={draggedId}
          dropCell={dropCell}
          cellKey={cellKey}
          onSetDropCell={setDropCell}
          onSetDraggedId={setDraggedId}
          onDragStart={handleDragStart}
          onDrop={handleDrop}
          onOpenEditDialog={openEditDialog}
          onOpenAddDialog={openAddDialog}
          onMoveTask={(task, status) => void handleMoveTask(task, status)}
          onDeleteRequest={setDeleteTarget}
        />
      )}

      <TodoFormDialog
        open={dialogOpen}
        editingTodo={editingTodo}
        saving={saving}
        title={formTitle}
        description={formDescription}
        status={formStatus}
        priority={formPriority}
        dueLabel={formDueLabel}
        estimate={formEstimate}
        reminderTime={formReminderTime}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) setEditingTodo(null);
        }}
        onTitleChange={setFormTitle}
        onDescriptionChange={setFormDescription}
        onStatusChange={setFormStatus}
        onPriorityChange={setFormPriority}
        onDueLabelChange={setFormDueLabel}
        onEstimateChange={setFormEstimate}
        onReminderTimeChange={setFormReminderTime}
        onSave={() => void handleSaveForm()}
        onDeleteRequest={setDeleteTarget}
      />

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
