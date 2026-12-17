import { Router } from "express";
import { z } from "zod";
import { pool, type LinkRow, type ServerRow } from "../db.js";
import { logError } from "../logger.js";

const router = Router();

const backupLinkSchema = z.object({
  title: z.string().trim().min(1).max(120),
  url: z.string().trim().url().max(2000),
  category: z.string().trim().max(40).default("General"),
  pinned: z.boolean().optional().default(false),
});

const backupServerSchema = z.object({
  name: z.string().trim().min(1).max(80),
  host: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .regex(/^[A-Za-z0-9._:[\]-]+$/),
  port: z.coerce.number().int().min(1).max(65535).default(22),
  username: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9._-]+$/),
  identityFile: z
    .string()
    .trim()
    .max(500)
    .regex(/^[^\r\n]*$/)
    .optional()
    .default(""),
  commands: z.string().trim().min(1).max(100_000),
});

export const importSchema = z.object({
  mode: z.enum(["merge", "replace"]).default("merge"),
  backup: z.object({
    version: z.number().int().optional(),
    linkCategories: z.array(z.string().trim().min(1).max(40)).max(200).optional(),
    links: z.array(backupLinkSchema).max(2000).default([]),
    servers: z.array(backupServerSchema).max(500).default([]),
  }),
});

router.get("/", async (_req, res) => {
  try {
    const [categoriesRes, linksRes, serversRes] = await Promise.all([
      pool.query<{ name: string }>(
        "SELECT name FROM link_categories ORDER BY position ASC, name ASC"
      ),
      pool.query<Pick<LinkRow, "title" | "url" | "category" | "pinned">>(
        "SELECT title, url, category, pinned FROM links ORDER BY pinned DESC, position ASC, id DESC"
      ),
      pool.query<
        Pick<
          ServerRow,
          "name" | "host" | "port" | "username" | "identity_file" | "commands"
        >
      >(
        "SELECT name, host, port, username, identity_file, commands FROM servers ORDER BY position ASC, id ASC"
      ),
    ]);

    res.json({
      version: 1,
      exportedAt: new Date().toISOString(),
      linkCategories: categoriesRes.rows.map((r) => r.name),
      links: linksRes.rows,
      servers: serversRes.rows.map((s) => ({
        name: s.name,
        host: s.host,
        port: s.port,
        username: s.username,
        identityFile: s.identity_file,
        commands: s.commands,
      })),
    });
  } catch (err) {
    logError("backup_export_failed", err);
    res.status(500).json({ error: "Failed to export backup" });
  }
});

router.post("/import", async (req, res) => {
  const parsed = importSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid backup file",
    });
    return;
  }

  const { mode, backup } = parsed.data;
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    if (mode === "replace") {
      await client.query("DELETE FROM links");
      await client.query("DELETE FROM link_categories");
      await client.query("DELETE FROM servers");
    }

    const categorySet = new Set<string>();
    for (const cat of backup.linkCategories ?? []) {
      categorySet.add(cat.trim() || "General");
    }
    for (const link of backup.links) {
      categorySet.add(link.category.trim() || "General");
    }

    const categories = [...categorySet];
    let nextCatPos = 0;
    if (mode === "merge") {
      const catPosRes = await client.query<{ next_pos: number }>(
        "SELECT COALESCE(MAX(position) + 1, 0)::int AS next_pos FROM link_categories"
      );
      nextCatPos = catPosRes.rows[0]?.next_pos ?? 0;
    }
    if (categories.length > 0) {
      await client.query(
        `INSERT INTO link_categories (name, position)
         SELECT unnest($1::text[]), unnest($2::int[])
         ON CONFLICT (name) DO NOTHING`,
        [categories, categories.map((_, index) => nextCatPos + index)]
      );
    }

    const existingLinkKeys = new Set<string>();
    let nextLinkPos = 0;
    if (mode === "merge") {
      const existingLinks = await client.query<{
        url: string;
        category: string;
      }>("SELECT url, category FROM links");
      for (const row of existingLinks.rows) {
        existingLinkKeys.add(`${row.category}\0${row.url}`);
      }
      const posRes = await client.query<{ next_pos: number }>(
        "SELECT COALESCE(MAX(position) + 1, 0)::int AS next_pos FROM links"
      );
      nextLinkPos = posRes.rows[0]?.next_pos ?? 0;
    }

    const linksToInsert: {
      title: string;
      url: string;
      category: string;
      pinned: boolean;
    }[] = [];
    for (const link of backup.links) {
      const category = link.category.trim() || "General";
      const key = `${category}\0${link.url}`;
      if (mode === "merge" && existingLinkKeys.has(key)) continue;
      existingLinkKeys.add(key);
      linksToInsert.push({
        title: link.title,
        url: link.url,
        category,
        pinned: Boolean(link.pinned),
      });
    }
    if (linksToInsert.length > 0) {
      await client.query(
        `INSERT INTO links (title, url, category, pinned, position)
         SELECT unnest($1::text[]), unnest($2::text[]), unnest($3::text[]),
                unnest($4::boolean[]), unnest($5::int[])`,
        [
          linksToInsert.map((link) => link.title),
          linksToInsert.map((link) => link.url),
          linksToInsert.map((link) => link.category),
          linksToInsert.map((link) => link.pinned),
          linksToInsert.map((_, index) => nextLinkPos + index),
        ]
      );
    }
    const importedLinks = linksToInsert.length;

    const existingServerKeys = new Set<string>();
    let nextServerPos = 0;
    if (mode === "merge") {
      const existingServers = await client.query<{
        name: string;
        host: string;
        port: number;
        username: string;
      }>("SELECT name, host, port, username FROM servers");
      for (const row of existingServers.rows) {
        existingServerKeys.add(
          `${row.name}\0${row.host}\0${row.port}\0${row.username}`
        );
      }
      const posRes = await client.query<{ next_pos: number }>(
        "SELECT COALESCE(MAX(position) + 1, 0)::int AS next_pos FROM servers"
      );
      nextServerPos = posRes.rows[0]?.next_pos ?? 0;
    }

    const serversToInsert: {
      name: string;
      host: string;
      port: number;
      username: string;
      identityFile: string;
      commands: string;
    }[] = [];
    for (const server of backup.servers) {
      const key = `${server.name}\0${server.host}\0${server.port}\0${server.username}`;
      if (mode === "merge" && existingServerKeys.has(key)) continue;
      existingServerKeys.add(key);
      serversToInsert.push(server);
    }
    if (serversToInsert.length > 0) {
      await client.query(
        `INSERT INTO servers (name, host, port, username, identity_file, position, commands)
         SELECT unnest($1::text[]), unnest($2::text[]), unnest($3::int[]),
                unnest($4::text[]), unnest($5::text[]), unnest($6::int[]),
                unnest($7::text[])`,
        [
          serversToInsert.map((server) => server.name),
          serversToInsert.map((server) => server.host),
          serversToInsert.map((server) => server.port),
          serversToInsert.map((server) => server.username),
          serversToInsert.map((server) => server.identityFile),
          serversToInsert.map((_, index) => nextServerPos + index),
          serversToInsert.map((server) => server.commands),
        ]
      );
    }
    const importedServers = serversToInsert.length;

    await client.query("COMMIT");
    res.json({ mode, importedLinks, importedServers });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    logError("backup_import_failed", err, { mode });
    res.status(500).json({ error: "Failed to import backup" });
  } finally {
    client.release();
  }
});

export default router;
