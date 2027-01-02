import { z } from "zod";
import { requestJson } from "@/lib/http";

export const backupDataSchema = z.object({
  version: z.number().int().optional(),
  exportedAt: z.string().optional(),
  linkCategories: z.array(z.string()).optional(),
  links: z
    .array(
      z.object({
        title: z.string().min(1, "Link title is required"),
        url: z.string().url("Link must be a valid URL"),
        category: z.string().optional().default("General"),
        pinned: z.boolean().optional().default(false),
      })
    )
    .default([]),
  todos: z
    .array(
      z.object({
        title: z.string().min(1, "Task title is required"),
        description: z.string().optional().default(""),
        status: z.enum(["todo", "in-progress", "done"]).optional().default("todo"),
        priority: z.enum(["high", "medium", "low"]).optional().default("medium"),
        tags: z.array(z.string()).optional().default([]),
        dueLabel: z.string().optional().default(""),
        pinned: z.boolean().optional().default(false),
        estimateMin: z.number().int().positive().nullable().optional(),
        completedDate: z.string().nullable().optional(),
        subtasks: z
          .array(
            z.object({
              title: z.string().min(1),
              done: z.boolean().optional().default(false),
              completedDate: z.string().nullable().optional(),
            })
          )
          .optional(),
        reminderTime: z.string().nullable().optional(),
        reminderEnabled: z.boolean().optional(),
        templateTitle: z.string().nullable().optional(),
        templateDate: z.string().nullable().optional(),
      })
    )
    .optional(),
  fixtureProfiles: z
    .array(
      z.object({
        name: z.string().min(1),
        method: z.enum(["GET", "POST"]).optional().default("GET"),
        urlTemplate: z.string().min(1),
        bodyTemplate: z.string().optional().default('{"requestId":"{{requestId}}"}'),
        files: z
          .array(
            z.object({
              fileName: z.string().min(1),
              relativePath: z.string().min(1),
              content: z.string(),
            })
          )
          .optional()
          .default([]),
      })
    )
    .optional(),
  // Legacy fields tolerated so older backup files still validate & restore cleanly
  servers: z.array(z.unknown()).optional(),
  todoTemplates: z.array(z.unknown()).optional(),
  todoSettings: z.unknown().optional(),
});

export type BackupData = z.infer<typeof backupDataSchema>;

const importResultSchema = z.object({
  mode: z.enum(["merge", "replace"]),
  importedLinks: z.number(),
  importedTodos: z.number().optional().default(0),
  importedSubtasks: z.number().optional().default(0),
  importedFixtureProfiles: z.number().optional().default(0),
  importedFixtureFiles: z.number().optional().default(0),
  skippedLegacyServers: z.number().optional().default(0),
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
