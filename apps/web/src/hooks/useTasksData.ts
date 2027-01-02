import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import type { EditingStepState } from "@/components/task/TaskRow";
import {
  formatDateHeading,
  getErrorMessage,
  getTaskCompletedDate,
  isLaterTask,
} from "@/components/task/taskUtils";
import type { TaskId } from "@/lib/ids";
import {
  createTask,
  createTaskSubtask,
  deleteTask,
  deleteTaskSubtask,
  getLogMonth,
  getLogSummary,
  listOpenTasks,
  reorderTasks,
  updateTask,
  updateTaskSubtask,
  type LogMonthData,
  type LogMonthSummary,
  type Task,
  type UpdateTaskInput,
} from "@/lib/tasksApi";

export function useTasksData(todayIso: string, yesterdayIso: string) {
  const [openTasks, setOpenTasks] = useState<Task[]>([]);
  const [logSummary, setLogSummary] = useState<LogMonthSummary>({
    totalCount: 0,
    months: [],
  });
  const [logMonths, setLogMonths] = useState<Record<string, LogMonthData>>({});
  const [loadingMonths, setLoadingMonths] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);

  const pendingPatchTimersRef = useRef<Map<string, number>>(new Map());
  const savedTitlesRef = useRef<Map<TaskId, string>>(new Map());
  const logMonthsRef = useRef<Record<string, LogMonthData>>({});
  useEffect(() => {
    logMonthsRef.current = logMonths;
  }, [logMonths]);

  const refreshSummary = useCallback(async () => {
    try {
      const summary = await getLogSummary();
      setLogSummary(summary);
    } catch {
      // Non-fatal: keep existing summary counts
    }
  }, []);

  const loadLogMonth = useCallback(
    async (monthKey: string, force = false) => {
      if (!force && logMonthsRef.current[monthKey]) return;
      setLoadingMonths((prev) => {
        const next = new Set(prev);
        next.add(monthKey);
        return next;
      });
      try {
        const data = await getLogMonth(monthKey);
        for (const task of data.tasks) {
          savedTitlesRef.current.set(task.id, task.title);
        }
        setLogMonths((prev) => ({ ...prev, [monthKey]: data }));
      } catch (err) {
        toast.error(getErrorMessage(err, "Failed to load logbook month"));
      } finally {
        setLoadingMonths((prev) => {
          const next = new Set(prev);
          next.delete(monthKey);
          return next;
        });
      }
    },
    []
  );

  const refreshAll = useCallback(async () => {
    try {
      const [rows, summary] = await Promise.all([
        listOpenTasks(),
        getLogSummary(),
      ]);
      setOpenTasks(rows);
      setLogSummary(summary);
      for (const row of rows) {
        savedTitlesRef.current.set(row.id, row.title);
      }
      const loadedKeys = Object.keys(logMonthsRef.current);
      if (loadedKeys.length > 0) {
        await Promise.all(loadedKeys.map((mk) => loadLogMonth(mk, true)));
      }
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to load tasks"));
    } finally {
      setLoading(false);
    }
  }, [loadLogMonth]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    const onImported = () => {
      setLogMonths({});
      void refreshAll();
    };
    window.addEventListener("snow:data-imported", onImported);
    return () => window.removeEventListener("snow:data-imported", onImported);
  }, [refreshAll]);

  useEffect(() => {
    const timers = pendingPatchTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const clearPendingTimer = useCallback((key: string) => {
    const existing = pendingPatchTimersRef.current.get(key);
    if (existing !== undefined) {
      window.clearTimeout(existing);
      pendingPatchTimersRef.current.delete(key);
    }
  }, []);

  const mapTaskEverywhere = useCallback(
    (id: TaskId, updater: (t: Task) => Task) => {
      setOpenTasks((prev) => prev.map((t) => (t.id === id ? updater(t) : t)));
      setLogMonths((prev) => {
        let changed = false;
        const next: Record<string, LogMonthData> = {};
        for (const [mk, data] of Object.entries(prev)) {
          const has = data.tasks.some((t) => t.id === id);
          if (has) {
            changed = true;
            next[mk] = {
              ...data,
              tasks: data.tasks.map((t) => (t.id === id ? updater(t) : t)),
            };
          } else {
            next[mk] = data;
          }
        }
        return changed ? next : prev;
      });
    },
    []
  );

  const schedulePatch = useCallback(
    (
      id: TaskId,
      fieldKey: "title" | "description" | "jiraKey" | "estimateMin",
      patch: UpdateTaskInput
    ) => {
      mapTaskEverywhere(id, (t) => ({ ...t, ...patch }));
      const key = `${id}:${fieldKey}`;
      clearPendingTimer(key);

      if (fieldKey === "title" && !patch.title?.trim()) {
        return;
      }

      const timer = window.setTimeout(() => {
        pendingPatchTimersRef.current.delete(key);
        void updateTask(id, patch)
          .then((updated) => {
            savedTitlesRef.current.set(id, updated.title);
            mapTaskEverywhere(id, (t) => ({
              ...updated,
              title: fieldKey === "title" ? t.title : updated.title,
              description:
                fieldKey === "description" ? t.description : updated.description,
            }));
            if (fieldKey === "title") {
              // Keep open-task step labels in sync in loaded logbook months
              setLogMonths((prev) => {
                const next: Record<string, LogMonthData> = {};
                let changed = false;
                for (const [mk, data] of Object.entries(prev)) {
                  if (data.steps.some((s) => s.parentTaskId === id)) {
                    changed = true;
                    next[mk] = {
                      ...data,
                      steps: data.steps.map((s) =>
                        s.parentTaskId === id
                          ? { ...s, parentTitle: updated.title }
                          : s
                      ),
                    };
                  } else {
                    next[mk] = data;
                  }
                }
                return changed ? next : prev;
              });
            }
          })
          .catch((err) => {
            toast.error(getErrorMessage(err, "Failed to save changes"));
          });
      }, 350);
      pendingPatchTimersRef.current.set(key, timer);
    },
    [clearPendingTimer, mapTaskEverywhere]
  );

  const handleTitleBlur = useCallback(
    (task: Task) => {
      const trimmed = task.title.trim();
      if (!trimmed) {
        clearPendingTimer(`${task.id}:title`);
        const restored = savedTitlesRef.current.get(task.id) ?? "Untitled";
        mapTaskEverywhere(task.id, (t) => ({ ...t, title: restored }));
        return;
      }
      if (trimmed !== task.title) {
        schedulePatch(task.id, "title", { title: trimmed });
      }
    },
    [clearPendingTimer, mapTaskEverywhere, schedulePatch]
  );

  const refreshLoadedMonths = useCallback(
    async (keys: Array<string | null | undefined>) => {
      const unique = new Set<string>();
      for (const k of keys) {
        if (k && k.length >= 7) {
          const mk = k.slice(0, 7);
          if (logMonthsRef.current[mk]) unique.add(mk);
        }
      }
      await Promise.all([
        refreshSummary(),
        ...Array.from(unique).map((mk) => loadLogMonth(mk, true)),
      ]);
    },
    [loadLogMonth, refreshSummary]
  );

  const addTask = useCallback(
    async (title: string, bucket: "today" | "later", jiraKey?: string) => {
      const created = await createTask({
        title,
        dueLabel: bucket === "later" ? "Later" : todayIso,
        status: "todo",
        jiraKey: jiraKey ?? null,
      });
      savedTitlesRef.current.set(created.id, created.title);
      setOpenTasks((prev) => [created, ...prev]);
    },
    [todayIso]
  );

  const completeTaskOnDate = useCallback(
    async (task: Task, targetDateIso: string, showUndo = true) => {
      const prevStatus = task.status;
      const prevCompletedDate = task.completedDate;
      const fromMonth =
        task.status === "done"
          ? getTaskCompletedDate(task, todayIso).slice(0, 7)
          : null;
      const toMonth = targetDateIso.slice(0, 7);
      const dateLabel = formatDateHeading(targetDateIso, todayIso, yesterdayIso);

      try {
        const updated = await updateTask(task.id, {
          status: "done",
          completedDate: targetDateIso,
        });
        savedTitlesRef.current.set(updated.id, updated.title);
        setOpenTasks((prev) => prev.filter((t) => t.id !== task.id));
        await refreshLoadedMonths([fromMonth, toMonth]);

        if (showUndo) {
          const actionText =
            prevStatus === "done"
              ? `Moved to ${dateLabel}`
              : `Logged on ${dateLabel} · ${task.title}`;
          toast(actionText, {
            duration: 4500,
            action: {
              label: "Undo",
              onClick: () => {
                void updateTask(task.id, {
                  status: prevStatus,
                  completedDate: prevCompletedDate ?? null,
                })
                  .then(async (restored) => {
                    savedTitlesRef.current.set(restored.id, restored.title);
                    if (restored.status !== "done") {
                      setOpenTasks((prev) => [
                        restored,
                        ...prev.filter((t) => t.id !== restored.id),
                      ]);
                    }
                    await refreshLoadedMonths([fromMonth, toMonth]);
                  })
                  .catch((err) => {
                    toast.error(getErrorMessage(err, "Failed to undo"));
                  });
              },
            },
          });
        }
        return updated;
      } catch (err) {
        toast.error(getErrorMessage(err, "Failed to update task"));
        return null;
      }
    },
    [refreshLoadedMonths, todayIso, yesterdayIso]
  );

  const toggleTask = useCallback(
    async (task: Task) => {
      if (task.status === "done") {
        const prevDate = getTaskCompletedDate(task, todayIso);
        try {
          const restored = await updateTask(task.id, {
            status: "todo",
            completedDate: null,
          });
          savedTitlesRef.current.set(restored.id, restored.title);
          setOpenTasks((prev) => [
            restored,
            ...prev.filter((t) => t.id !== restored.id),
          ]);
          await refreshLoadedMonths([prevDate]);
        } catch (err) {
          toast.error(getErrorMessage(err, "Failed to reopen task"));
        }
        return;
      }
      await completeTaskOnDate(task, todayIso, true);
    },
    [completeTaskOnDate, refreshLoadedMonths, todayIso]
  );

  const moveBucket = useCallback(
    async (task: Task, dueLabel: string, showToast = false) => {
      const prevDueLabel = task.dueLabel;
      mapTaskEverywhere(task.id, (t) => ({ ...t, dueLabel }));
      try {
        const updated = await updateTask(task.id, { dueLabel });
        mapTaskEverywhere(task.id, () => updated);
        if (showToast) {
          const label = dueLabel === "Later" ? "Later" : "Today";
          toast(`Moved to ${label}`, {
            duration: 4500,
            action: {
              label: "Undo",
              onClick: () => {
                mapTaskEverywhere(task.id, (t) => ({
                  ...t,
                  dueLabel: prevDueLabel,
                }));
                void updateTask(task.id, { dueLabel: prevDueLabel }).catch(
                  (err) => {
                    mapTaskEverywhere(task.id, () => updated);
                    toast.error(getErrorMessage(err, "Failed to undo move"));
                  }
                );
              },
            },
          });
        }
      } catch (err) {
        mapTaskEverywhere(task.id, (t) => ({ ...t, dueLabel: prevDueLabel }));
        toast.error(getErrorMessage(err, "Failed to move task"));
      }
    },
    [mapTaskEverywhere]
  );

  const restoreDeletedTask = useCallback(
    async (deleted: Task) => {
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
              { done: true, completedDate: st.completedDate ?? null }
            );
            restoredSteps.push(updatedStep);
          } else {
            restoredSteps.push(createdStep);
          }
        }
        const hydrated: Task = { ...recreated, subtasks: restoredSteps };
        savedTitlesRef.current.set(hydrated.id, hydrated.title);
        if (hydrated.status !== "done") {
          setOpenTasks((prev) => [hydrated, ...prev]);
        }
        await refreshLoadedMonths([
          hydrated.status === "done"
            ? getTaskCompletedDate(hydrated, todayIso)
            : null,
        ]);
      } catch (err) {
        toast.error(getErrorMessage(err, "Failed to undo delete"));
      }
    },
    [refreshLoadedMonths, todayIso]
  );

  const removeTask = useCallback(
    async (task: Task, onRemoved?: () => void) => {
      clearPendingTimer(`${task.id}:title`);
      clearPendingTimer(`${task.id}:description`);
      const prevOpen = openTasks;
      const doneMonth =
        task.status === "done" ? getTaskCompletedDate(task, todayIso) : null;
      setOpenTasks((prev) => prev.filter((t) => t.id !== task.id));
      onRemoved?.();
      try {
        await deleteTask(task.id);
        await refreshLoadedMonths([doneMonth]);
        toast(`Deleted · ${task.title}`, {
          duration: 4500,
          action: {
            label: "Undo",
            onClick: () => void restoreDeletedTask(task),
          },
        });
      } catch (err) {
        setOpenTasks(prevOpen);
        toast.error(getErrorMessage(err, "Failed to delete task"));
      }
    },
    [clearPendingTimer, openTasks, refreshLoadedMonths, restoreDeletedTask, todayIso]
  );

  const addStep = useCallback(
    async (e: FormEvent, taskId: TaskId, title: string, onReset: () => void) => {
      e.preventDefault();
      const trimmed = title.trim();
      if (!trimmed) return;
      onReset();
      try {
        const created = await createTaskSubtask(taskId, trimmed);
        mapTaskEverywhere(taskId, (t) => ({
          ...t,
          subtasks: [...t.subtasks, created],
        }));
      } catch (err) {
        toast.error(getErrorMessage(err, "Failed to add step"));
      }
    },
    [mapTaskEverywhere]
  );

  const toggleStep = useCallback(
    async (taskId: TaskId, subtaskId: number, currentlyDone: boolean) => {
      const nextDone = !currentlyDone;
      const nextDate = nextDone ? todayIso : null;
      mapTaskEverywhere(taskId, (t) => ({
        ...t,
        subtasks: t.subtasks.map((s) =>
          s.id === subtaskId
            ? { ...s, done: nextDone, completedDate: nextDate }
            : s
        ),
      }));
      try {
        const updated = await updateTaskSubtask(taskId, subtaskId, {
          done: nextDone,
          completedDate: nextDate,
        });
        mapTaskEverywhere(taskId, (t) => ({
          ...t,
          subtasks: t.subtasks.map((s) => (s.id === subtaskId ? updated : s)),
        }));
        await refreshLoadedMonths([todayIso, ...Object.keys(logMonthsRef.current).map((k) => `${k}-01`)]);
      } catch (err) {
        mapTaskEverywhere(taskId, (t) => ({
          ...t,
          subtasks: t.subtasks.map((s) =>
            s.id === subtaskId ? { ...s, done: currentlyDone } : s
          ),
        }));
        toast.error(getErrorMessage(err, "Failed to update step"));
      }
    },
    [mapTaskEverywhere, refreshLoadedMonths, todayIso]
  );

  const commitStepEdit = useCallback(
    async (editing: EditingStepState) => {
      const trimmed = editing.value.trim();
      if (!trimmed || trimmed === editing.original) return;
      mapTaskEverywhere(editing.taskId, (t) => ({
        ...t,
        subtasks: t.subtasks.map((s) =>
          s.id === editing.stepId ? { ...s, title: trimmed } : s
        ),
      }));
      try {
        const updated = await updateTaskSubtask(editing.taskId, editing.stepId, {
          title: trimmed,
        });
        mapTaskEverywhere(editing.taskId, (t) => ({
          ...t,
          subtasks: t.subtasks.map((s) =>
            s.id === editing.stepId ? updated : s
          ),
        }));
        setLogMonths((prev) => {
          const next: Record<string, LogMonthData> = {};
          let changed = false;
          for (const [mk, data] of Object.entries(prev)) {
            if (data.steps.some((s) => s.stepId === editing.stepId)) {
              changed = true;
              next[mk] = {
                ...data,
                steps: data.steps.map((s) =>
                  s.stepId === editing.stepId
                    ? { ...s, stepTitle: updated.title }
                    : s
                ),
              };
            } else {
              next[mk] = data;
            }
          }
          return changed ? next : prev;
        });
      } catch (err) {
        mapTaskEverywhere(editing.taskId, (t) => ({
          ...t,
          subtasks: t.subtasks.map((s) =>
            s.id === editing.stepId ? { ...s, title: editing.original } : s
          ),
        }));
        toast.error(getErrorMessage(err, "Failed to update step"));
      }
    },
    [mapTaskEverywhere]
  );

  const removeStep = useCallback(
    async (taskId: TaskId, subtaskId: number) => {
      const parent =
        openTasks.find((t) => t.id === taskId) ??
        Object.values(logMonthsRef.current)
          .flatMap((m) => m.tasks)
          .find((t) => t.id === taskId);
      const removed = parent?.subtasks.find((s) => s.id === subtaskId);
      mapTaskEverywhere(taskId, (t) => ({
        ...t,
        subtasks: t.subtasks.filter((s) => s.id !== subtaskId),
      }));
      try {
        await deleteTaskSubtask(taskId, subtaskId);
        if (removed?.done && removed.completedDate) {
          await refreshLoadedMonths([removed.completedDate]);
        }
        if (removed) {
          toast(`Removed · ${removed.title}`, {
            duration: 4500,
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
                    mapTaskEverywhere(taskId, (t) => ({
                      ...t,
                      subtasks: [...t.subtasks, finalStep],
                    }));
                    if (finalStep.done && finalStep.completedDate) {
                      await refreshLoadedMonths([finalStep.completedDate]);
                    }
                  } catch {
                    toast.error("Failed to restore step");
                  }
                })();
              },
            },
          });
        }
      } catch (err) {
        if (removed) {
          mapTaskEverywhere(taskId, (t) => ({
            ...t,
            subtasks: [...t.subtasks, removed],
          }));
        }
        toast.error(getErrorMessage(err, "Failed to delete step"));
      }
    },
    [mapTaskEverywhere, openTasks, refreshLoadedMonths]
  );

  const moveLogStepDate = useCallback(
    async (
      parentTaskId: TaskId,
      stepId: number,
      fromDate: string,
      targetIso: string
    ) => {
      const targetLabel = formatDateHeading(targetIso, todayIso, yesterdayIso);
      try {
        await updateTaskSubtask(parentTaskId, stepId, {
          completedDate: targetIso,
        });
        await refreshLoadedMonths([fromDate, targetIso]);
        toast(`Moved to ${targetLabel}`, {
          duration: 4500,
          action: {
            label: "Undo",
            onClick: () => {
              void updateTaskSubtask(parentTaskId, stepId, {
                completedDate: fromDate,
              })
                .then(() => refreshLoadedMonths([fromDate, targetIso]))
                .catch((err) => {
                  toast.error(getErrorMessage(err, "Failed to undo move"));
                });
            },
          },
        });
      } catch (err) {
        toast.error(getErrorMessage(err, "Failed to move step"));
      }
    },
    [refreshLoadedMonths, todayIso, yesterdayIso]
  );

  const reorderOpenTasks = useCallback(
    async (fromId: TaskId, targetId: TaskId) => {
      if (fromId === targetId) return;
      const fromIdx = openTasks.findIndex((t) => t.id === fromId);
      const toIdx = openTasks.findIndex((t) => t.id === targetId);
      if (fromIdx < 0 || toIdx < 0) return;

      const prev = openTasks;
      const next = [...openTasks];
      const [moved] = next.splice(fromIdx, 1);
      if (!moved) return;
      next.splice(toIdx, 0, moved);
      setOpenTasks(next);

      try {
        await reorderTasks(next.map((t) => t.id));
      } catch (err) {
        setOpenTasks(prev);
        toast.error(getErrorMessage(err, "Failed to reorder tasks"));
      }
    },
    [openTasks]
  );

  const todayOpen = openTasks.filter((t) => !isLaterTask(t));
  const laterOpen = openTasks.filter((t) => isLaterTask(t));

  return {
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
  };
}
