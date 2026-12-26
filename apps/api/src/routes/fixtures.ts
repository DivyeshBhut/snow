import path from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { Router } from "express";
import { z } from "zod";
import { decryptSecret, encryptSecret } from "../crypto.js";
import {
  getDb,
  withTransaction,
  type FixtureFileRow,
  type FixtureProfileRow,
} from "../db.js";
import { parseFixtureProfileId } from "../ids.js";
import { logError } from "../logger.js";

const router = Router();

const headersRecordSchema = z.record(z.string(), z.string());

const profileInputSchema = z.object({
  name: z.string().trim().min(1, "Profile name is required").max(80),
  method: z.enum(["GET", "POST"]).default("GET"),
  urlTemplate: z
    .string()
    .trim()
    .min(1, "Endpoint URL is required")
    .max(2000)
    .refine(
      (val) => val.startsWith("http://") || val.startsWith("https://"),
      "Endpoint URL must start with http:// or https://"
    ),
  headers: headersRecordSchema.default({}),
  bodyTemplate: z
    .string()
    .max(20000)
    .optional()
    .default('{"requestId":"{{requestId}}"}'),
});

const zipUploadSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  base64: z.string().min(1, "ZIP file is empty"),
});

const compareInputSchema = z.object({
  profileId: z.number().int().positive(),
  fileId: z.number().int().positive(),
  requestId: z.string().trim().min(1, "Request ID is required").max(500),
});

function parseHeadersJson(raw: string): Record<string, string> {
  try {
    const decrypted = raw ? decryptSecret(raw) : "{}";
    const parsed = headersRecordSchema.safeParse(JSON.parse(decrypted));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

function serializeHeaders(headers: Record<string, string>): string {
  return encryptSecret(JSON.stringify(headers));
}

function formatProfile(
  row: FixtureProfileRow & { fixture_count?: number }
) {
  return {
    id: row.id,
    name: row.name,
    method: row.method === "POST" ? ("POST" as const) : ("GET" as const),
    urlTemplate: row.url_template,
    headers: parseHeadersJson(row.headers_json),
    bodyTemplate: row.body_template,
    fixtureCount: Number(row.fixture_count ?? 0),
    createdAt: row.created_at,
  };
}

function formatFileSummary(
  row: Pick<FixtureFileRow, "id" | "profile_id" | "file_name" | "relative_path">
) {
  return {
    id: row.id,
    profileId: row.profile_id,
    fileName: row.file_name,
    relativePath: row.relative_path,
  };
}

export function extractFixturesFromZip(
  zipBytes: Uint8Array
): Array<{ fileName: string; relativePath: string; content: string }> {
  const entries = unzipSync(zipBytes);
  const extracted: Array<{
    fileName: string;
    relativePath: string;
    content: string;
  }> = [];

  for (const [entryPath, bytes] of Object.entries(entries)) {
    if (!bytes || entryPath.endsWith("/")) continue;
    const normalized = entryPath.replace(/\\/g, "/");
    if (
      normalized.startsWith("__MACOSX/") ||
      normalized.includes("/__MACOSX/") ||
      normalized.includes("/node_modules/")
    ) {
      continue;
    }
    const lower = normalized.toLowerCase();
    if (!lower.endsWith(".txt") && !lower.endsWith(".json")) {
      continue;
    }
    const fileName = path.posix.basename(normalized);
    if (!fileName) continue;
    extracted.push({
      fileName,
      relativePath: normalized,
      content: strFromU8(bytes),
    });
  }

  extracted.sort((a, b) => a.fileName.localeCompare(b.fileName));
  return extracted;
}

router.get("/profiles", (_req, res) => {
  try {
    const rows = getDb()
      .prepare(
        `SELECT p.*, COUNT(f.id) AS fixture_count
         FROM fixture_profiles p
         LEFT JOIN fixture_files f ON f.profile_id = p.id
         GROUP BY p.id
         ORDER BY p.id ASC`
      )
      .all() as unknown as Array<FixtureProfileRow & { fixture_count: number }>;
    res.json(rows.map(formatProfile));
  } catch (err) {
    logError("fixture_profiles_list_failed", err);
    res.status(500).json({ error: "Failed to load fixture profiles" });
  }
});

router.post("/profiles", (req, res) => {
  const parsed = profileInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid fixture profile",
    });
    return;
  }

  const { name, method, urlTemplate, headers, bodyTemplate } = parsed.data;
  try {
    const row = getDb()
      .prepare(
        `INSERT INTO fixture_profiles (name, method, url_template, headers_json, body_template)
         VALUES (?, ?, ?, ?, ?)
         RETURNING *`
      )
      .get(
        name,
        method,
        urlTemplate,
        serializeHeaders(headers),
        bodyTemplate
      ) as unknown as FixtureProfileRow | undefined;

    if (!row) {
      res.status(500).json({ error: "Failed to save fixture profile" });
      return;
    }
    res.status(201).json(formatProfile({ ...row, fixture_count: 0 }));
  } catch (err) {
    logError("fixture_profile_create_failed", err);
    res.status(500).json({ error: "Failed to save fixture profile" });
  }
});

