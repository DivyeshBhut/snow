import assert from "node:assert/strict";
import test from "node:test";
import express from "../../apps/api/node_modules/express/index.js";
import { closeDb, initDb } from "../../apps/api/src/db.js";
import backupRouter from "../../apps/api/src/routes/backup.js";
import linksRouter from "../../apps/api/src/routes/links.js";
import serversRouter from "../../apps/api/src/routes/servers.js";

async function withTestApp(
  mount: (app: express.Express) => void,
  run: (baseUrl: string) => Promise<void>
): Promise<void> {
  initDb(":memory:");
  const app = express();
  app.use(express.json());
  mount(app);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected TCP address from ephemeral test server");
    }
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    closeDb();
  }
}

test("POST /api/servers/:id/run returns 404 when server does not exist", async () => {
  await withTestApp(
    (app) => app.use("/api/servers", serversRouter),
    async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/servers/999/run`, {
        method: "POST",
      });
      assert.equal(response.status, 404);
    }
  );
});

test("backup import and export round-trip links, categories, and servers in SQLite", async () => {
  await withTestApp(
    (app) => {
      app.use("/api/backup", backupRouter);
      app.use("/api/links", linksRouter);
      app.use("/api/servers", serversRouter);
    },
    async (baseUrl) => {
      const importRes = await fetch(`${baseUrl}/api/backup/import`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "replace",
          backup: {
            linkCategories: ["Tools"],
            links: [
              {
                title: "One",
                url: "https://one.example.com",
                category: "Tools",
                pinned: true,
              },
            ],
            servers: [
              {
                name: "Prod",
                host: "10.0.0.1",
                port: 22,
                username: "ops",
                identityFile: "",
                commands: "uptime",
              },
            ],
          },
        }),
      });
      assert.equal(importRes.status, 200);
      const summary = (await importRes.json()) as {
        importedLinks: number;
        importedServers: number;
      };
      assert.equal(summary.importedLinks, 1);
      assert.equal(summary.importedServers, 1);

      const exportRes = await fetch(`${baseUrl}/api/backup`);
      assert.equal(exportRes.status, 200);
      const exported = (await exportRes.json()) as {
        linkCategories: string[];
        links: Array<{ title: string; pinned: boolean }>;
        servers: Array<{ name: string }>;
      };
      assert.deepEqual(exported.linkCategories, ["Tools"]);
      assert.equal(exported.links[0]?.title, "One");
      assert.equal(exported.links[0]?.pinned, true);
      assert.equal(exported.servers[0]?.name, "Prod");
    }
  );
});
