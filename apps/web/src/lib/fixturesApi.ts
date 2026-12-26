import { z } from "zod";
import { requestJson, requestVoid } from "@/lib/http";

export const fixtureProfileSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  method: z.enum(["GET", "POST"]),
  urlTemplate: z.string(),
  headers: z.record(z.string(), z.string()),
  bodyTemplate: z.string(),
  fixtureCount: z.number().int().nonnegative(),
  createdAt: z.string(),
});

export type FixtureProfile = z.infer<typeof fixtureProfileSchema>;

export const fixtureFileSummarySchema = z.object({
  id: z.number().int().positive(),
  profileId: z.number().int().positive(),
  fileName: z.string(),
  relativePath: z.string(),
});

export type FixtureFileSummary = z.infer<typeof fixtureFileSummarySchema>;

export const fixtureZipUploadResultSchema = z.object({
  importedCount: z.number().int().nonnegative(),
  files: z.array(fixtureFileSummarySchema),
});

export const fixtureCompareResultSchema = z.object({
  fileName: z.string(),
  relativePath: z.string(),
  expectedText: z.string(),
  actualText: z.string(),
  status: z.number(),
});

export type FixtureCompareResult = z.infer<typeof fixtureCompareResultSchema>;

export interface FixtureProfileInput {
  name: string;
  method: "GET" | "POST";
  urlTemplate: string;
  headers: Record<string, string>;
  bodyTemplate?: string;
}

export function listFixtureProfiles(): Promise<FixtureProfile[]> {
  return requestJson({
    url: "/api/fixtures/profiles",
    schema: z.array(fixtureProfileSchema),
    fallbackError: "Failed to load fixture profiles",
  });
}

export function createFixtureProfile(
  input: FixtureProfileInput
): Promise<FixtureProfile> {
  return requestJson({
    url: "/api/fixtures/profiles",
    schema: fixtureProfileSchema,
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    fallbackError: "Failed to save profile",
  });
}

export function updateFixtureProfile(
  id: number,
  input: FixtureProfileInput
): Promise<FixtureProfile> {
  return requestJson({
    url: `/api/fixtures/profiles/${id}`,
    schema: fixtureProfileSchema,
    init: {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    fallbackError: "Failed to update profile",
  });
}

export function deleteFixtureProfile(id: number): Promise<void> {
  return requestVoid({
    url: `/api/fixtures/profiles/${id}`,
    init: { method: "DELETE" },
    fallbackError: "Failed to delete profile",
  });
}

export function uploadFixtureZip({
  profileId,
  fileName,
  base64,
}: {
  profileId: number;
  fileName: string;
  base64: string;
}): Promise<z.infer<typeof fixtureZipUploadResultSchema>> {
  return requestJson({
    url: `/api/fixtures/profiles/${profileId}/zip`,
    schema: fixtureZipUploadResultSchema,
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileName, base64 }),
    },
    fallbackError: "Failed to upload fixture ZIP",
  });
}

export function listFixtureFiles(
  profileId: number
): Promise<FixtureFileSummary[]> {
  return requestJson({
    url: `/api/fixtures/profiles/${profileId}/files`,
    schema: z.array(fixtureFileSummarySchema),
    fallbackError: "Failed to load fixture files",
  });
}

export function compareFixture({
  profileId,
  fileId,
  requestId,
}: {
  profileId: number;
  fileId: number;
  requestId: string;
}): Promise<FixtureCompareResult> {
  return requestJson({
    url: "/api/fixtures/compare",
    schema: fixtureCompareResultSchema,
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profileId, fileId, requestId }),
    },
    fallbackError: "Failed to fetch endpoint response",
  });
}
