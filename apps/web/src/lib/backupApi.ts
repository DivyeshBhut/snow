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
});

export type BackupData = z.infer<typeof backupDataSchema>;

const importResultSchema = z.object({
  mode: z.enum(["merge", "replace"]),
  importedLinks: z.number(),
  importedServers: z.number(),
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
