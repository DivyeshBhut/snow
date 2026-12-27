import assert from "node:assert/strict";
import test from "node:test";
import express from "../../apps/api/node_modules/express/index.js";
import { closeDb, initDb } from "../../apps/api/src/db.js";
import linksRouter from "../../apps/api/src/routes/links.js";

async function withLinksApp(
  run: (baseUrl: string) => Promise<void>
): Promise<void> {
  initDb(":memory:");
  const app = express();
  app.use(express.json());
  app.use("/api/links", linksRouter);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected TCP address");
    }
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    closeDb();
  }
}

test("links CRUD, pin, reorder, and category management work end-to-end", async () => {
  await withLinksApp(async (baseUrl) => {
    const createA = await fetch(`${baseUrl}/api/links`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Docs",
        url: "https://docs.example.com",
        category: "Eng",
      }),
    });
    assert.equal(createA.status, 201);
    const linkA = await createA.json();

    const linkB = await fetch(`${baseUrl}/api/links`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Status",
        url: "https://status.example.com",
        category: "Ops",
      }),
    }).then((r) => r.json());

    // Update link
    const updated = await fetch(`${baseUrl}/api/links/${linkA.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "API Docs",
        url: "https://docs.example.com/v2",
        category: "Eng",
      }),
    }).then((r) => r.json());
    assert.equal(updated.title, "API Docs");

    // Pin toggle
    const pinned = await fetch(`${baseUrl}/api/links/${linkB.id}/pin`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pinned: true }),
    }).then((r) => r.json());
    assert.equal(pinned.pinned, true);

    // Reorder links
    const reorderRes = await fetch(`${baseUrl}/api/links/reorder`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        links: [
          { id: linkA.id, category: "Eng" },
          { id: linkB.id, category: "Ops" },
        ],
      }),
    });
    assert.equal(reorderRes.status, 204);

    // Rename & reorder categories
    const renameCat = await fetch(`${baseUrl}/api/links/categories`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ from: "Eng", to: "Engineering" }),
    });
    assert.equal(renameCat.status, 204);

    const catOrder = await fetch(`${baseUrl}/api/links/categories/reorder`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ categories: ["Ops", "Engineering"] }),
    });
    assert.equal(catOrder.status, 204);

    const categories = await fetch(`${baseUrl}/api/links/categories`).then((r) =>
      r.json()
    );
    assert.deepEqual(categories, ["Ops", "Engineering"]);

    // Delete & 404 check
    const delRes = await fetch(`${baseUrl}/api/links/${linkA.id}`, {
      method: "DELETE",
    });
    assert.equal(delRes.status, 204);
    const missing = await fetch(`${baseUrl}/api/links/${linkA.id}`, {
      method: "DELETE",
    });
    assert.equal(missing.status, 404);
  });
});
