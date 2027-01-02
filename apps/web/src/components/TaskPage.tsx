import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from "react";
import { Calendar, History, Inbox, Layers, Menu, Plus } from "lucide-react";
import { toast } from "sonner";
import { WindowControls } from "@/components/WindowControls";
import { JiraBoardView } from "@/components/task/JiraBoardView";
import { LogbookView } from "@/components/task/LogbookView";
import { TaskRow, type EditingStepState } from "@/components/task/TaskRow";
import {
  getErrorMessage,
  isLaterTask,
  toLocalIsoDate,
  type LogDragState,
  type RailView,
} from "@/components/task/taskUtils";
import { useTasksData } from "@/hooks/useTasksData";
import type { TaskId } from "@/lib/ids";
import type { Task } from "@/lib/tasksApi";
import { cn } from "@/lib/utils";
import { listJiraIssues } from "@/lib/worklogsApi";

interface TaskPageProps {
  onOpenMobileNav?: () => void;
}

export function TaskPage({ onOpenMobileNav }: TaskPageProps) {
  const now = new Date();
  const todayIso = toLocalIsoDate(now);
  const yesterday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - 1
  );
  const yesterdayIso = toLocalIsoDate(yesterday);
  const currentMonthKey = todayIso.slice(0, 7);
  const dayNum = now.getDate();
  const weekday = now.toLocaleDateString(undefined, { weekday: "long" });
  const monthName = now.toLocaleDateString(undefined, { month: "long" });

  const {
    openTasks,
    todayOpen,
    laterOpen,
    logSummary,
    logMonths,
    loadingMonths,
    loading,
    loadLogMonth,
    schedulePatch,
    handleTitleBlur,
    addTask,
    toggleTask,
    completeTaskOnDate,
    moveBucket,
    removeTask,
    addStep,
    toggleStep,
    commitStepEdit,
    removeStep,
    moveLogStepDate,
    reorderOpenTasks,
  } = useTasksData(todayIso, yesterdayIso);

  const [view, setView] = useState<RailView>("today");
  const [jiraCount, setJiraCount] = useState<number>(0);
  const [draft, setDraft] = useState("");
  const [openTaskId, setOpenTaskId] = useState<TaskId | null>(null);
  const [stepDraft, setStepDraft] = useState<Record<number, string>>({});
  const [editingStep, setEditingStep] = useState<EditingStepState | null>(null);
  const [openMonths, setOpenMonths] = useState<Set<string>>(
    () => new Set([currentMonthKey])
  );
  const [dragId, setDragId] = useState<TaskId | null>(null);
  const [dragOverId, setDragOverId] = useState<TaskId | null>(null);
  const [railDropTarget, setRailDropTarget] = useState<
    "today" | "later" | null
  >(null);
  const [logDrag, setLogDrag] = useState<LogDragState | null>(null);

  const captureInputRef = useRef<HTMLInputElement>(null);

  // Fetch Jira issue count for sidebar badge
  useEffect(() => {
    let active = true;
    listJiraIssues()
      .then((list) => {
        if (active) setJiraCount(list.length);
      })
      .catch(() => {
        // Non-fatal
      });
    return () => {
      active = false;
    };
  }, []);

  // Lazily load open Logbook months when entering Logbook view
  useEffect(() => {
    if (view !== "log") return;
    for (const mk of openMonths) {
      if (logSummary.months.some((m) => m.monthKey === mk)) {
        void loadLogMonth(mk);
      }
    }
  }, [view, openMonths, logSummary.months, loadLogMonth]);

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

      if ((e.key === "n" || e.key === "/") && view !== "log" && view !== "jira") {
        e.preventDefault();
        captureInputRef.current?.focus();
      } else if (e.key === "1") {
        setView("today");
      } else if (e.key === "2") {
        setView("later");
      } else if (e.key === "3") {
        setView("jira");
      } else if (e.key === "4") {
        setView("log");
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
        target.closest('[data-jira-picker-menu="true"]') ||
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

  const handleToggleOpen = useCallback((taskId: TaskId, isOpen: boolean) => {
    setOpenTaskId(isOpen ? null : taskId);
  }, []);

  const handleToggleTask = useCallback(
    (task: Task) => {
      void toggleTask(task);
    },
    [toggleTask]
  );

  const handleCompleteOnDate = useCallback(
    (task: Task, dateIso: string) => {
      void completeTaskOnDate(task, dateIso, true).then((updated) => {
        if (updated && task.status !== "done") {
          setOpenTaskId((cur) => (cur === task.id ? null : cur));
        }
      });
    },
    [completeTaskOnDate]
  );

  const handleMoveBucket = useCallback(
    (task: Task, dueLabel: string) => {
      void moveBucket(task, dueLabel, false);
    },
    [moveBucket]
  );

  const handleDeleteTask = useCallback(
    (task: Task) => {
      void removeTask(task, () => {
        setOpenTaskId((cur) => (cur === task.id ? null : cur));
      });
    },
    [removeTask]
  );

  const handleStepDraftChange = useCallback((taskId: TaskId, value: string) => {
    setStepDraft((prev) => ({ ...prev, [taskId]: value }));
  }, []);

  const handleAddStep = useCallback(
    (e: FormEvent, taskId: TaskId) => {
      const value = stepDraft[taskId] ?? "";
      void addStep(e, taskId, value, () =>
        setStepDraft((prev) => ({ ...prev, [taskId]: "" }))
      );
    },
    [addStep, stepDraft]
  );

  const handleToggleStep = useCallback(
    (taskId: TaskId, subtaskId: number, currentlyDone: boolean) => {
      void toggleStep(taskId, subtaskId, currentlyDone);
    },
    [toggleStep]
  );

  const handleChangeEditStep = useCallback((value: string) => {
    setEditingStep((prev) => (prev ? { ...prev, value } : null));
  }, []);

  const handleCancelEditStep = useCallback(() => {
    setEditingStep(null);
  }, []);

  const handleCommitEditStep = useCallback(() => {
    if (!editingStep) return;
    const snapshot = editingStep;
    setEditingStep(null);
    void commitStepEdit(snapshot);
  }, [commitStepEdit, editingStep]);

  const handleDeleteStep = useCallback(
    (taskId: TaskId, subtaskId: number) => {
      void removeStep(taskId, subtaskId);
    },
    [removeStep]
  );

  const handleDragStartRow = useCallback(
    (e: DragEvent<HTMLDivElement>, task: Task, logDate?: string) => {
      if (logDate !== undefined) {
        setLogDrag({ kind: "task", taskId: task.id, fromDate: logDate });
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", `task:${task.id}`);
        return;
      }
      setDragId(task.id);
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", String(task.id));
    },
    []
  );

  const handleDragOverRow = useCallback(
    (e: DragEvent<HTMLDivElement>, taskId: TaskId) => {
      if (dragId === null || dragId === taskId) return;
      e.preventDefault();
      if (dragOverId !== taskId) setDragOverId(taskId);
    },
    [dragId, dragOverId]
  );

  const handleDragLeaveRow = useCallback((taskId: TaskId) => {
    setDragOverId((prev) => (prev === taskId ? null : prev));
  }, []);

  const handleDropRow = useCallback(
    (e: DragEvent<HTMLDivElement>, targetId: TaskId) => {
      e.preventDefault();
      const fromId = dragId;
      setDragId(null);
      setDragOverId(null);
      if (fromId === null) return;
      void reorderOpenTasks(fromId, targetId);
    },
    [dragId, reorderOpenTasks]
  );

  const handleDragEndRow = useCallback(() => {
    setDragId(null);
    setDragOverId(null);
    setRailDropTarget(null);
    setLogDrag(null);
  }, []);

  const handleToggleMonth = useCallback(
    (monthKey: string) => {
      setOpenMonths((prev) => {
        const next = new Set(prev);
        if (next.has(monthKey)) {
          next.delete(monthKey);
        } else {
          next.add(monthKey);
          void loadLogMonth(monthKey);
        }
        return next;
      });
    },
    [loadLogMonth]
  );

  async function handleAddSubmit(e: FormEvent, bucket: "today" | "later") {
    e.preventDefault();
    const title = draft.trim();
    if (!title) return;
    setDraft("");
    try {
      await addTask(title, bucket);
    } catch (err) {
      setDraft(title);
      toast.error(getErrorMessage(err, "Failed to create task"));
    }
  }

  function handleDropOnRail(
    e: DragEvent<HTMLButtonElement>,
    bucket: "today" | "later"
  ) {
    e.preventDefault();
    const id = dragId;
    setDragId(null);
    setDragOverId(null);
    setRailDropTarget(null);
    if (id === null) return;

    const task = openTasks.find((t) => t.id === id);
    if (!task) return;
    const currentlyLater = isLaterTask(task);
    if (
      (bucket === "later" && currentlyLater) ||
      (bucket === "today" && !currentlyLater)
    ) {
      return;
    }
    void moveBucket(task, bucket === "later" ? "Later" : todayIso, true);
  }

  function handleLogDropOnDate(
    e: DragEvent<HTMLDivElement>,
    targetIso: string
  ) {
    e.preventDefault();
    const dragging = logDrag;
    setLogDrag(null);
    if (!dragging || dragging.fromDate === targetIso) return;

    if (dragging.kind === "task") {
      const task = Object.values(logMonths)
        .flatMap((m) => m.tasks)
        .find((t) => t.id === dragging.taskId);
      if (task) {
        void completeTaskOnDate(task, targetIso, true);
      }
      return;
    }

    void moveLogStepDate(
      dragging.parentTaskId,
      dragging.stepId,
      dragging.fromDate,
      targetIso
    );
  }

  const activeList = view === "later" ? laterOpen : todayOpen;

  return (
    <div className="flex h-full min-h-0 bg-background">
      {/* Calm internal rail */}
      <aside className="hidden w-[224px] shrink-0 flex-col border-r border-border/40 bg-muted/15 px-3.5 py-6 sm:flex">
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
                id: "jira",
                label: "Jira",
                icon: Layers,
                count: jiraCount,
              },
              {
                id: "log",
                label: "Logbook",
                icon: History,
                count: logSummary.totalCount,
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
                    handleDropOnRail(e, item.id);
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
        </div>
      </aside>

      {/* Open borderless canvas */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="app-drag flex h-11 shrink-0 items-center justify-between px-4">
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
            {(["today", "later", "jira", "log"] as const).map((id) => (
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
                {id === "log" ? "Logbook" : id === "jira" ? "Jira" : id}
              </button>
            ))}
          </div>
          <div className="hidden sm:block" />
          <div className="app-no-drag">
            <WindowControls />
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-8 py-6 pb-20 sm:px-14">
          <div className={cn("mx-auto", view === "jira" ? "max-w-[780px]" : "max-w-[620px]")}>
            {loading ? (
              <p className="py-12 text-sm text-muted-foreground">Loading…</p>
            ) : view === "jira" ? (
              <JiraBoardView
                onCountChange={setJiraCount}
                onAddTaskFromIssue={(issue) => {
                  const title = issue.summary || issue.key;
                  void addTask(title, "today", issue.key)
                    .then(() => {
                      toast.success(`Added ${issue.key} to Today`);
                    })
                    .catch((err) => {
                      toast.error(getErrorMessage(err, "Failed to add task"));
                    });
                }}
              />
            ) : view === "log" ? (
              <LogbookView
                logSummary={logSummary}
                logMonths={logMonths}
                loadingMonths={loadingMonths}
                openMonths={openMonths}
                onToggleMonth={handleToggleMonth}
                todayIso={todayIso}
                yesterdayIso={yesterdayIso}
                openTaskId={openTaskId}
                stepDraft={stepDraft}
                editingStep={editingStep}
                logDrag={logDrag}
                onSetLogDrag={setLogDrag}
                onLogDropOnDate={handleLogDropOnDate}
                onOpenStepParent={(parentTaskId, parentIsLater) => {
                  setView(parentIsLater ? "later" : "today");
                  setOpenTaskId(parentTaskId);
                }}
                onToggleOpen={handleToggleOpen}
                onToggleTask={handleToggleTask}
                onCompleteOnDate={handleCompleteOnDate}
                onSchedulePatch={schedulePatch}
                onTitleBlur={handleTitleBlur}
                onMoveBucket={handleMoveBucket}
                onDeleteTask={handleDeleteTask}
                onStepDraftChange={handleStepDraftChange}
                onAddStep={handleAddStep}
                onToggleStep={handleToggleStep}
                onStartEditStep={setEditingStep}
                onChangeEditStep={handleChangeEditStep}
                onCancelEditStep={handleCancelEditStep}
                onCommitEditStep={handleCommitEditStep}
                onDeleteStep={handleDeleteStep}
                onDragStartTask={handleDragStartRow}
                onDragEnd={handleDragEndRow}
              />
            ) : (
              <>
                {view === "today" ? (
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
                ) : (
                  <div className="mb-8">
                    <h1 className="text-[28px] font-semibold tracking-tight text-foreground">
                      Later
                    </h1>
                    <p className="mt-1 text-[13px] text-muted-foreground">
                      Waiting quietly until you move them to Today.
                    </p>
                  </div>
                )}

                <div>
                  {activeList.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      allowDrag
                      todayIso={todayIso}
                      yesterdayIso={yesterdayIso}
                      isOpen={openTaskId === task.id}
                      isDragging={dragId === task.id}
                      isDropTarget={
                        dragOverId === task.id && dragId !== task.id
                      }
                      stepDraftValue={stepDraft[task.id] ?? ""}
                      editingStep={
                        editingStep?.taskId === task.id ? editingStep : null
                      }
                      onToggleOpen={handleToggleOpen}
                      onToggleTask={handleToggleTask}
                      onCompleteOnDate={handleCompleteOnDate}
                      onSchedulePatch={schedulePatch}
                      onTitleBlur={handleTitleBlur}
                      onMoveBucket={handleMoveBucket}
                      onDeleteTask={handleDeleteTask}
                      onStepDraftChange={handleStepDraftChange}
                      onAddStep={handleAddStep}
                      onToggleStep={handleToggleStep}
                      onStartEditStep={setEditingStep}
                      onChangeEditStep={handleChangeEditStep}
                      onCancelEditStep={handleCancelEditStep}
                      onCommitEditStep={handleCommitEditStep}
                      onDeleteStep={handleDeleteStep}
                      onDragStartRow={handleDragStartRow}
                      onDragOverRow={handleDragOverRow}
                      onDragLeaveRow={handleDragLeaveRow}
                      onDropRow={handleDropRow}
                      onDragEndRow={handleDragEndRow}
                    />
                  ))}
                  {activeList.length === 0 && (
                    <p className="py-10 text-sm text-muted-foreground">
                      {view === "today"
                        ? "Nothing left for today."
                        : "Nothing parked here yet."}
                    </p>
                  )}
                </div>

                <form
                  onSubmit={(e) => void handleAddSubmit(e, view)}
                  className="mt-2 flex items-center gap-3.5 py-3.5"
                >
                  <span className="flex size-[21px] shrink-0 items-center justify-center rounded-full border border-dashed border-muted-foreground/35 text-muted-foreground/60">
                    <Plus className="size-3.5" />
                  </span>
                  <input
                    ref={captureInputRef}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder={view === "today" ? "New task" : "Add for later"}
                    className="w-full bg-transparent text-[15px] text-foreground outline-none placeholder:text-muted-foreground/45"
                  />
                </form>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
