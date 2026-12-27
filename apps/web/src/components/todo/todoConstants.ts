import type { TodoPriority, TodoStatus } from "@/lib/todosApi";

export const STATUS_COLUMNS: ReadonlyArray<{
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

export const PRIORITIES: readonly TodoPriority[] = ["high", "medium", "low"];

export const PRIORITY_META: Record<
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
