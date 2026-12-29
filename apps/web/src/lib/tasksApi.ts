import { z } from "zod";
import { requestJson, requestVoid } from "@/lib/http";
import { taskIdSchema, type TaskId } from "@/lib/ids";

export const taskStatusSchema = z.enum(["todo", "in-progress", "done"]);
export const taskPrioritySchema = z.enum(["high", "medium", "low"]);

export type TaskStatus = z.infer<typeof taskStatusSchema>;
export type TaskPriority = z.infer<typeof taskPrioritySchema>;

export const taskSubtaskSchema = z.object({
  id: z.number().int().positive(),
  todoId: taskIdSchema,
  title: z.string(),
  done: z.boolean(),
  completedDate: z.string().nullable().optional().default(null),
  sortOrder: z.number().int().optional().default(0),
  createdAt: z.string(),
});

export type TaskSubtask = z.infer<typeof taskSubtaskSchema>;

export const taskSchema = z.object({
  id: taskIdSchema,
  title: z.string(),
  description: z.string(),
  status: taskStatusSchema,
  priority: taskPrioritySchema,
  tags: z.array(z.string()),
  dueLabel: z.string(),
  pinned: z.boolean(),
  position: z.number().int().optional().default(0),
  estimateMin: z.number().int().positive().nullable(),
  templateId: z.number().int().positive().nullable().optional(),
  templateDate: z.string().nullable().optional(),
  reminderTime: z.string().nullable().optional().default(null),
  reminderEnabled: z.boolean().optional().default(false),
  completedDate: z.string().nullable().optional().default(null),
  subtasks: z.array(taskSubtaskSchema).optional().default([]),
  streak: z.number().int().nonnegative().optional().default(0),
  createdAt: z.string(),
});

export type Task = z.infer<typeof taskSchema>;

const taskListSchema = z.array(taskSchema);

export interface CreateTaskInput {
  title: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  tags?: string[];
  dueLabel?: string;
  pinned?: boolean;
  estimateMin?: number | null;
  reminderTime?: string | null;
  reminderEnabled?: boolean;
  completedDate?: string | null;
}

export interface UpdateTaskInput {
  title?: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  tags?: string[];
  dueLabel?: string;
  pinned?: boolean;
  estimateMin?: number | null;
  reminderTime?: string | null;
  reminderEnabled?: boolean;
  completedDate?: string | null;
}

export interface UpdateTaskSubtaskInput {
  title?: string;
  done?: boolean;
  completedDate?: string | null;
}

export function listTasks(): Promise<Task[]> {
  return requestJson({
    url: "/api/todos",
    schema: taskListSchema,
    fallbackError: "Failed to load tasks",
  });
}

export function createTask(input: CreateTaskInput): Promise<Task> {
  return requestJson({
    url: "/api/todos",
    schema: taskSchema,
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    fallbackError: "Failed to create task",
  });
}

export function updateTask(id: TaskId, input: UpdateTaskInput): Promise<Task> {
  return requestJson({
    url: `/api/todos/${id}`,
    schema: taskSchema,
    init: {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    fallbackError: "Failed to update task",
  });
}

export function deleteTask(id: TaskId): Promise<void> {
  return requestVoid({
    url: `/api/todos/${id}`,
    init: { method: "DELETE" },
    fallbackError: "Failed to delete task",
  });
}

export function reorderTasks(ids: TaskId[]): Promise<void> {
  return requestVoid({
    url: "/api/todos/reorder",
    init: {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    },
    fallbackError: "Failed to reorder tasks",
  });
}

export function createTaskSubtask(
  taskId: TaskId,
  title: string
): Promise<TaskSubtask> {
  return requestJson({
    url: `/api/todos/${taskId}/subtasks`,
    schema: taskSubtaskSchema,
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title }),
    },
    fallbackError: "Failed to add step",
  });
}

export function updateTaskSubtask(
  taskId: TaskId,
  subtaskId: number,
  input: UpdateTaskSubtaskInput
): Promise<TaskSubtask> {
  return requestJson({
    url: `/api/todos/${taskId}/subtasks/${subtaskId}`,
    schema: taskSubtaskSchema,
    init: {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    fallbackError: "Failed to update step",
  });
}

export function deleteTaskSubtask(
  taskId: TaskId,
  subtaskId: number
): Promise<void> {
  return requestVoid({
    url: `/api/todos/${taskId}/subtasks/${subtaskId}`,
    init: { method: "DELETE" },
    fallbackError: "Failed to delete step",
  });
}