router.put("/profiles/:id", (req, res) => {
  const id = parseFixtureProfileId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid profile ID" });
    return;
  }

  const parsed = profileInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid fixture profile",
    });
    return;
  }

  const { name, method, urlTemplate, headers, bodyTemplate } = parsed.data;
  try {
    const db = getDb();
    const row = db
      .prepare(
        `UPDATE fixture_profiles
         SET name = ?, method = ?, url_template = ?, headers_json = ?, body_template = ?
         WHERE id = ?
         RETURNING *`
      )
      .get(
        name,
        method,
        urlTemplate,
        serializeHeaders(headers),
        bodyTemplate,
        id
      ) as unknown as FixtureProfileRow | undefined;

    if (!row) {
      res.status(404).json({ error: "Fixture profile not found" });
      return;
    }
    const countRow = db
      .prepare("SELECT COUNT(*) AS c FROM fixture_files WHERE profile_id = ?")
      .get(id) as { c: number } | undefined;
    res.json(formatProfile({ ...row, fixture_count: countRow?.c ?? 0 }));
  } catch (err) {
    logError("fixture_profile_update_failed", err, { profileId: id });
    res.status(500).json({ error: "Failed to update fixture profile" });
  }
});

router.delete("/profiles/:id", (req, res) => {
  const id = parseFixtureProfileId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid profile ID" });
    return;
  }

  try {
    const result = getDb()
      .prepare("DELETE FROM fixture_profiles WHERE id = ?")
      .run(id);
    if (result.changes === 0) {
      res.status(404).json({ error: "Fixture profile not found" });
      return;
    }
    res.status(204).send();
  } catch (err) {
    logError("fixture_profile_delete_failed", err, { profileId: id });
    res.status(500).json({ error: "Failed to delete fixture profile" });
  }
});

