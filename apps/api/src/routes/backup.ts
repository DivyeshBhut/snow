import { Router } from "express";
import { z } from "zod";
import {
  getDb,
  withTransaction,
  type LinkRow,
  type ServerRow,
} from "../db.js";
import { logError } from "../logger.js";

const router = Router();

const backupLinkSchema = z.object({
  title: z.string().trim().min(1).max(120),
  url: z.string().trim().url().max(2000),
  category: z.string().trim().max(40).optional().default("General"),
  pinned: z.boolean().optional().default(false),
});

const backupServerSchema = z.object({
  name: z.string().trim().min(1).max(100),
  host: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .regex(/^[A-Za-z0-9._:-]+$/, "Invalid host"),
  port: z.number().int().min(1).max(65535).optional().default(22),
  username: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9._-]+$/, "Invalid username"),
  identityFile: z.string().trim().max(500).optional().default(""),
  commands: z.string().trim().min(1).max(20000),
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

router.get("/", (_req, res) => {
  try {
    const db = getDb();
    const categories = db
      .prepare("SELECT name FROM link_categories ORDER BY position ASC, name ASC")
      .all() as Array<{ name: string }>;
    const links = db
      .prepare(
        "SELECT title, url, category, pinned FROM links ORDER BY pinned DESC, position ASC, id DESC"
      )
      .all() as Array<Pick<LinkRow, "title" | "url" | "category" | "pinned">>;
    const servers = db
      .prepare(
        "SELECT name, host, port, username, identity_file, commands FROM servers ORDER BY position ASC, id ASC"
      )
      .all() as Array<
      Pick<
        ServerRow,
        "name" | "host" | "port" | "username" | "identity_file" | "commands"
      >
    >;

    res.json({
      version: 1,
      exportedAt: new Date().toISOString(),
      linkCategories: categories.map((r) => r.name),
      links: links.map((l) => ({
        title: l.title,
        url: l.url,
        category: l.category,
        pinned: Boolean(l.pinned),
      })),
      servers: servers.map((s) => ({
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

router.post("/import", (req, res) => {
  const parsed = importSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid backup file",
    });
    return;
  }

  const { mode, backup } = parsed.data;

  try {
    const result = withTransaction((db) => {
      if (mode === "replace") {
        db.exec("DELETE FROM links; DELETE FROM link_categories; DELETE FROM servers;");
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
        const row = db
          .prepare(
            "SELECT COALESCE(MAX(position) + 1, 0) AS next_pos FROM link_categories"
          )
          .get() as { next_pos: number } | undefined;
        nextCatPos = row?.next_pos ?? 0;
      }
      if (categories.length > 0) {
        const insertCat = db.prepare(
          "INSERT INTO link_categories (name, position) VALUES (?, ?) ON CONFLICT (name) DO NOTHING"
        );
        for (let index = 0; index < categories.length; index += 1) {
          const name = categories[index];
          if (name !== undefined) {
            insertCat.run(name, nextCatPos + index);
          }
        }
      }

      const existingLinkKeys = new Set<string>();
      let nextLinkPos = 0;
      if (mode === "merge") {
        const existingLinks = db
          .prepare("SELECT url, category FROM links")
          .all() as Array<{ url: string; category: string }>;
        for (const row of existingLinks) {
          existingLinkKeys.add(`${row.category}\0${row.url}`);
        }
        const posRow = db
          .prepare("SELECT COALESCE(MAX(position) + 1, 0) AS next_pos FROM links")
          .get() as { next_pos: number } | undefined;
        nextLinkPos = posRow?.next_pos ?? 0;
      }

      const linksToInsert: Array<{
        title: string;
        url: string;
        category: string;
        pinned: boolean;
      }> = [];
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
        const insertLink = db.prepare(
          "INSERT INTO links (title, url, category, pinned, position) VALUES (?, ?, ?, ?, ?)"
        );
        for (let index = 0; index < linksToInsert.length; index += 1) {
          const link = linksToInsert[index];
          if (!link) continue;
          insertLink.run(
            link.title,
            link.url,
            link.category,
            link.pinned ? 1 : 0,
            nextLinkPos + index
          );
        }
      }

      const existingServerKeys = new Set<string>();
      let nextServerPos = 0;
      if (mode === "merge") {
        const existingServers = db
          .prepare("SELECT name, host, port, username FROM servers")
          .all() as Array<{
          name: string;
          host: string;
          port: number;
          username: string;
        }>;
        for (const row of existingServers) {
          existingServerKeys.add(
            `${row.name}\0${row.host}\0${row.port}\0${row.username}`
          );
        }
        const posRow = db
          .prepare("SELECT COALESCE(MAX(position) + 1, 0) AS next_pos FROM servers")
          .get() as { next_pos: number } | undefined;
        nextServerPos = posRow?.next_pos ?? 0;
      }

      const serversToInsert: Array<{
        name: string;
        host: string;
        port: number;
        username: string;
        identityFile: string;
        commands: string;
      }> = [];
      for (const server of backup.servers) {
        const key = `${server.name}\0${server.host}\0${server.port}\0${server.username}`;
        if (mode === "merge" && existingServerKeys.has(key)) continue;
        existingServerKeys.add(key);
        serversToInsert.push(server);
      }
      if (serversToInsert.length > 0) {
        const insertServer = db.prepare(
          "INSERT INTO servers (name, host, port, username, identity_file, position, commands) VALUES (?, ?, ?, ?, ?, ?, ?)"
        );
        for (let index = 0; index < serversToInsert.length; index += 1) {
          const server = serversToInsert[index];
          if (!server) continue;
          insertServer.run(
            server.name,
            server.host,
            server.port,
            server.username,
            server.identityFile,
            nextServerPos + index,
            server.commands
          );
        }
      }

      return {
        mode,
        importedLinks: linksToInsert.length,
        importedServers: serversToInsert.length,
      };
    });

    res.json(result);
  } catch (err) {
    logError("backup_import_failed", err, { mode });
    res.status(500).json({ error: "Failed to import backup" });
  }
});

export default router;
