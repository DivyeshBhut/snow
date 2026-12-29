import { z } from "zod";
import { requestJson } from "@/lib/http";

export const backupDataSchema = z.object({
  version: z.number().int().optional(),
  exportedAt: z.string().optional(),
  linkCategories: z.array(z.string()).optional(),
  links: z
    .array(
      z.object({
        title: z.string(),
        url: z.string(),
        category: z.string().optional().default("General"),
        pinned: z.boolean().optional().default(false),
      })
    )
    .default([]),
  servers: z
    .array(
      z.object({
        name: z.string(),
        host: z.string(),
        port: z.number().optional().default(22),
        username: z.string(),
        identityFile: z.string().optional().default(""),
        commands: z.string(),
      })
    )
    .default([]),
  todos: z
    .array(
      z.object({
        title: z.string(),
        description: z.string().optional().default(""),
        status: z.enum(["todo", "in-progress", "done"]).optional().default("todo"),
        priority: z.enum(["high", "medium", "low"]).optional().default("medium"),
        tags: z.array(z.string()).optional().default([]),
        dueLabel: z.string().optional().default(""),
        pinned: z.boolean().optional().default(false),
        estimateMin: z.number().int().positive().nullable().optional(),
        reminderTime: z.string().nullable().optional(),
        reminderEnabled: z.boolean().optional(),
        completedDate: z.string().nullable().optional(),
        subtasks: z
          .array(
            z.object({
              title: z.string(),
              done: z.boolean().optional().default(false),
              completedDate: z.string().nullable().optional(),
            })
          )
          .optional(),
        templateTitle: z.string().nullable().optional(),
        templateDate: z.string().nullable().optional(),
      })
    )
    .optional(),
  todoTemplates: z
    .array(
      z.object({
        title: z.string(),
        description: z.string().optional().default(""),
        priority: z.enum(["high", "medium", "low"]).optional().default("medium"),
        estimateMin: z.number().int().positive().nullable().optional(),
        days: z.array(z.number().int().min(0).max(6)).optional(),
        enabled: z.boolean().optional().default(true),
        reminderTime: z.string().nullable().optional(),
        reminderEnabled: z.boolean().optional(),
      })
    )
    .optional(),
  todoSettings: z
    .object({
      autoRollover: z.boolean().optional(),
      defaultView: z.enum(["board", "calendar"]).optional(),
      weekStart: z.enum(["monday", "sunday"]).optional(),
      hideWeekends: z.boolean().optional(),
      dailyCapacityMin: z.number().int().positive().nullable().optional(),
      defaultPriority: z.enum(["high", "medium", "low"]).optional(),
      defaultEstimateMin: z.number().int().positive().nullable().optional(),
      notificationsEnabled: z.boolean().optional(),
    })
    .optional(),
  fixtureProfiles: z
    .array(
      z.object({
        name: z.string(),
        method: z.enum(["GET", "POST"]).optional().default("GET"),
        urlTemplate: z.string(),
        bodyTemplate: z.string().optional().default('{"requestId":"{{requestId}}"}'),
        files: z
          .array(
            z.object({
              fileName: z.string(),
              relativePath: z.string(),
              content: z.string(),
            })
          )
          .optional()
          .default([]),
      })
    )
    .optional(),
});

export type BackupData = z.infer<typeof backupDataSchema>;

const importResultSchema = z.object({
  mode: z.enum(["merge", "replace"]),
  importedLinks: z.number(),
  importedServers: z.number(),
  importedTodos: z.number().optional().default(0),
  importedTemplates: z.number().optional().default(0),
  importedFixtureProfiles: z.number().optional().default(0),
  importedFixtureFiles: z.number().optional().default(0),
});

export type ImportBackupResult = z.infer<typeof importResultSchema>;

export function exportBackup(): Promise<BackupData> {
  return requestJson({
    url: "/api/backup",
    schema: backupDataSchema,
    fallbackError: "Failed to export backup",
  });
}

export function importBackup(
  backup: BackupData,
  mode: "merge" | "replace"
): Promise<ImportBackupResult> {
  return requestJson({
    url: "/api/backup/import",
    schema: importResultSchema,
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode, backup }),
    },
    fallbackError: "Failed to import backup",
  });
}
