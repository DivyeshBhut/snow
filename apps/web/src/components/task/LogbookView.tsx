import { useMemo, useState, type DragEvent, type FormEvent } from "react";
import { ChevronRight, GripVertical } from "lucide-react";
import { PaperCheck } from "@/components/task/PaperCheck";
import { TaskRow, type EditingStepState } from "@/components/task/TaskRow";
import {
  formatDateHeading,
  formatMonthHeading,
  getTaskCompletedDate,
  type LogDragState,
} from "@/components/task/taskUtils";
import type { TaskId } from "@/lib/ids";
import type {
  LogMonthData,
  LogMonthSummary,
  Task,
  UpdateTaskInput,
} from "@/lib/tasksApi";
import { cn } from "@/lib/utils";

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

interface LogbookViewProps {
  logSummary: LogMonthSummary;
  logMonths: Record<string, LogMonthData>;
  loadingMonths: Set<string>;
  openMonths: Set<string>;
  onToggleMonth: (monthKey: string) => void;
  todayIso: string;
  yesterdayIso: string;
  openTaskId: TaskId | null;
  stepDraft: Record<number, string>;
  editingStep: EditingStepState | null;
  logDrag: LogDragState | null;
  onSetLogDrag: (state: LogDragState | null) => void;
  onLogDropOnDate: (e: DragEvent<HTMLDivElement>, targetIso: string) => void;
  onOpenStepParent: (parentTaskId: TaskId, parentIsLater: boolean) => void;
  onToggleOpen: (taskId: TaskId, isOpen: boolean) => void;
  onToggleTask: (task: Task) => void;
  onCompleteOnDate: (task: Task, dateIso: string) => void;
  onSchedulePatch: (
    id: TaskId,
    fieldKey: "title" | "description" | "jiraKey" | "estimateMin",
    patch: UpdateTaskInput
  ) => void;
  onTitleBlur: (task: Task) => void;
  onMoveBucket: (task: Task, dueLabel: string) => void;
  onDeleteTask: (task: Task) => void;
  onStepDraftChange: (taskId: TaskId, value: string) => void;
  onAddStep: (e: FormEvent, taskId: TaskId) => void;
  onToggleStep: (
    taskId: TaskId,
    subtaskId: number,
    currentlyDone: boolean
  ) => void;
  onStartEditStep: (state: EditingStepState) => void;
  onChangeEditStep: (value: string) => void;
  onCancelEditStep: () => void;
  onCommitEditStep: () => void;
  onDeleteStep: (taskId: TaskId, subtaskId: number) => void;
  onDragStartTask: (
    e: DragEvent<HTMLDivElement>,
    task: Task,
    logDate?: string
  ) => void;
  onDragEnd: () => void;
}

