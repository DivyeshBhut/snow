import { memo, useMemo, type DragEvent, type FormEvent } from "react";
import {
  CalendarArrowDown,
  CalendarArrowUp,
  CalendarCheck,
  ChevronUp,
  ExternalLink,
  GripVertical,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { AutoTextarea, PaperCheck } from "@/components/task/PaperCheck";
import {
  extractUrls,
  formatShortDate,
  getTaskCompletedDate,
  isLaterTask,
  shortUrlLabel,
} from "@/components/task/taskUtils";
import type { TaskId } from "@/lib/ids";
import type { Task, UpdateTaskInput } from "@/lib/tasksApi";
import { cn } from "@/lib/utils";

export interface EditingStepState {
  taskId: TaskId;
  stepId: number;
  value: string;
  original: string;
}

interface TaskRowProps {
  task: Task;
  allowDrag: boolean;
  logDate?: string;
  todayIso: string;
  yesterdayIso: string;
  isOpen: boolean;
  isDragging: boolean;
  isDropTarget: boolean;
  stepDraftValue: string;
  editingStep: EditingStepState | null;
  onToggleOpen: (taskId: TaskId, isOpen: boolean) => void;
  onToggleTask: (task: Task, completedDate?: string) => void;
  onCompleteOnDate: (task: Task, dateIso: string) => void;
  onSchedulePatch: (
    id: TaskId,
    fieldKey: "title" | "description",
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
  onDragStartRow: (
    e: DragEvent<HTMLDivElement>,
    task: Task,
    logDate?: string
  ) => void;
  onDragOverRow: (e: DragEvent<HTMLDivElement>, taskId: TaskId) => void;
  onDragLeaveRow: (taskId: TaskId) => void;
  onDropRow: (e: DragEvent<HTMLDivElement>, taskId: TaskId) => void;
  onDragEndRow: () => void;
}

export const TaskRow = memo(function TaskRow({
  task,
  allowDrag,
  logDate,
  todayIso,
  yesterdayIso,
  isOpen,
  isDragging,
  isDropTarget,
  stepDraftValue,
  editingStep,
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
  onDragStartRow,
  onDragOverRow,
  onDragLeaveRow,
  onDropRow,
  onDragEndRow,
}: TaskRowProps) {
  const isDone = task.status === "done";
  const isLater = isLaterTask(task);
  const doneSteps = task.subtasks.filter((s) => s.done).length;
  const totalSteps = task.subtasks.length;
  const canDragRow = (allowDrag || logDate !== undefined) && !isOpen;
  const noteUrls = useMemo(
    () => (isOpen ? extractUrls(task.description) : []),
    [isOpen, task.description]
  );
  const currentCompletedDate = isDone
    ? getTaskCompletedDate(task, todayIso)
    : "";

  return (
    <div
      data-open-task={isOpen ? "true" : undefined}
      draggable={canDragRow}
      onDragStart={(e) => {
        if (!canDragRow) return;
        onDragStartRow(e, task, logDate);
      }}
      onDragOver={(e) => {
        if (!allowDrag) return;
        onDragOverRow(e, task.id);
      }}
      onDragLeave={() => {
        if (allowDrag) onDragLeaveRow(task.id);
      }}
      onDrop={(e) => {
        if (allowDrag) onDropRow(e, task.id);
      }}
      onDragEnd={onDragEndRow}
      className={cn(
        "group relative border-b border-border/35 transition-colors duration-200",
        isOpen
          ? "-mx-3 rounded-lg bg-foreground/[0.028] px-3 dark:bg-white/[0.03]"
          : "bg-transparent",
        isDragging && "opacity-35",
        isDropTarget &&
          "before:pointer-events-none before:absolute before:inset-x-0 before:-top-px before:h-[2px] before:rounded-full before:bg-[#6b8fd4] dark:before:bg-[#9eb7e5]"
      )}
    >
      <div
        onClick={() => onToggleOpen(task.id, isOpen)}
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
          onClick={() => onToggleTask(task)}
          label={isDone ? "Mark incomplete" : "Mark complete"}
        />

        <div className="min-w-0 flex-1">
          {isOpen ? (
            <input
              value={task.title}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) =>
                onSchedulePatch(task.id, "title", { title: e.target.value })
              }
              onBlur={() => onTitleBlur(task)}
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
                    onMoveBucket(task, isLater ? todayIso : "Later");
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
                  onDeleteTask(task);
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
                  onToggleOpen(task.id, true);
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
                onSchedulePatch(task.id, "description", { description: next })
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
                      onClick={() => onToggleStep(task.id, s.id, s.done)}
                      label={s.done ? "Uncheck step" : "Check step"}
                    />
                    {editingStep?.taskId === task.id &&
                    editingStep.stepId === s.id ? (
                      <input
                        autoFocus
                        value={editingStep.value}
                        aria-label="Edit step title"
                        onChange={(e) => onChangeEditStep(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            onCommitEditStep();
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            e.stopPropagation();
                            onCancelEditStep();
                          }
                        }}
                        onBlur={onCommitEditStep}
                        className="min-w-0 flex-1 bg-transparent text-[13.5px] text-foreground outline-none"
                      />
                    ) : (
                      <span
                        onClick={(e) => {
                          e.stopPropagation();
                          onStartEditStep({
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
                      onClick={() => onDeleteStep(task.id, s.id)}
                      className="cursor-pointer rounded p-0.5 text-muted-foreground/60 opacity-0 transition-opacity group-hover/s:opacity-100 hover:text-destructive"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <form
              onSubmit={(e) => onAddStep(e, task.id)}
              className="flex items-center gap-2.5 py-1"
            >
              <Plus className="size-3.5 shrink-0 text-muted-foreground/50" />
              <input
                value={stepDraftValue}
                onChange={(e) => onStepDraftChange(task.id, e.target.value)}
                placeholder="Add step…"
                className="w-full bg-transparent text-[13.5px] text-foreground outline-none placeholder:text-muted-foreground/45"
              />
            </form>

            {/* Quiet logbook date control: complete a forgotten task on a past date or reschedule a logged entry */}
            <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-border/35 pt-2 text-[11.5px] text-muted-foreground">
              <CalendarCheck className="size-3.5 shrink-0 opacity-70" />
              {isDone ? (
                <>
                  <span>Logged</span>
                  <input
                    type="date"
                    max={todayIso}
                    value={currentCompletedDate}
                    aria-label="Change logged date"
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => {
                      const nextDate = e.target.value;
                      if (nextDate && nextDate !== currentCompletedDate) {
                        onCompleteOnDate(task, nextDate);
                      }
                    }}
                    className="h-6 cursor-pointer rounded-md border border-border/70 bg-background px-1.5 font-sans text-[11.5px] text-foreground tabular-nums outline-none focus:border-[#6b8fd4] dark:focus:border-[#9eb7e5]"
                  />
                </>
              ) : (
                <>
                  <span>Log as done</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCompleteOnDate(task, yesterdayIso);
                    }}
                    className="cursor-pointer rounded-md border border-border/70 bg-background px-2 py-0.5 font-medium text-foreground transition-colors hover:border-[#6b8fd4]/50 hover:bg-[#6b8fd4]/10 hover:text-[#4f72b5] dark:hover:border-[#9eb7e5]/50 dark:hover:bg-[#9eb7e5]/10 dark:hover:text-[#9eb7e5]"
                  >
                    Yesterday
                  </button>
                  <input
                    type="date"
                    max={todayIso}
                    aria-label="Complete on specific date"
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => {
                      const picked = e.target.value;
                      if (picked) {
                        onCompleteOnDate(task, picked);
                      }
                    }}
                    className="h-6 cursor-pointer rounded-md border border-border/70 bg-background px-1.5 font-sans text-[11.5px] text-foreground tabular-nums outline-none focus:border-[#6b8fd4] dark:focus:border-[#9eb7e5]"
                  />
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});
