import { z } from "zod";
import { requestJson, requestVoid } from "@/lib/http";
import {
  todoIdSchema,
  todoTemplateIdSchema,
  type TodoId,
  type TodoTemplateId,
} from "@/lib/ids";

export const todoStatusSchema = z.enum(["todo", "in-progress", "done"]);
export const todoPrioritySchema = z.enum(["high", "medium", "low"]);

export type TodoStatus = z.infer<typeof todoStatusSchema>;
export type TodoPriority = z.infer<typeof todoPrioritySchema>;

export const todoSchema = z.object({
  id: todoIdSchema,
  title: z.string(),
  description: z.string(),
  status: todoStatusSchema,
  priority: todoPrioritySchema,
  tags: z.array(z.string()),
  dueLabel: z.string(),
  pinned: z.boolean(),
  position: z.number().int().optional().default(0),
  estimateMin: z.number().int().positive().nullable(),
  templateId: z.number().int().positive().nullable().optional(),
  templateDate: z.string().nullable().optional(),
  reminderTime: z.string().nullable().optional().default(null),
  reminderEnabled: z.boolean().optional().default(false),
  streak: z.number().int().nonnegative().optional().default(0),
  createdAt: z.string(),
});

export type Todo = z.infer<typeof todoSchema>;

export const todoTemplateSchema = z.object({
  id: todoTemplateIdSchema,
  title: z.string(),
  description: z.string(),
  priority: todoPrioritySchema,
  estimateMin: z.number().int().positive().nullable(),
  days: z.array(z.number().int().min(0).max(6)),
  enabled: z.boolean(),
  reminderTime: z.string().nullable().optional().default(null),
  reminderEnabled: z.boolean().optional().default(false),
  streak: z.number().int().nonnegative().optional().default(0),
  createdAt: z.string(),
});

export type TodoTemplate = z.infer<typeof todoTemplateSchema>;

export const todoSettingsSchema = z.object({
  autoRollover: z.boolean(),
  defaultView: z.enum(["board", "calendar"]),
  weekStart: z.enum(["monday", "sunday"]),
  hideWeekends: z.boolean(),
  dailyCapacityMin: z.number().int().positive().nullable(),
  defaultPriority: todoPrioritySchema,
  defaultEstimateMin: z.number().int().positive().nullable(),
  notificationsEnabled: z.boolean().optional().default(true),
});

export type TodoSettings = z.infer<typeof todoSettingsSchema>;

const todoListSchema = z.array(todoSchema);
const todoTemplateListSchema = z.array(todoTemplateSchema);
const syncResultSchema = z.object({
  createdCount: z.number().int().nonnegative(),
  rolledOverCount: z.number().int().nonnegative(),
});
const rolloverResultSchema = z.object({
  rolledOverCount: z.number().int().nonnegative(),
});

export interface CreateTodoInput {
  title: string;
  description?: string;
  status?: TodoStatus;
  priority?: TodoPriority;
  tags?: string[];
  dueLabel?: string;
  pinned?: boolean;
  estimateMin?: number | null;
  reminderTime?: string | null;
  reminderEnabled?: boolean;
}

export interface UpdateTodoInput {
  title?: string;
  description?: string;
  status?: TodoStatus;
  priority?: TodoPriority;
  tags?: string[];
  dueLabel?: string;
  pinned?: boolean;
  estimateMin?: number | null;
  reminderTime?: string | null;
  reminderEnabled?: boolean;
}

export interface CreateTodoTemplateInput {
  title: string;
  description?: string;
  priority?: TodoPriority;
  estimateMin?: number | null;
  days: number[];
  enabled?: boolean;
  reminderTime?: string | null;
  reminderEnabled?: boolean;
}

export interface UpdateTodoTemplateInput {
  title?: string;
  description?: string;
  priority?: TodoPriority;
  estimateMin?: number | null;
  days?: number[];
  enabled?: boolean;
  reminderTime?: string | null;
  reminderEnabled?: boolean;
}

export type UpdateTodoSettingsInput = Partial<TodoSettings>;

export function listTodos(): Promise<Todo[]> {
  return requestJson({
    url: "/api/todos",
    schema: todoListSchema,
    fallbackError: "Failed to load todos",
  });
}

export function createTodo(input: CreateTodoInput): Promise<Todo> {
  return requestJson({
    url: "/api/todos",
    schema: todoSchema,
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    fallbackError: "Failed to create todo",
  });
}

export function updateTodo(id: TodoId, input: UpdateTodoInput): Promise<Todo> {
  return requestJson({
    url: `/api/todos/${id}`,
    schema: todoSchema,
    init: {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    fallbackError: "Failed to update todo",
  });
}

export function deleteTodo(id: TodoId): Promise<void> {
  return requestVoid({
    url: `/api/todos/${id}`,
    init: { method: "DELETE" },
    fallbackError: "Failed to delete todo",
  });
}

export function reorderTodos(ids: TodoId[]): Promise<void> {
  return requestVoid({
    url: "/api/todos/reorder",
    init: {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    },
    fallbackError: "Failed to reorder todos",
  });
}

export function getTodoSettings(): Promise<TodoSettings> {
  return requestJson({
    url: "/api/todos/settings",
    schema: todoSettingsSchema,
    fallbackError: "Failed to load todo settings",
  });
}

export function updateTodoSettings(
  input: UpdateTodoSettingsInput
): Promise<TodoSettings> {
  return requestJson({
    url: "/api/todos/settings",
    schema: todoSettingsSchema,
    init: {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    fallbackError: "Failed to save todo settings",
  });
}

export function listTodoTemplates(): Promise<TodoTemplate[]> {
  return requestJson({
    url: "/api/todos/templates",
    schema: todoTemplateListSchema,
    fallbackError: "Failed to load daily task templates",
  });
}

export function createTodoTemplate(
  input: CreateTodoTemplateInput
): Promise<TodoTemplate> {
  return requestJson({
    url: "/api/todos/templates",
    schema: todoTemplateSchema,
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    fallbackError: "Failed to create daily task",
  });
}

export function updateTodoTemplate(
  id: TodoTemplateId,
  input: UpdateTodoTemplateInput
): Promise<TodoTemplate> {
  return requestJson({
    url: `/api/todos/templates/${id}`,
    schema: todoTemplateSchema,
    init: {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    fallbackError: "Failed to update daily task",
  });
}

export function deleteTodoTemplate(id: TodoTemplateId): Promise<void> {
  return requestVoid({
    url: `/api/todos/templates/${id}`,
    init: { method: "DELETE" },
    fallbackError: "Failed to delete daily task",
  });
}

export function syncDailyTodos(date?: string) {
  return requestJson({
    url: "/api/todos/sync-daily",
    schema: syncResultSchema,
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(date ? { date } : {}),
    },
    fallbackError: "Failed to sync daily tasks",
  });
}

export function rolloverTodos(date?: string) {
  return requestJson({
    url: "/api/todos/rollover",
    schema: rolloverResultSchema,
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(date ? { date } : {}),
    },
    fallbackError: "Failed to move unfinished tasks",
  });
}