export function LogbookView({
  logSummary,
  logMonths,
  loadingMonths,
  openMonths,
  onToggleMonth,
  todayIso,
  yesterdayIso,
  openTaskId,
  stepDraft,
  editingStep,
  logDrag,
  onSetLogDrag,
  onLogDropOnDate,
  onOpenStepParent,
  onToggleOpen,
  onToggleTask,
  onCompleteOnDate,
  onSchedulePatch,
  onTitleBlur,
  onMoveBucket,
  onDeleteTask,
  onStepDraftChange,
  onAddStep,
  onToggleStep,
  onStartEditStep,
  onChangeEditStep,
  onCancelEditStep,
  onCommitEditStep,
  onDeleteStep,
  onDragStartTask,
  onDragEnd,
}: LogbookViewProps) {
  const [logDropDate, setLogDropDate] = useState<string | null>(null);

  const groupedByMonth = useMemo(() => {
    const out = new Map<string, Array<[string, LogEntry[]]>>();
    for (const [mk, data] of Object.entries(logMonths)) {
      const dateMap = new Map<string, LogEntry[]>();
      for (const task of data.tasks) {
        const dk = getTaskCompletedDate(task, todayIso);
        const list = dateMap.get(dk) ?? [];
        list.push({ kind: "task", task });
        dateMap.set(dk, list);
      }
      for (const step of data.steps) {
        const list = dateMap.get(step.completedDate) ?? [];
        list.push({
          kind: "step",
          parentTaskId: step.parentTaskId,
          parentTitle: step.parentTitle,
          parentIsLater: step.parentIsLater,
          stepId: step.stepId,
          stepTitle: step.stepTitle,
        });
        dateMap.set(step.completedDate, list);
      }
      out.set(
        mk,
        Array.from(dateMap.entries()).sort(([a], [b]) => b.localeCompare(a))
      );
    }
    return out;
  }, [logMonths, todayIso]);

  return (
    <>
      <div className="mb-8">
        <h1 className="text-[28px] font-semibold tracking-tight text-foreground">
          Logbook
        </h1>
        <p className="mt-1 text-[13px] text-muted-foreground">
          Everything you've finished, grouped by month and day.
        </p>
      </div>

      {logSummary.months.length === 0 ? (
        <p className="py-10 text-sm text-muted-foreground">
          Completed tasks and finished steps will appear here.
        </p>
      ) : (
        <div className="space-y-6">
          {logSummary.months.map(({ monthKey, count }) => {
            const open = openMonths.has(monthKey);
            const isLoading = loadingMonths.has(monthKey);
            const dates = groupedByMonth.get(monthKey) ?? [];
            return (
              <div key={monthKey}>
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => onToggleMonth(monthKey)}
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
                    {count}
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
                      {isLoading && dates.length === 0 ? (
                        <p className="py-3 text-xs text-muted-foreground">
                          Loading entries…
                        </p>
                      ) : (
                        dates.map(([iso, list]) => {
                          const isDateDropTarget =
                            logDropDate === iso &&
                            logDrag !== null &&
                            logDrag.fromDate !== iso;
                          return (
                            <div
                              key={iso}
                              onDragOver={(e) => {
                                if (!logDrag || logDrag.fromDate === iso) return;
                                e.preventDefault();
                                if (logDropDate !== iso) setLogDropDate(iso);
                              }}
                              onDragLeave={(e) => {
                                const related = e.relatedTarget;
                                if (
                                  related instanceof Node &&
                                  e.currentTarget.contains(related)
                                ) {
                                  return;
                                }
                                if (logDropDate === iso) setLogDropDate(null);
                              }}
                              onDrop={(e) => {
                                setLogDropDate(null);
                                onLogDropOnDate(e, iso);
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
                                {formatDateHeading(iso, todayIso, yesterdayIso)}
                              </div>
                              <div>
                                {list.map((entry) =>
                                  entry.kind === "task" ? (
                                    <TaskRow
                                      key={entry.task.id}
                                      task={entry.task}
                                      allowDrag={false}
                                      logDate={iso}
                                      todayIso={todayIso}
                                      yesterdayIso={yesterdayIso}
                                      isOpen={openTaskId === entry.task.id}
                                      isDragging={
                                        logDrag?.kind === "task" &&
                                        logDrag.taskId === entry.task.id
                                      }
                                      isDropTarget={false}
                                      stepDraftValue={
                                        stepDraft[entry.task.id] ?? ""
                                      }
                                      editingStep={
                                        editingStep?.taskId === entry.task.id
                                          ? editingStep
                                          : null
                                      }
                                      onToggleOpen={onToggleOpen}
                                      onToggleTask={onToggleTask}
                                      onCompleteOnDate={onCompleteOnDate}
                                      onSchedulePatch={onSchedulePatch}
                                      onTitleBlur={onTitleBlur}
                                      onMoveBucket={onMoveBucket}
                                      onDeleteTask={onDeleteTask}
                                      onStepDraftChange={onStepDraftChange}
                                      onAddStep={onAddStep}
                                      onToggleStep={onToggleStep}
                                      onStartEditStep={onStartEditStep}
                                      onChangeEditStep={onChangeEditStep}
                                      onCancelEditStep={onCancelEditStep}
                                      onCommitEditStep={onCommitEditStep}
                                      onDeleteStep={onDeleteStep}
                                      onDragStartRow={onDragStartTask}
                                      onDragOverRow={() => {}}
                                      onDragLeaveRow={() => {}}
                                      onDropRow={() => {}}
                                      onDragEndRow={() => {
                                        setLogDropDate(null);
                                        onDragEnd();
                                      }}
                                    />
                                  ) : (
                                    <div
                                      key={`${entry.parentTaskId}-${entry.stepId}`}
                                      draggable
                                      onDragStart={(e) => {
                                        onSetLogDrag({
                                          kind: "step",
                                          parentTaskId: entry.parentTaskId,
                                          stepId: entry.stepId,
                                          fromDate: iso,
                                        });
                                        e.dataTransfer.effectAllowed = "move";
                                        e.dataTransfer.setData(
                                          "text/plain",
                                          `step:${entry.parentTaskId}:${entry.stepId}`
                                        );
                                      }}
                                      onDragEnd={() => {
                                        setLogDropDate(null);
                                        onDragEnd();
                                      }}
                                      onClick={() =>
                                        onOpenStepParent(
                                          entry.parentTaskId,
                                          entry.parentIsLater
                                        )
                                      }
                                      className={cn(
                                        "group relative -mx-3 flex cursor-pointer items-center gap-3.5 rounded-lg border-b border-border/35 px-3 py-3.5 transition-colors hover:border-transparent hover:bg-foreground/[0.035] dark:hover:bg-white/[0.035]",
                                        logDrag?.kind === "step" &&
                                          logDrag.parentTaskId ===
                                            entry.parentTaskId &&
                                          logDrag.stepId === entry.stepId &&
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
                                          onToggleStep(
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
                        })
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