router.post("/profiles/:id/zip", (req, res) => {
  const id = parseFixtureProfileId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid profile ID" });
    return;
  }

  const parsed = zipUploadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid ZIP payload",
    });
    return;
  }

  const profile = getDb()
    .prepare("SELECT id FROM fixture_profiles WHERE id = ?")
    .get(id) as { id: number } | undefined;
  if (!profile) {
    res.status(404).json({ error: "Fixture profile not found" });
    return;
  }

  let extracted: Array<{
    fileName: string;
    relativePath: string;
    content: string;
  }>;
  try {
    const bytes = Buffer.from(parsed.data.base64, "base64");
    extracted = extractFixturesFromZip(new Uint8Array(bytes));
  } catch {
    res.status(400).json({ error: "Could not read ZIP archive" });
    return;
  }

  if (extracted.length === 0) {
    res
      .status(400)
      .json({ error: "No .txt or .json files found in the ZIP archive" });
    return;
  }

  try {
    const inserted = withTransaction((db) => {
      db.prepare("DELETE FROM fixture_files WHERE profile_id = ?").run(id);
      const insertStmt = db.prepare(
        `INSERT INTO fixture_files (profile_id, file_name, relative_path, content)
         VALUES (?, ?, ?, ?)
         RETURNING id, profile_id, file_name, relative_path`
      );
      const rows: Array<
        Pick<FixtureFileRow, "id" | "profile_id" | "file_name" | "relative_path">
      > = [];
      for (const item of extracted) {
        const row = insertStmt.get(
          id,
          item.fileName,
          item.relativePath,
          item.content
        ) as unknown as
          | Pick<
              FixtureFileRow,
              "id" | "profile_id" | "file_name" | "relative_path"
            >
          | undefined;
        if (row) rows.push(row);
      }
      return rows;
    });

    res.json({
      importedCount: inserted.length,
      files: inserted.map(formatFileSummary),
    });
  } catch (err) {
    logError("fixture_zip_import_failed", err, { profileId: id });
    res.status(500).json({ error: "Failed to store extracted fixtures" });
  }
});

router.get("/profiles/:id/files", (req, res) => {
  const id = parseFixtureProfileId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid profile ID" });
    return;
  }

  try {
    const rows = getDb()
      .prepare(
        `SELECT id, profile_id, file_name, relative_path
         FROM fixture_files
         WHERE profile_id = ?
         ORDER BY file_name ASC, id ASC`
      )
      .all(id) as unknown as Array<
      Pick<FixtureFileRow, "id" | "profile_id" | "file_name" | "relative_path">
    >;
    res.json(rows.map(formatFileSummary));
  } catch (err) {
    logError("fixture_files_list_failed", err, { profileId: id });
    res.status(500).json({ error: "Failed to load fixture files" });
  }
});

router.post("/compare", async (req, res) => {
  const parsed = compareInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid compare request",
    });
    return;
  }

  const { profileId, fileId, requestId } = parsed.data;
  const db = getDb();

  const profile = db
    .prepare("SELECT * FROM fixture_profiles WHERE id = ?")
    .get(profileId) as unknown as FixtureProfileRow | undefined;
  if (!profile) {
    res.status(404).json({ error: "Fixture profile not found" });
    return;
  }

  const file = db
    .prepare(
      "SELECT * FROM fixture_files WHERE id = ? AND profile_id = ?"
    )
    .get(fileId, profileId) as unknown as FixtureFileRow | undefined;
  if (!file) {
    res.status(404).json({ error: "Testcase file not found" });
    return;
  }

  const encodedId = encodeURIComponent(requestId);
  const targetUrl = profile.url_template.replaceAll("{{requestId}}", encodedId);
  const headers = parseHeadersJson(profile.headers_json);

  const init: RequestInit = {
    method: profile.method === "POST" ? "POST" : "GET",
    headers,
    signal: AbortSignal.timeout(30_000),
  };

  if (init.method === "POST") {
    const hasContentType = Object.keys(headers).some(
      (key) => key.toLowerCase() === "content-type"
    );
    if (!hasContentType) {
      headers["Content-Type"] = "application/json";
    }
    const jsonEscapedId = JSON.stringify(requestId).slice(1, -1);
    const rawBody = (profile.body_template || '{"requestId":"{{requestId}}"}')
      .replaceAll("{{requestId}}", jsonEscapedId);
    init.body = rawBody;
  }

  try {
    const response = await fetch(targetUrl, init);
    const actualText = await response.text();
    if (!response.ok) {
      res.status(502).json({
        error: `Endpoint returned HTTP ${response.status}${actualText ? `: ${actualText.slice(0, 200)}` : ""}`,
      });
      return;
    }
    res.json({
      fileName: file.file_name,
      relativePath: file.relative_path,
      expectedText: file.content,
      actualText,
      status: response.status,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to reach endpoint";
    res.status(502).json({ error: `Endpoint request failed: ${message}` });
  }
});

export default router;
