import { Router } from "express";
import { z } from "zod";
import { pool, type LinkRow } from "../db.js";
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

router.get("/", async (_req, res) => {
  try {
    const result = await pool.query<LinkRow>(
      `SELECT ${SELECT_COLUMNS} FROM links ORDER BY pinned DESC, position ASC, id DESC`
    );
    res.json(result.rows.map(formatLink));
  } catch (err) {
    logError("links_list_failed", err);
    res.status(500).json({ error: "Failed to fetch links" });
  }
});

router.get("/categories", async (_req, res) => {
  try {
    const result = await pool.query<{ name: string }>(
      "SELECT name FROM link_categories ORDER BY position ASC, name ASC"
    );
    res.json(result.rows.map((row) => row.name));
  } catch (err) {
    logError("link_categories_list_failed", err);
    res.status(500).json({ error: "Failed to fetch link categories" });
  }
});

router.post("/", async (req, res) => {
  const parsed = linkInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid link payload",
    });
    return;
  }

  const { title, url, category, pinned } = parsed.data;
  try {
    const result = await pool.query<LinkRow>(
      `INSERT INTO links (title, url, category, pinned)
       VALUES ($1, $2, $3, $4)
       RETURNING ${SELECT_COLUMNS}`,
      [title, url, category || "General", Boolean(pinned)]
    );
    const row = result.rows[0];
    if (!row) {
      res.status(500).json({ error: "Failed to save link" });
      return;
    }
    res.status(201).json(formatLink(row));
  } catch (err) {
    logError("link_create_failed", err, { category });
    res.status(500).json({ error: "Failed to save link" });
  }
});

router.patch("/reorder", async (req, res) => {
  const parsed = reorderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid reorder payload",
    });
    return;
  }

  const ids = parsed.data.links.map((link) => link.id);
  const categories = parsed.data.links.map((link) => link.category);
  const positions = parsed.data.links.map((_, index) => index);

  try {
    await pool.query(
      `UPDATE links AS link
       SET category = updates.category, position = updates.position
       FROM (
         SELECT unnest($1::int[]) AS id,
                unnest($2::text[]) AS category,
                unnest($3::int[]) AS position
       ) AS updates
       WHERE link.id = updates.id`,
      [ids, categories, positions]
    );
    res.status(204).send();
  } catch (err) {
    logError("links_reorder_failed", err, { count: ids.length });
    res.status(500).json({ error: "Failed to save link order" });
  }
});

router.patch("/categories/reorder", async (req, res) => {
  const parsed = categoryReorderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid category order payload",
    });
    return;
  }

  const names = [...new Set(parsed.data.categories)];
  const positions = names.map((_, index) => index);
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM link_categories");
    await client.query(
      `INSERT INTO link_categories (name, position)
       SELECT unnest($1::text[]), unnest($2::int[])`,
      [names, positions]
    );
    await client.query("COMMIT");
    res.status(204).send();
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    logError("link_categories_reorder_failed", err, { count: names.length });
    res.status(500).json({ error: "Failed to save folder order" });
  } finally {
    client.release();
  }
});

router.patch("/categories", async (req, res) => {
  const parsed = categoryRenameSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid category payload",
    });
    return;
  }

  const { from, to } = parsed.data;
  if (from === to) {
    res.status(204).send();
    return;
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "UPDATE links SET category = $1 WHERE category = $2",
      [to, from]
    );
    await client.query(
      `INSERT INTO link_categories (name, position)
       SELECT $1, position FROM link_categories WHERE name = $2
       ON CONFLICT (name) DO NOTHING`,
      [to, from]
    );
    await client.query("DELETE FROM link_categories WHERE name = $1", [from]);
    await client.query("COMMIT");
    res.status(204).send();
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    logError("link_category_rename_failed", err, { from, to });
    res.status(500).json({ error: "Failed to rename category" });
  } finally {
    client.release();
  }
});

router.put("/:id", async (req, res) => {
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

  const { title, url, category, pinned } = parsed.data;
  try {
    const result = await pool.query<LinkRow>(
      `UPDATE links
       SET title = $1, url = $2, category = $3, pinned = COALESCE($4, pinned)
       WHERE id = $5
       RETURNING ${SELECT_COLUMNS}`,
      [title, url, category || "General", pinned ?? null, id]
    );
    const row = result.rows[0];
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

router.patch("/:id/pin", async (req, res) => {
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
    const result = await pool.query<LinkRow>(
      `UPDATE links SET pinned = $1 WHERE id = $2 RETURNING ${SELECT_COLUMNS}`,
      [parsed.data.pinned, id]
    );
    const row = result.rows[0];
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

router.delete("/:id", async (req, res) => {
  const id = parseLinkId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid link ID" });
    return;
  }

  try {
    const result = await pool.query("DELETE FROM links WHERE id = $1", [id]);
    if (result.rowCount === 0) {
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
