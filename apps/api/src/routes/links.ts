import { Router } from "express";
import { z } from "zod";
import { getDb, withTransaction, type LinkRow } from "../db.js";
import { parseLinkId } from "../ids.js";
import { logError } from "../logger.js";

const router = Router();

const linkInputSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(120),
  url: z.string().trim().url("URL must be valid").max(2000),
  category: z.string().trim().max(40).optional().default("General"),
  pinned: z.boolean().optional(),
});

const pinSchema = z.object({
  pinned: z.boolean(),
});

const categoryRenameSchema = z.object({
  from: z.string().trim().min(1, "Current category is required").max(40),
  to: z.string().trim().min(1, "Category name is required").max(40),
});

const categoryReorderSchema = z.object({
  categories: z
    .array(z.string().trim().min(1, "Category is required").max(40))
    .min(1)
    .max(200),
});

const reorderSchema = z.object({
  links: z
    .array(
      z.object({
        id: z.number().int().positive(),
        category: z.string().trim().min(1, "Category is required").max(40),
      })
    )
    .min(1)
    .max(1000),
});

const SELECT_COLUMNS = "id, title, url, category, pinned, created_at";

function formatLink(row: LinkRow) {
  return {
    id: row.id,
    title: row.title,
    url: row.url,
    category: row.category,
    pinned: Boolean(row.pinned),
    createdAt: row.created_at,
  };
}

router.get("/", (_req, res) => {
  try {
    const rows = getDb()
      .prepare(
        `SELECT ${SELECT_COLUMNS} FROM links ORDER BY pinned DESC, position ASC, id DESC`
      )
      .all() as unknown as LinkRow[];
    res.json(rows.map(formatLink));
  } catch (err) {
    logError("links_list_failed", err);
    res.status(500).json({ error: "Failed to fetch links" });
  }
});

router.get("/categories", (_req, res) => {
  try {
    const rows = getDb()
      .prepare("SELECT name FROM link_categories ORDER BY position ASC, name ASC")
      .all() as Array<{ name: string }>;
    res.json(rows.map((row) => row.name));
  } catch (err) {
    logError("link_categories_list_failed", err);
    res.status(500).json({ error: "Failed to fetch link categories" });
  }
});

router.post("/", (req, res) => {
  const parsed = linkInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid link payload",
    });
    return;
  }

  const { title, url, category, pinned } = parsed.data;
  try {
    const row = getDb()
      .prepare(
        `INSERT INTO links (title, url, category, pinned)
         VALUES (?, ?, ?, ?)
         RETURNING ${SELECT_COLUMNS}`
      )
      .get(title, url, category || "General", pinned ? 1 : 0) as unknown as
      | LinkRow
      | undefined;

    if (!row) {
      res.status(500).json({ error: "Failed to save link" });
      return;
    }
    res.status(201).json(formatLink(row));
  } catch (err) {
    logError("link_create_failed", err);
    res.status(500).json({ error: "Failed to save link" });
  }
});

router.patch("/reorder", (req, res) => {
  const parsed = reorderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid reorder payload",
    });
    return;
  }

  try {
    withTransaction((db) => {
      const updateStmt = db.prepare(
        "UPDATE links SET category = ?, position = ? WHERE id = ?"
      );
      for (let index = 0; index < parsed.data.links.length; index += 1) {
        const item = parsed.data.links[index];
        if (!item) continue;
        updateStmt.run(item.category, index, item.id);
      }
    });
    res.status(204).send();
  } catch (err) {
    logError("links_reorder_failed", err);
    res.status(500).json({ error: "Failed to reorder links" });
  }
});

router.patch("/categories/reorder", (req, res) => {
  const parsed = categoryReorderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid category order",
    });
    return;
  }

  try {
    const unique = [...new Set(parsed.data.categories)];
    withTransaction((db) => {
      db.exec("DELETE FROM link_categories");
      const insertStmt = db.prepare(
        "INSERT INTO link_categories (name, position) VALUES (?, ?)"
      );
      for (let index = 0; index < unique.length; index += 1) {
        const name = unique[index];
        if (name !== undefined) {
          insertStmt.run(name, index);
        }
      }
    });
    res.status(204).send();
  } catch (err) {
    logError("link_categories_reorder_failed", err);
    res.status(500).json({ error: "Failed to save folder order" });
  }
});

router.patch("/categories", (req, res) => {
  const parsed = categoryRenameSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid category name",
    });
    return;
  }

  const { from, to } = parsed.data;
  if (from === to) {
    res.status(204).send();
    return;
  }

  try {
    withTransaction((db) => {
      db.prepare("UPDATE links SET category = ? WHERE category = ?").run(
        to,
        from
      );
      db.prepare(
        `INSERT INTO link_categories (name, position)
         SELECT ?, COALESCE((SELECT position FROM link_categories WHERE name = ?), 0)
         ON CONFLICT (name) DO NOTHING`
      ).run(to, from);
      db.prepare("DELETE FROM link_categories WHERE name = ?").run(from);
    });
    res.status(204).send();
  } catch (err) {
    logError("link_category_rename_failed", err, { from, to });
    res.status(500).json({ error: "Failed to rename category" });
  }
});

router.put("/:id", (req, res) => {
  const id = parseLinkId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid link ID" });
    return;
  }

  const parsed = linkInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid link payload",
    });
    return;
  }

  const { title, url, category } = parsed.data;
  try {
    const row = getDb()
      .prepare(
        `UPDATE links
         SET title = ?, url = ?, category = ?
         WHERE id = ?
         RETURNING ${SELECT_COLUMNS}`
      )
      .get(title, url, category || "General", id) as unknown as
      | LinkRow
      | undefined;

    if (!row) {
      res.status(404).json({ error: "Link not found" });
      return;
    }
    res.json(formatLink(row));
  } catch (err) {
    logError("link_update_failed", err, { linkId: id });
    res.status(500).json({ error: "Failed to update link" });
  }
});

router.patch("/:id/pin", (req, res) => {
  const id = parseLinkId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid link ID" });
    return;
  }

  const parsed = pinSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid pin payload" });
    return;
  }

  try {
    const row = getDb()
      .prepare(
        `UPDATE links SET pinned = ? WHERE id = ? RETURNING ${SELECT_COLUMNS}`
      )
      .get(parsed.data.pinned ? 1 : 0, id) as unknown as LinkRow | undefined;

    if (!row) {
      res.status(404).json({ error: "Link not found" });
      return;
    }
    res.json(formatLink(row));
  } catch (err) {
    logError("link_pin_failed", err, { linkId: id });
    res.status(500).json({ error: "Failed to update pin state" });
  }
});

router.delete("/:id", (req, res) => {
  const id = parseLinkId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid link ID" });
    return;
  }

  try {
    const result = getDb()
      .prepare("DELETE FROM links WHERE id = ?")
      .run(id);
    if (result.changes === 0) {
      res.status(404).json({ error: "Link not found" });
      return;
    }
    res.status(204).send();
  } catch (err) {
    logError("link_delete_failed", err, { linkId: id });
    res.status(500).json({ error: "Failed to delete link" });
  }
});

export default router;
