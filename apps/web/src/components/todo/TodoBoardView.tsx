import type { DragEvent } from "react";
import { CheckCircle2, Circle, Clock, Flame, Plus, Trash2 } from "lucide-react";
import {
  PRIORITIES,
  PRIORITY_META,
  STATUS_COLUMNS,
} from "@/components/todo/todoConstants";
import { formatDueLabel } from "@/components/ui/due-date-picker";
import { formatDuration } from "@/lib/duration";
import type { TodoId } from "@/lib/ids";
import type { Todo, TodoPriority, TodoStatus } from "@/lib/todosApi";
import { cn } from "@/lib/utils";

interface TodoBoardViewProps {
  todos: readonly Todo[];
  draggedId: TodoId | null;
  dropCell: string | null;
  cellKey: (priority: TodoPriority, status: TodoStatus) => string;
  onSetDropCell: (key: string | null) => void;
  onSetDraggedId: (id: TodoId | null) => void;
  onDragStart: (e: DragEvent<HTMLElement>, id: TodoId) => void;
  onDrop: (
    e: DragEvent<HTMLDivElement>,
    priority: TodoPriority,
    status: TodoStatus
  ) => void;
  onOpenEditDialog: (todo: Todo) => void;
  onOpenAddDialog: (priority: TodoPriority, status: TodoStatus) => void;
  onMoveTask: (task: Todo, status: TodoStatus) => void;
  onDeleteRequest: (task: Todo) => void;
}

export function TodoBoardView({
  todos,
  draggedId,
  dropCell,
  cellKey,
  onSetDropCell,
  onSetDraggedId,
  onDragStart,
  onDrop,
  onOpenEditDialog,
  onOpenAddDialog,
  onMoveTask,
  onDeleteRequest,
}: TodoBoardViewProps) {
  return (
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
                    {rowTasks.length} {rowTasks.length === 1 ? "task" : "tasks"}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  {STATUS_COLUMNS.map((col) => {
                    const key = cellKey(priority, col.id);
                    const cellTasks = rowTasks.filter((t) => t.status === col.id);
                    const isOver = dropCell === key;

                    return (
                      <div
                        key={col.id}
                        aria-label={`${meta.swimlaneTitle} — ${col.label}`}
                        onDragOver={(e) => {
                          e.preventDefault();
                          if (dropCell !== key) onSetDropCell(key);
                        }}
                        onDragLeave={() => onSetDropCell(null)}
                        onDrop={(e) => onDrop(e, priority, col.id)}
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
                              onDragStart={(e) => onDragStart(e, task.id)}
                              onDragEnd={() => {
                                onSetDraggedId(null);
                                onSetDropCell(null);
                              }}
                              onClick={() => onOpenEditDialog(task)}
                              className={cn(
                                "group cursor-pointer rounded-lg border border-border/80 bg-card p-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-all hover:border-[#9eb7e5]/60",
                                draggedId === task.id && "opacity-45"
                              )}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <button
                                  type="button"
                                  aria-label={
                                    isDone ? "Mark as to do" : "Mark as done"
                                  }
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onMoveTask(task, isDone ? "todo" : "done");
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
                                  {task.dueLabel &&
                                    task.dueLabel !== "Completed" && (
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
                                    onDeleteRequest(task);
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
                            onClick={() => onOpenAddDialog(priority, col.id)}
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
  );
}
