import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from "react";
import {
  Calendar,
  CalendarArrowDown,
  CalendarArrowUp,
  Check,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  FileText,
  GripVertical,
  History,
  Inbox,
  Menu,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { TaskReportsView } from "@/components/TaskReportsView";
import { WindowControls } from "@/components/WindowControls";
import type { TaskId } from "@/lib/ids";
import {
  createTask,
  createTaskSubtask,
  deleteTask,
  deleteTaskSubtask,
  listTasks,
  reorderTasks,
  updateTask,
  updateTaskSubtask,
  type Task,
  type UpdateTaskInput,
} from "@/lib/tasksApi";
import { cn } from "@/lib/utils";

type RailView = "today" | "later" | "log" | "reports";

interface TaskPageProps {
  onOpenMobileNav?: () => void;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const URL_RE = /https?:\/\/[^\s<>"')]+/gi;

function toLocalIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getErrorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

function extractUrls(text: string): string[] {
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

function shortUrlLabel(url: string): string {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname === "/" ? "" : parsed.pathname;
    const combined = `${parsed.hostname}${path}`;
    return combined.length > 42 ? `${combined.slice(0, 41)}…` : combined;
  } catch {
    return url.length > 42 ? `${url.slice(0, 41)}…` : url;
  }
}

function getTaskCompletedDate(task: Task, fallbackIso: string): string {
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

function isLaterTask(task: Task): boolean {
  return task.dueLabel.trim().toLowerCase() === "later";
}

function formatDateHeading(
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

function formatShortDate(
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

function formatMonthHeading(monthKey: string): string {
  const [y = 2026, m = 1] = monthKey.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });
}

function PaperCheck({
  checked,
  onClick,
  label,
  small = false,
}: {
  checked: boolean;
  onClick: () => void;
  label: string;
  small?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="group/check -m-1.5 flex shrink-0 cursor-pointer items-center justify-center rounded-full p-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6b8fd4]/40"
    >
      <span
        className={cn(
          "flex items-center justify-center rounded-full border-[1.6px] transition-all duration-150 group-active/check:scale-90",
          small ? "size-[18px]" : "size-[21px]",
          checked
            ? "border-[#6b8fd4] bg-[#6b8fd4] text-white dark:border-[#9eb7e5] dark:bg-[#9eb7e5] dark:text-[#14171d]"
            : "border-muted-foreground/45 group-hover/check:border-[#6b8fd4] group-hover/check:bg-[#6b8fd4]/10 dark:group-hover/check:border-[#9eb7e5] dark:group-hover/check:bg-[#9eb7e5]/10"
        )}
      >
        {checked && (
          <Check className={small ? "size-3" : "size-3.5"} strokeWidth={2.75} />
        )}
      </span>
    </button>
  );
}

function AutoTextarea({
  value,
  isOpen,
  onChange,
  placeholder,
}: {
  value: string;
  isOpen: boolean;
  onChange: (next: string) => void;
  placeholder: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !isOpen) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value, isOpen]);

  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="block w-full resize-none overflow-hidden bg-transparent pb-2 text-[13.5px] leading-snug text-muted-foreground outline-none placeholder:text-muted-foreground/45"
    />
  );
}

export function TaskPage({ onOpenMobileNav }: TaskPageProps) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<RailView>("today");
  const [draft, setDraft] = useState("");
  const [openTaskId, setOpenTaskId] = useState<TaskId | null>(null);
  const [stepDraft, setStepDraft] = useState<Record<number, string>>({});
  const [editingStep, setEditingStep] = useState<{
    taskId: TaskId;
    stepId: number;
    value: string;
    original: string;
  } | null>(null);
  const [openMonths, setOpenMonths] = useState<Set<string>>(
    () => new Set([toLocalIsoDate(new Date()).slice(0, 7)])
  );
  const [dragId, setDragId] = useState<TaskId | null>(null);
  const [dragOverId, setDragOverId] = useState<TaskId | null>(null);
  const [railDropTarget, setRailDropTarget] = useState<
    "today" | "later" | null
  >(null);
  const [logDrag, setLogDrag] = useState<
    | { kind: "task"; taskId: TaskId; fromDate: string }
    | { kind: "step"; parentTaskId: TaskId; stepId: number; fromDate: string }
    | null
  >(null);
  const [logDropDate, setLogDropDate] = useState<string | null>(null);

  const pendingPatchTimersRef = useRef<Map<string, number>>(new Map());
  const savedTitlesRef = useRef<Map<TaskId, string>>(new Map());
  const captureInputRef = useRef<HTMLInputElement>(null);

  const now = new Date();
  const todayIso = toLocalIsoDate(now);
  const yesterday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - 1
  );
  const yesterdayIso = toLocalIsoDate(yesterday);
  const dayNum = now.getDate();
  const weekday = now.toLocaleDateString(undefined, { weekday: "long" });
  const monthName = now.toLocaleDateString(undefined, { month: "long" });

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const rows = await listTasks();
        if (!cancelled) {
          setTasks(rows);
          for (const row of rows) {
            savedTitlesRef.current.set(row.id, row.title);
          }
        }
      } catch (err) {
        if (!cancelled) {
          toast.error(getErrorMessage(err, "Failed to load tasks"));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [todayIso]);

  // Keyboard flow: N / / focuses quick add, 1/2/3 switches views, Esc closes
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target;
      const inEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLElement && target.isContentEditable);

      if (e.key === "Escape") {
        if (editingStep) {
          setEditingStep(null);
        } else {
          setOpenTaskId(null);
        }
        if (target instanceof HTMLElement) target.blur();
        return;
      }

      if (inEditable || e.metaKey || e.ctrlKey || e.altKey) return;

      if ((e.key === "n" || e.key === "/") && view !== "log" && view !== "reports") {
        e.preventDefault();
        captureInputRef.current?.focus();
      } else if (e.key === "1") {
        setView("today");
      } else if (e.key === "2") {
        setView("later");
      } else if (e.key === "3") {
        setView("log");
      } else if (e.key === "4") {
        setView("reports");
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [view, editingStep]);

  // Click outside an open task to collapse it (ignore toasts and dialogs)
  useEffect(() => {
    if (openTaskId === null) return;
    function onPointerDown(e: MouseEvent) {
      const target = e.target;
      if (!(target instanceof Element)) return;
      if (
        target.closest('[data-open-task="true"]') ||
        target.closest("[data-sonner-toaster]") ||
        target.closest('[role="dialog"]') ||
        target.closest('[role="alertdialog"]')
      ) {
        return;
      }
      setOpenTaskId(null);
      setEditingStep(null);
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [openTaskId]);

  useEffect(() => {
    const timers = pendingPatchTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  function clearPendingTimer(key: string) {
    const existing = pendingPatchTimersRef.current.get(key);
    if (existing !== undefined) {
      window.clearTimeout(existing);
      pendingPatchTimersRef.current.delete(key);
    }
  }

  function schedulePatch(
    id: TaskId,
    fieldKey: "title" | "description",
    patch: UpdateTaskInput
  ) {
    setTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, ...patch } : t))
    );
    const key = `${id}:${fieldKey}`;
    clearPendingTimer(key);

    // Do not send blank titles to the API; restore on blur instead
    if (fieldKey === "title" && !patch.title?.trim()) {
      return;
    }

    const timer = window.setTimeout(() => {
      pendingPatchTimersRef.current.delete(key);
      void updateTask(id, patch)
        .then((updated) => {
          savedTitlesRef.current.set(id, updated.title);
          setTasks((prev) =>
            prev.map((t) =>
              t.id === id
                ? {
                    ...updated,
                    title: fieldKey === "title" ? t.title : updated.title,
                    description:
                      fieldKey === "description"
                        ? t.description
                        : updated.description,
                  }
                : t
            )
          );
        })
        .catch((err) => {
          toast.error(getErrorMessage(err, "Failed to save changes"));
        });
    }, 350);
    pendingPatchTimersRef.current.set(key, timer);
  }

  function handleTitleBlur(task: Task) {
    const trimmed = task.title.trim();
    if (!trimmed) {
      clearPendingTimer(`${task.id}:title`);
      const restored = savedTitlesRef.current.get(task.id) ?? "Untitled";
      setTasks((prev) =>
        prev.map((t) => (t.id === task.id ? { ...t, title: restored } : t))
      );
      return;
    }
    if (trimmed !== task.title) {
      schedulePatch(task.id, "title", { title: trimmed });
    }
  }

  async function applyUpdate(id: TaskId, patch: UpdateTaskInput) {
    const prevSnapshot = tasks;
    setTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, ...patch } : t))
    );
    try {
      const updated = await updateTask(id, patch);
      savedTitlesRef.current.set(id, updated.title);
      setTasks((prev) => prev.map((t) => (t.id === id ? updated : t)));
      return updated;
    } catch (err) {
      setTasks(prevSnapshot);
      toast.error(getErrorMessage(err, "Failed to update task"));
      return null;
    }
  }

  async function handleAddTask(e: FormEvent, bucket: "today" | "later") {
    e.preventDefault();
    const title = draft.trim();
    if (!title) return;
    setDraft("");
    try {
      const created = await createTask({
        title,
        dueLabel: bucket === "later" ? "Later" : todayIso,
        status: "todo",
      });
      savedTitlesRef.current.set(created.id, created.title);
      setTasks((prev) => [created, ...prev]);
    } catch (err) {
      setDraft(title);
      toast.error(getErrorMessage(err, "Failed to create task"));
    }
  }

  async function handleToggleTask(task: Task) {
    const isDone = task.status === "done";
    const prevStatus = task.status;
    const prevCompletedDate = task.completedDate;
    const updated = await applyUpdate(task.id, {
      status: isDone ? "todo" : "done",
      completedDate: isDone ? null : todayIso,
    });
    if (updated && !isDone) {
      toast(`Completed · ${task.title}`, {
        duration: 4000,
        action: {
          label: "Undo",
          onClick: () => {
            const restorePatch: UpdateTaskInput = {
              status: prevStatus,
              completedDate: prevCompletedDate ?? null,
            };
            setTasks((prev) =>
              prev.map((t) =>
                t.id === task.id ? { ...t, ...restorePatch } : t
              )
            );
            void updateTask(task.id, restorePatch)
              .then((restored) => {
                savedTitlesRef.current.set(restored.id, restored.title);
                setTasks((prev) =>
                  prev.map((t) => (t.id === restored.id ? restored : t))
                );
              })
              .catch((err) => {
                setTasks((prev) =>
                  prev.map((t) => (t.id === task.id ? updated : t))
                );
                toast.error(getErrorMessage(err, "Failed to undo completion"));
              });
          },
        },
      });
    }
  }

  async function handleDeleteTask(task: Task) {
    clearPendingTimer(`${task.id}:title`);
    clearPendingTimer(`${task.id}:description`);
    const prevSnapshot = tasks;
    setTasks((prev) => prev.filter((t) => t.id !== task.id));
    if (openTaskId === task.id) setOpenTaskId(null);
    try {
      await deleteTask(task.id);
      toast(`Deleted · ${task.title}`, {
        duration: 4000,
        action: {
          label: "Undo",
          onClick: () => {
            void restoreDeletedTask(task);
          },
        },
      });
    } catch (err) {
      setTasks(prevSnapshot);
      toast.error(getErrorMessage(err, "Failed to delete task"));
    }
  }

  async function restoreDeletedTask(deleted: Task) {
    try {
      const recreated = await createTask({
        title: deleted.title,
        description: deleted.description,
        status: deleted.status,
        priority: deleted.priority,
        tags: deleted.tags,
        dueLabel: deleted.dueLabel,
        pinned: deleted.pinned,
        estimateMin: deleted.estimateMin,
        completedDate: deleted.completedDate,
      });
      const restoredSteps = [];
      for (const st of deleted.subtasks) {
        const createdStep = await createTaskSubtask(recreated.id, st.title);
        if (st.done) {
          const updatedStep = await updateTaskSubtask(
            recreated.id,
            createdStep.id,
            {
              done: true,
              completedDate: st.completedDate ?? null,
            }
          );
          restoredSteps.push(updatedStep);
        } else {
          restoredSteps.push(createdStep);
        }
      }
      const hydrated: Task = { ...recreated, subtasks: restoredSteps };
      savedTitlesRef.current.set(hydrated.id, hydrated.title);
      setTasks((prev) => [hydrated, ...prev]);
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to undo delete"));
    }
  }

  async function handleAddStep(e: FormEvent, taskId: TaskId) {
    e.preventDefault();
    const title = (stepDraft[taskId] ?? "").trim();
    if (!title) return;
    setStepDraft((prev) => ({ ...prev, [taskId]: "" }));
    try {
      const created = await createTaskSubtask(taskId, title);
      setTasks((prev) =>
        prev.map((t) =>
          t.id === taskId ? { ...t, subtasks: [...t.subtasks, created] } : t
        )
      );
    } catch (err) {
      setStepDraft((prev) => ({ ...prev, [taskId]: title }));
      toast.error(getErrorMessage(err, "Failed to add step"));
    }
  }

  async function handleToggleStep(
    taskId: TaskId,
    subtaskId: number,
    currentlyDone: boolean
  ) {
    const nextDone = !currentlyDone;
    const nextDate = nextDone ? todayIso : null;
    const prevSnapshot = tasks;
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId
          ? {
              ...t,
              subtasks: t.subtasks.map((s) =>
                s.id === subtaskId
                  ? { ...s, done: nextDone, completedDate: nextDate }
                  : s
              ),
            }
          : t
      )
    );
    try {
      const updated = await updateTaskSubtask(taskId, subtaskId, {
        done: nextDone,
        completedDate: nextDate,
      });
      setTasks((prev) =>
        prev.map((t) =>
          t.id === taskId
            ? {
                ...t,
                subtasks: t.subtasks.map((s) =>
                  s.id === subtaskId ? updated : s
                ),
              }
            : t
        )
      );
    } catch (err) {
      setTasks(prevSnapshot);
      toast.error(getErrorMessage(err, "Failed to update step"));
    }
  }

  async function commitStepEdit() {
    if (!editingStep) return;
    const { taskId, stepId, value, original } = editingStep;
    setEditingStep(null);
    const trimmed = value.trim();
    if (!trimmed || trimmed === original) return;

    const prevSnapshot = tasks;
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId
          ? {
              ...t,
              subtasks: t.subtasks.map((s) =>
                s.id === stepId ? { ...s, title: trimmed } : s
              ),
            }
          : t
      )
    );
    try {
      const updated = await updateTaskSubtask(taskId, stepId, {
        title: trimmed,
      });
      setTasks((prev) =>
        prev.map((t) =>
          t.id === taskId
            ? {
                ...t,
                subtasks: t.subtasks.map((s) =>
                  s.id === stepId ? updated : s
                ),
              }
            : t
        )
      );
    } catch (err) {
      setTasks(prevSnapshot);
      toast.error(getErrorMessage(err, "Failed to update step"));
    }
  }

  async function handleDeleteStep(taskId: TaskId, subtaskId: number) {
    const parent = tasks.find((t) => t.id === taskId);
    const removed = parent?.subtasks.find((s) => s.id === subtaskId);
    const prevSnapshot = tasks;
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId
          ? { ...t, subtasks: t.subtasks.filter((s) => s.id !== subtaskId) }
          : t
      )
    );
    try {
      await deleteTaskSubtask(taskId, subtaskId);
      if (removed) {
        toast(`Removed · ${removed.title}`, {
          duration: 4000,
          action: {
            label: "Undo",
            onClick: () => {
              void (async () => {
                try {
                  const recreated = await createTaskSubtask(
                    taskId,
                    removed.title
                  );
                  const finalStep = removed.done
                    ? await updateTaskSubtask(taskId, recreated.id, {
                        done: true,
                        completedDate: removed.completedDate ?? null,
                      })
                    : recreated;
                  setTasks((prev) =>
                    prev.map((t) =>
                      t.id === taskId
                        ? { ...t, subtasks: [...t.subtasks, finalStep] }
                        : t
                    )
                  );
                } catch {
                  toast.error("Failed to restore step");
                }
              })();
            },
          },
        });
      }
    } catch (err) {
      setTasks(prevSnapshot);
      toast.error(getErrorMessage(err, "Failed to delete step"));
    }
  }

  async function handleDropOnRail(
    e: DragEvent<HTMLButtonElement>,
    bucket: "today" | "later"
  ) {
    e.preventDefault();
    const id = dragId;
    setDragId(null);
    setDragOverId(null);
    setRailDropTarget(null);
    if (id === null) return;

    const task = tasks.find((t) => t.id === id);
    if (!task || task.status === "done") return;

    const currentlyLater = isLaterTask(task);
    if (
      (bucket === "later" && currentlyLater) ||
      (bucket === "today" && !currentlyLater)
    ) {
      return;
    }

    const prevDueLabel = task.dueLabel;
    const nextDueLabel = bucket === "later" ? "Later" : todayIso;
    const updated = await applyUpdate(task.id, { dueLabel: nextDueLabel });
    if (updated) {
      toast(`Moved to ${bucket === "later" ? "Later" : "Today"}`, {
        duration: 4000,
        action: {
          label: "Undo",
          onClick: () => {
            setTasks((prev) =>
              prev.map((t) =>
                t.id === task.id ? { ...t, dueLabel: prevDueLabel } : t
              )
            );
            void updateTask(task.id, { dueLabel: prevDueLabel })
              .then((restored) => {
                setTasks((prev) =>
                  prev.map((t) => (t.id === restored.id ? restored : t))
                );
              })
              .catch((err) => {
                setTasks((prev) =>
                  prev.map((t) => (t.id === task.id ? updated : t))
                );
                toast.error(getErrorMessage(err, "Failed to undo move"));
              });
          },
        },
      });
    }
  }

  async function handleLogDropOnDate(
    e: DragEvent<HTMLDivElement>,
    targetIso: string
  ) {
    e.preventDefault();
    const dragging = logDrag;
    setLogDrag(null);
    setLogDropDate(null);
    if (!dragging || dragging.fromDate === targetIso) return;

    const targetLabel = formatDateHeading(targetIso, todayIso, yesterdayIso);

    if (dragging.kind === "task") {
      const { taskId, fromDate } = dragging;
      const updated = await applyUpdate(taskId, { completedDate: targetIso });
      if (updated) {
        toast(`Moved to ${targetLabel}`, {
          duration: 4000,
          action: {
            label: "Undo",
            onClick: () => {
              setTasks((prev) =>
                prev.map((t) =>
                  t.id === taskId ? { ...t, completedDate: fromDate } : t
                )
              );
              void updateTask(taskId, { completedDate: fromDate })
                .then((restored) => {
                  setTasks((prev) =>
                    prev.map((t) => (t.id === restored.id ? restored : t))
                  );
                })
                .catch((err) => {
                  setTasks((prev) =>
                    prev.map((t) => (t.id === taskId ? updated : t))
                  );
                  toast.error(getErrorMessage(err, "Failed to undo move"));
                });
            },
          },
        });
      }
      return;
    }

    const { parentTaskId, stepId, fromDate } = dragging;
    setTasks((prev) =>
      prev.map((t) =>
        t.id === parentTaskId
          ? {
              ...t,
              subtasks: t.subtasks.map((s) =>
                s.id === stepId ? { ...s, completedDate: targetIso } : s
              ),
            }
          : t
      )
    );
    try {
      await updateTaskSubtask(parentTaskId, stepId, {
        completedDate: targetIso,
      });
      toast(`Moved to ${targetLabel}`, {
        duration: 4000,
        action: {
          label: "Undo",
          onClick: () => {
            setTasks((prev) =>
              prev.map((t) =>
                t.id === parentTaskId
                  ? {
                      ...t,
                      subtasks: t.subtasks.map((s) =>
                        s.id === stepId ? { ...s, completedDate: fromDate } : s
                      ),
                    }
                  : t
              )
            );
            void updateTaskSubtask(parentTaskId, stepId, {
              completedDate: fromDate,
            }).catch((err) => {
              setTasks((prev) =>
                prev.map((t) =>
                  t.id === parentTaskId
                    ? {
                        ...t,
                        subtasks: t.subtasks.map((s) =>
                          s.id === stepId
                            ? { ...s, completedDate: targetIso }
                            : s
                        ),
                      }
                    : t
                )
              );
              toast.error(getErrorMessage(err, "Failed to undo move"));
            });
          },
        },
      });
    } catch (err) {
      setTasks((prev) =>
        prev.map((t) =>
          t.id === parentTaskId
            ? {
                ...t,
                subtasks: t.subtasks.map((s) =>
                  s.id === stepId ? { ...s, completedDate: fromDate } : s
                ),
              }
            : t
        )
      );
      toast.error(getErrorMessage(err, "Failed to move step"));
    }
  }

  function handleDragStart(e: DragEvent<HTMLDivElement>, id: TaskId) {
    setDragId(id);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", String(id));
  }

  async function handleDrop(e: DragEvent<HTMLDivElement>, targetId: TaskId) {
    e.preventDefault();
    const fromId = dragId;
    setDragId(null);
    setDragOverId(null);
    if (fromId === null || fromId === targetId) return;

    const fromIdx = tasks.findIndex((t) => t.id === fromId);
    const toIdx = tasks.findIndex((t) => t.id === targetId);
    if (fromIdx < 0 || toIdx < 0) return;

    const prevSnapshot = tasks;
    const next = [...tasks];
    const [moved] = next.splice(fromIdx, 1);
    if (!moved) return;
    next.splice(toIdx, 0, moved);
    setTasks(next);

    try {
      await reorderTasks(next.map((t) => t.id));
    } catch (err) {
      setTasks(prevSnapshot);
      toast.error(getErrorMessage(err, "Failed to reorder tasks"));
    }
  }

  const todayOpen = tasks.filter(
    (t) => t.status !== "done" && !isLaterTask(t)
  );
  const laterOpen = tasks.filter(
    (t) => t.status !== "done" && isLaterTask(t)
  );

  type LogEntry =
    | { kind: "task"; task: Task }
    | {
        kind: "step";
        parentTaskId: TaskId;
        parentTitle: string;
        parentIsLater: boolean;
        stepId: number;
        stepTitle: string;
      };

  const { allLogCount, monthEntries } = useMemo(() => {
    const monthMap = new Map<string, Map<string, LogEntry[]>>();
    let totalCount = 0;

    for (const task of tasks) {
      if (task.status === "done") {
        totalCount += 1;
        const dk = getTaskCompletedDate(task, todayIso);
        const mk = dk.slice(0, 7);
        const dm = monthMap.get(mk) ?? new Map<string, LogEntry[]>();
        const list = dm.get(dk) ?? [];
        list.push({ kind: "task", task });
        dm.set(dk, list);
        monthMap.set(mk, dm);
      } else {
        for (const s of task.subtasks) {
          if (!s.done || !s.completedDate || !ISO_DATE_RE.test(s.completedDate)) {
            continue;
          }
          totalCount += 1;
          const dk = s.completedDate;
          const mk = dk.slice(0, 7);
          const dm = monthMap.get(mk) ?? new Map<string, LogEntry[]>();
          const list = dm.get(dk) ?? [];
          list.push({
            kind: "step",
            parentTaskId: task.id,
            parentTitle: task.title,
            parentIsLater: isLaterTask(task),
            stepId: s.id,
            stepTitle: s.title,
          });
          dm.set(dk, list);
          monthMap.set(mk, dm);
        }
      }
    }

    const entries = Array.from(monthMap.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([mk, dm]) => ({
        monthKey: mk,
        dates: Array.from(dm.entries()).sort(([a], [b]) => b.localeCompare(a)),
        total: Array.from(dm.values()).reduce((sum, arr) => sum + arr.length, 0),
      }));

    return { allLogCount: totalCount, monthEntries: entries };
  }, [tasks, todayIso]);

  function renderTaskRow(task: Task, allowDrag: boolean, logDate?: string) {
    const isDone = task.status === "done";
    const isLater = isLaterTask(task);
    const isOpen = openTaskId === task.id;
    const doneSteps = task.subtasks.filter((s) => s.done).length;
    const totalSteps = task.subtasks.length;
    const isDropTarget = dragOverId === task.id && dragId !== task.id;
    const isLogDragging =
      logDate !== undefined &&
      logDrag?.kind === "task" &&
      logDrag.taskId === task.id;
    const canDragRow = (allowDrag || logDate !== undefined) && !isOpen;
    const noteUrls = isOpen ? extractUrls(task.description) : [];

    return (
      <div
        key={task.id}
        data-open-task={isOpen ? "true" : undefined}
        draggable={canDragRow}
        onDragStart={(e) => {
          if (!canDragRow) return;
          if (logDate !== undefined) {
            setLogDrag({ kind: "task", taskId: task.id, fromDate: logDate });
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", `task:${task.id}`);
          } else if (allowDrag) {
            handleDragStart(e, task.id);
          }
        }}
        onDragOver={(e) => {
          if (!allowDrag || dragId === null || dragId === task.id) return;
          e.preventDefault();
          if (dragOverId !== task.id) setDragOverId(task.id);
        }}
        onDragLeave={() => {
          if (dragOverId === task.id) setDragOverId(null);
        }}
        onDrop={(e) => {
          if (allowDrag) void handleDrop(e, task.id);
        }}
        onDragEnd={() => {
          setDragId(null);
          setDragOverId(null);
          setRailDropTarget(null);
          setLogDrag(null);
          setLogDropDate(null);
        }}
        className={cn(
          "group relative border-b border-border/35 transition-colors duration-200",
          isOpen
            ? "-mx-3 rounded-lg bg-foreground/[0.028] px-3 dark:bg-white/[0.03]"
            : "bg-transparent",
          (dragId === task.id || isLogDragging) && "opacity-35",
          isDropTarget &&
            "before:pointer-events-none before:absolute before:inset-x-0 before:-top-px before:h-[2px] before:rounded-full before:bg-[#6b8fd4] dark:before:bg-[#9eb7e5]"
        )}
      >
        <div
          onClick={() => setOpenTaskId(isOpen ? null : task.id)}
          className="relative flex cursor-pointer items-center gap-3.5 py-3.5"
        >
          {canDragRow && (
            <span
              className="pointer-events-none absolute -left-6 hidden size-5 cursor-grab items-center justify-center text-muted-foreground/35 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 active:cursor-grabbing sm:flex"
              aria-hidden="true"
            >
              <GripVertical className="size-3.5" />
            </span>
          )}

          <PaperCheck
            checked={isDone}
            onClick={() => void handleToggleTask(task)}
            label={isDone ? "Mark incomplete" : "Mark complete"}
          />

          <div className="min-w-0 flex-1">
            {isOpen ? (
              <input
                value={task.title}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) =>
                  schedulePatch(task.id, "title", { title: e.target.value })
                }
                onBlur={() => handleTitleBlur(task)}
                aria-label="Edit task title"
                className="block h-[22px] w-full bg-transparent text-[15px] leading-[22px] font-medium tracking-[-0.005em] text-foreground outline-none"
              />
            ) : (
              <span
                className={cn(
                  "block h-[22px] truncate text-[15px] leading-[22px] tracking-[-0.005em] transition-colors duration-200",
                  isDone
                    ? "text-muted-foreground/60 line-through"
                    : "text-foreground/95"
                )}
              >
                {task.title}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {totalSteps > 0 && !isOpen && (
              <span className="font-sans text-[12px] font-medium text-muted-foreground/70 tabular-nums">
                {doneSteps}/{totalSteps}
              </span>
            )}

            {isOpen && (
              <>
                {!isDone && (
                  <button
                    type="button"
                    title={isLater ? "Move to Today" : "Move to Later"}
                    aria-label={isLater ? "Move to Today" : "Move to Later"}
                    onClick={(e) => {
                      e.stopPropagation();
                      void applyUpdate(task.id, {
                        dueLabel: isLater ? todayIso : "Later",
                      });
                    }}
                    className="flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-muted hover:text-foreground"
                  >
                    {isLater ? (
                      <CalendarArrowUp className="size-4 text-[#6b8fd4] dark:text-[#9eb7e5]" />
                    ) : (
                      <CalendarArrowDown className="size-4" />
                    )}
                  </button>
                )}
                <button
                  type="button"
                  title="Delete task"
                  aria-label="Delete task"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleDeleteTask(task);
                  }}
                  className="flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label="Collapse task"
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpenTaskId(null);
                  }}
                  className="flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-muted hover:text-foreground"
                >
                  <ChevronUp className="size-4" />
                </button>
              </>
            )}
          </div>
        </div>

        <div
          className={cn(
            "grid will-change-[grid-template-rows] transition-[grid-template-rows] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]",
            isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
          )}
        >
          <div className="overflow-hidden">
            <div
              className={cn(
                "pb-3.5 pl-[35px] pr-1 transition-opacity duration-150",
                isOpen ? "opacity-100" : "opacity-0"
              )}
            >
              <AutoTextarea
                value={task.description}
                isOpen={isOpen}
                onChange={(next) =>
                  schedulePatch(task.id, "description", { description: next })
                }
                placeholder="Notes"
              />

              {noteUrls.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {noteUrls.map((url) => (
                    <a
                      key={url}
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex max-w-full items-center gap-1 rounded-md bg-[#6b8fd4]/10 px-2 py-0.5 text-[11.5px] font-medium text-[#4f72b5] transition-colors hover:bg-[#6b8fd4]/20 dark:bg-[#9eb7e5]/10 dark:text-[#9eb7e5] dark:hover:bg-[#9eb7e5]/20"
                    >
                      <ExternalLink className="size-3 shrink-0" />
                      <span className="truncate">{shortUrlLabel(url)}</span>
                    </a>
                  ))}
                </div>
              )}

              {task.subtasks.length > 0 && (
                <div className="mb-1 space-y-0.5 border-l border-border/70 pl-3.5">
                  {task.subtasks.map((s) => (
                    <div
                      key={s.id}
                      className="group/s flex items-center gap-2.5 py-1"
                    >
                      <PaperCheck
                        small
                        checked={s.done}
                        onClick={() =>
                          void handleToggleStep(task.id, s.id, s.done)
                        }
                        label={s.done ? "Uncheck step" : "Check step"}
                      />
                      {editingStep?.taskId === task.id &&
                      editingStep.stepId === s.id ? (
                        <input
                          autoFocus
                          value={editingStep.value}
                          aria-label="Edit step title"
                          onChange={(e) =>
                            setEditingStep((prev) =>
                              prev ? { ...prev, value: e.target.value } : null
                            )
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void commitStepEdit();
                            } else if (e.key === "Escape") {
                              e.preventDefault();
                              e.stopPropagation();
                              setEditingStep(null);
                            }
                          }}
                          onBlur={() => void commitStepEdit()}
                          className="min-w-0 flex-1 bg-transparent text-[13.5px] text-foreground outline-none"
                        />
                      ) : (
                        <span
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingStep({
                              taskId: task.id,
                              stepId: s.id,
                              value: s.title,
                              original: s.title,
                            });
                          }}
                          title="Click to edit step"
                          className={cn(
                            "min-w-0 flex-1 cursor-text text-[13.5px] transition-colors",
                            s.done
                              ? "text-muted-foreground/55 line-through"
                              : "text-foreground/90"
                          )}
                        >
                          {s.title}
                        </span>
                      )}
                      {s.done && s.completedDate && (
                        <span className="shrink-0 font-sans text-[11.5px] text-muted-foreground/60 tabular-nums">
                          {formatShortDate(
                            s.completedDate,
                            todayIso,
                            yesterdayIso
                          )}
                        </span>
                      )}
                      <button
                        type="button"
                        aria-label="Delete step"
                        onClick={() => void handleDeleteStep(task.id, s.id)}
                        className="cursor-pointer rounded p-0.5 text-muted-foreground/60 opacity-0 transition-opacity group-hover/s:opacity-100 hover:text-destructive"
                      >
                        <X className="size-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <form
                onSubmit={(e) => void handleAddStep(e, task.id)}
                className="flex items-center gap-2.5 py-1"
              >
                <Plus className="size-3.5 shrink-0 text-muted-foreground/50" />
                <input
                  value={stepDraft[task.id] ?? ""}
                  onChange={(e) =>
                    setStepDraft((prev) => ({
                      ...prev,
                      [task.id]: e.target.value,
                    }))
                  }
                  placeholder="Add step…"
                  className="w-full bg-transparent text-[13.5px] text-foreground outline-none placeholder:text-muted-foreground/45"
                />
              </form>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 bg-background print:block print:h-auto print:bg-white">
      {/* Calm internal rail */}
      <aside className="hidden w-[224px] shrink-0 flex-col border-r border-border/40 bg-muted/15 px-3.5 py-6 sm:flex print:hidden">
        <div className="space-y-1">
          {(
            [
              {
                id: "today",
                label: "Today",
                icon: Calendar,
                count: todayOpen.length,
              },
              {
                id: "later",
                label: "Later",
                icon: Inbox,
                count: laterOpen.length,
              },
              {
                id: "log",
                label: "Logbook",
                icon: History,
                count: allLogCount,
              },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            const isDropBucket = item.id === "today" || item.id === "later";
            const isRailHover = isDropBucket && railDropTarget === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                onDragOver={(e) => {
                  if (!isDropBucket || dragId === null) return;
                  e.preventDefault();
                  if (railDropTarget !== item.id) setRailDropTarget(item.id);
                }}
                onDragLeave={() => {
                  if (isDropBucket && railDropTarget === item.id) {
                    setRailDropTarget(null);
                  }
                }}
                onDrop={(e) => {
                  if (item.id === "today" || item.id === "later") {
                    void handleDropOnRail(e, item.id);
                  }
                }}
                className={cn(
                  "flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-[14.5px] transition-colors",
                  isRailHover
                    ? "bg-[#6b8fd4]/15 font-medium text-[#4f72b5] ring-1 ring-[#6b8fd4]/45 dark:bg-[#9eb7e5]/15 dark:text-[#9eb7e5] dark:ring-[#9eb7e5]/45"
                    : active
                      ? "bg-foreground/[0.08] font-medium text-foreground"
                      : "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground"
                )}
              >
                <Icon
                  className={cn(
                    "size-[18px] shrink-0",
                    active && item.id === "today"
                      ? "text-[#6b8fd4] dark:text-[#9eb7e5]"
                      : ""
                  )}
                />
                <span className="flex-1 text-left">{item.label}</span>
                {item.count > 0 && (
                  <span className="font-sans text-[13px] font-medium opacity-60 tabular-nums">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setView("reports")}
            className={cn(
              "flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-[14.5px] transition-colors",
              view === "reports"
                ? "bg-foreground/[0.08] font-medium text-foreground"
                : "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground"
            )}
          >
            <FileText className="size-[18px] shrink-0" />
            <span className="flex-1 text-left">Reports</span>
          </button>
        </div>
      </aside>

      {/* Open borderless canvas */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="app-drag flex h-11 shrink-0 items-center justify-between px-4 print:hidden">
          <div className="app-no-drag flex items-center gap-2 sm:hidden">
            {onOpenMobileNav && (
              <button
                type="button"
                onClick={onOpenMobileNav}
                aria-label="Open navigation"
                className="flex size-8 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
              >
                <Menu className="size-4" />
              </button>
            )}
            {(["today", "later", "log", "reports"] as const).map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => setView(id)}
                className={cn(
                  "cursor-pointer px-2 py-1 text-xs capitalize",
                  view === id
                    ? "font-medium text-foreground"
                    : "text-muted-foreground"
                )}
              >
                {id === "log" ? "Logbook" : id}
              </button>
            ))}
          </div>
          <div className="hidden sm:block" />
          <div className="app-no-drag">
            <WindowControls />
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-8 py-6 pb-20 sm:px-14 print:overflow-visible print:p-0">
          {view === "reports" ? (
            loading ? (
              <p className="mx-auto max-w-[660px] py-12 text-sm text-muted-foreground">
                Loading…
              </p>
            ) : (
              <TaskReportsView tasks={tasks} todayIso={todayIso} />
            )
          ) : (
          <div className="mx-auto max-w-[620px]">
            {loading ? (
              <p className="py-12 text-sm text-muted-foreground">Loading…</p>
            ) : view === "today" ? (
              <>
                <div className="mb-8 flex items-end gap-4">
                  <span className="font-sans text-[48px] leading-none font-semibold tracking-[-0.03em] text-[#6b8fd4] tabular-nums dark:text-[#9eb7e5]">
                    {dayNum}
                  </span>
                  <div className="pb-1">
                    <h1 className="text-[20px] leading-tight font-semibold tracking-tight text-foreground">
                      Today
                    </h1>
                    <p className="text-[13px] text-muted-foreground">
                      {weekday}, {monthName}
                    </p>
                  </div>
                </div>

                <div>
                  {todayOpen.map((task) => renderTaskRow(task, true))}
                  {todayOpen.length === 0 && (
                    <p className="py-10 text-sm text-muted-foreground">
                      Nothing left for today.
                    </p>
                  )}
                </div>

                <form
                  onSubmit={(e) => void handleAddTask(e, "today")}
                  className="mt-2 flex items-center gap-3.5 py-3.5"
                >
                  <span className="flex size-[21px] shrink-0 items-center justify-center rounded-full border border-dashed border-muted-foreground/35 text-muted-foreground/60">
                    <Plus className="size-3.5" />
                  </span>
                  <input
                    ref={captureInputRef}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="New task"
                    className="w-full bg-transparent text-[15px] text-foreground outline-none placeholder:text-muted-foreground/45"
                  />
                </form>
              </>
            ) : view === "later" ? (
              <>
                <div className="mb-8">
                  <h1 className="text-[28px] font-semibold tracking-tight text-foreground">
                    Later
                  </h1>
                  <p className="mt-1 text-[13px] text-muted-foreground">
                    Waiting quietly until you move them to Today.
                  </p>
                </div>

                <div>
                  {laterOpen.map((task) => renderTaskRow(task, true))}
                  {laterOpen.length === 0 && (
                    <p className="py-10 text-sm text-muted-foreground">
                      Nothing parked here yet.
                    </p>
                  )}
                </div>

                <form
                  onSubmit={(e) => void handleAddTask(e, "later")}
                  className="mt-2 flex items-center gap-3.5 py-3.5"
                >
                  <span className="flex size-[21px] shrink-0 items-center justify-center rounded-full border border-dashed border-muted-foreground/35 text-muted-foreground/60">
                    <Plus className="size-3.5" />
                  </span>
                  <input
                    ref={captureInputRef}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="Add for later"
                    className="w-full bg-transparent text-[15px] text-foreground outline-none placeholder:text-muted-foreground/45"
                  />
                </form>
              </>
            ) : (
              <>
                <div className="mb-8">
                  <h1 className="text-[28px] font-semibold tracking-tight text-foreground">
                    Logbook
                  </h1>
                  <p className="mt-1 text-[13px] text-muted-foreground">
                    Everything you've finished, grouped by month and day.
                  </p>
                </div>

                {monthEntries.length === 0 ? (
                  <p className="py-10 text-sm text-muted-foreground">
                    Completed tasks and finished steps will appear here.
                  </p>
                ) : (
                  <div className="space-y-6">
                    {monthEntries.map(({ monthKey, dates, total }) => {
                      const open = openMonths.has(monthKey);
                      return (
                        <div key={monthKey}>
                          <button
                            type="button"
                            aria-expanded={open}
                            onClick={() =>
                              setOpenMonths((prev) => {
                                const next = new Set(prev);
                                if (next.has(monthKey)) next.delete(monthKey);
                                else next.add(monthKey);
                                return next;
                              })
                            }
                            className="flex w-full cursor-pointer items-center justify-between border-b border-border/50 pb-2 text-left"
                          >
                            <span className="flex items-center gap-2 text-[15px] font-semibold text-foreground">
                              <ChevronRight
                                className={cn(
                                  "size-4 text-muted-foreground transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]",
                                  open && "rotate-90"
                                )}
                              />
                              {formatMonthHeading(monthKey)}
                            </span>
                            <span className="font-sans text-[13px] font-medium text-muted-foreground tabular-nums">
                              {total}
                            </span>
                          </button>

                          <div
                            className={cn(
                              "grid will-change-[grid-template-rows] transition-[grid-template-rows] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]",
                              open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
                            )}
                          >
                            <div className="-mx-3 overflow-hidden px-3">
                              <div
                                className={cn(
                                  "mt-4 space-y-5 pl-6 transition-opacity duration-150",
                                  open ? "opacity-100" : "opacity-0"
                                )}
                              >
                                {dates.map(([iso, list]) => {
                                  const isDateDropTarget =
                                    logDropDate === iso &&
                                    logDrag !== null &&
                                    logDrag.fromDate !== iso;
                                  return (
                                    <div
                                      key={iso}
                                      onDragOver={(e) => {
                                        if (
                                          !logDrag ||
                                          logDrag.fromDate === iso
                                        ) {
                                          return;
                                        }
                                        e.preventDefault();
                                        if (logDropDate !== iso) {
                                          setLogDropDate(iso);
                                        }
                                      }}
                                      onDragLeave={(e) => {
                                        const related = e.relatedTarget;
                                        if (
                                          related instanceof Node &&
                                          e.currentTarget.contains(related)
                                        ) {
                                          return;
                                        }
                                        if (logDropDate === iso) {
                                          setLogDropDate(null);
                                        }
                                      }}
                                      onDrop={(e) => {
                                        void handleLogDropOnDate(e, iso);
                                      }}
                                      className={cn(
                                        "rounded-lg transition-colors duration-150",
                                        isDateDropTarget &&
                                          "-mx-3 bg-[#6b8fd4]/[0.08] px-3 py-1.5 ring-1 ring-[#6b8fd4]/35 dark:bg-[#9eb7e5]/[0.09] dark:ring-[#9eb7e5]/35"
                                      )}
                                    >
                                      <div
                                        className={cn(
                                          "mb-1.5 text-[11px] font-medium tracking-wider uppercase transition-colors",
                                          isDateDropTarget
                                            ? "text-[#4f72b5] dark:text-[#9eb7e5]"
                                            : "text-muted-foreground"
                                        )}
                                      >
                                        {formatDateHeading(
                                          iso,
                                          todayIso,
                                          yesterdayIso
                                        )}
                                      </div>
                                      <div>
                                        {list.map((entry) =>
                                          entry.kind === "task" ? (
                                            renderTaskRow(entry.task, false, iso)
                                          ) : (
                                            <div
                                              key={`${entry.parentTaskId}-${entry.stepId}`}
                                              draggable
                                              onDragStart={(e) => {
                                                setLogDrag({
                                                  kind: "step",
                                                  parentTaskId:
                                                    entry.parentTaskId,
                                                  stepId: entry.stepId,
                                                  fromDate: iso,
                                                });
                                                e.dataTransfer.effectAllowed =
                                                  "move";
                                                e.dataTransfer.setData(
                                                  "text/plain",
                                                  `step:${entry.parentTaskId}:${entry.stepId}`
                                                );
                                              }}
                                              onDragEnd={() => {
                                                setLogDrag(null);
                                                setLogDropDate(null);
                                              }}
                                              onClick={() => {
                                                setView(
                                                  entry.parentIsLater
                                                    ? "later"
                                                    : "today"
                                                );
                                                setOpenTaskId(
                                                  entry.parentTaskId
                                                );
                                              }}
                                              className={cn(
                                                "group relative -mx-3 flex cursor-pointer items-center gap-3.5 rounded-lg border-b border-border/35 px-3 py-3.5 transition-colors hover:border-transparent hover:bg-foreground/[0.035] dark:hover:bg-white/[0.035]",
                                                logDrag?.kind === "step" &&
                                                  logDrag.parentTaskId ===
                                                    entry.parentTaskId &&
                                                  logDrag.stepId ===
                                                    entry.stepId &&
                                                  "opacity-35"
                                              )}
                                            >
                                              <span
                                                className="pointer-events-none absolute -left-3 hidden size-5 cursor-grab items-center justify-center text-muted-foreground/35 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 active:cursor-grabbing sm:flex"
                                                aria-hidden="true"
                                              >
                                                <GripVertical className="size-3.5" />
                                              </span>
                                              <PaperCheck
                                                checked
                                                onClick={() =>
                                                  void handleToggleStep(
                                                    entry.parentTaskId,
                                                    entry.stepId,
                                                    true
                                                  )
                                                }
                                                label="Uncheck step"
                                              />
                                              <span className="min-w-0 flex-1 truncate text-[15px] text-muted-foreground">
                                                <span className="text-foreground/85">
                                                  {entry.stepTitle}
                                                </span>
                                                <span className="mx-1.5 opacity-40">
                                                  ·
                                                </span>
                                                <span className="text-[13px]">
                                                  {entry.parentTitle}
                                                </span>
                                              </span>
                                              <span className="shrink-0 font-sans text-[12px] text-muted-foreground/60">
                                                step
                                              </span>
                                            </div>
                                          )
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
          )}
        </div>
      </div>
    </div>
  );
}
