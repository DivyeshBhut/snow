import assert from "node:assert/strict";
import test from "node:test";
import express from "../../apps/api/node_modules/express/index.js";
import { closeDb, initDb } from "../../apps/api/src/db.js";
import serversRouter from "../../apps/api/src/routes/servers.js";

async function withServersApp(
  run: (baseUrl: string) => Promise<void>
): Promise<void> {
  process.env.ENCRYPTION_KEY = "test-secret-key-for-servers-crud";
  initDb(":memory:");
  const app = express();
  app.use(express.json());
  app.use("/api/servers", serversRouter);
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

test("servers CRUD redacts passwords, supports reorder, and handles 404s", async () => {
  await withServersApp(async (baseUrl) => {
    const createdRes = await fetch(`${baseUrl}/api/servers`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "QA-1",
        host: "10.0.0.10",
        port: 22,
        username: "deploy",
        password: "super-secret-password",
        commands: "uptime",
      }),
    });
    assert.equal(createdRes.status, 201);
    const serverA = await createdRes.json();
    assert.equal(serverA.hasPassword, true);
    assert.equal("password" in serverA, false);

    const serverB = await fetch(`${baseUrl}/api/servers`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "QA-2",
        host: "10.0.0.11",
        port: 22,
        username: "deploy",
        commands: "ls -la",
      }),
    }).then((r) => r.json());
    assert.equal(serverB.hasPassword, false);

    // Reorder
    const reorderRes = await fetch(`${baseUrl}/api/servers/reorder`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: [serverB.id, serverA.id] }),
    });
    assert.equal(reorderRes.status, 204);

    const list = await fetch(`${baseUrl}/api/servers`).then((r) => r.json());
    assert.equal(list[0].id, serverB.id);
    assert.equal(list[1].id, serverA.id);
    assert.equal("password" in list[1], false);

    // Delete & 404 check
    const del = await fetch(`${baseUrl}/api/servers/${serverA.id}`, {
      method: "DELETE",
    });
    assert.equal(del.status, 204);
    const missing = await fetch(`${baseUrl}/api/servers/${serverA.id}`, {
      method: "DELETE",
    });
    assert.equal(missing.status, 404);
  });
});
