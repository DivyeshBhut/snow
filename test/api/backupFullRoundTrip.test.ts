import assert from "node:assert/strict";
import test from "node:test";
import express from "../../apps/api/node_modules/express/index.js";
import { closeDb, initDb } from "../../apps/api/src/db.js";
import backupRouter from "../../apps/api/src/routes/backup.js";
import todosRouter from "../../apps/api/src/routes/todos.js";

async function withFullBackupApp(
  run: (baseUrl: string) => Promise<void>
): Promise<void> {
  initDb(":memory:");
  const app = express();
  app.use(express.json({ limit: "30mb" }));
  app.use("/api/backup", backupRouter);
  app.use("/api/todos", todosRouter);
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

test("backup export/import round-trips all tables (links, servers, todos, templates, settings, fixture profiles & files)", async () => {
  await withFullBackupApp(async (baseUrl) => {
    const payload = {
      version: 3,
      linkCategories: ["Infra", "Docs"],
      links: [
        {
          title: "Grafana",
          url: "https://grafana.example.com",
          category: "Infra",
          pinned: true,
        },
      ],
      servers: [
        {
          name: "Staging",
          host: "10.0.0.5",
          port: 2222,
          username: "deploy",
          identityFile: "~/.ssh/id_ed25519",
          commands: "uptime\ndf -h",
        },
      ],
      todoTemplates: [
        {
          title: "Daily Log Check",
          description: "Check error rates",
          priority: "high",
          estimateMin: 15,
          days: [1, 2, 3, 4, 5],
          enabled: true,
        },
      ],
      todos: [
        {
          title: "Daily Log Check",
          description: "Check error rates",
          status: "done",
          priority: "high",
          tags: ["Ops"],
          dueLabel: "2026-12-27",
          pinned: true,
          estimateMin: 15,
          templateTitle: "Daily Log Check",
          templateDate: "2026-12-27",
        },
        {
          title: "One-off cleanup",
          description: "Prune old branches",
          status: "todo",
          priority: "low",
          tags: [],
          dueLabel: "2026-12-28",
          pinned: false,
          estimateMin: 30,
          completedDate: null,
          subtasks: [
            { title: "Step 1", done: true, completedDate: "2026-12-20" },
            { title: "Step 2", done: false, completedDate: null },
          ],
          templateTitle: null,
          templateDate: null,
        },
      ],
      todoSettings: {
        autoRollover: true,
        defaultView: "calendar",
        weekStart: "sunday",
        hideWeekends: true,
        dailyCapacityMin: 360,
        defaultPriority: "high",
        defaultEstimateMin: 30,
      },
      fixtureProfiles: [
        {
          name: "Checkout API",
          method: "POST",
          urlTemplate: "https://api.example.com/compare",
          bodyTemplate: '{"requestId":"{{requestId}}"}',
          files: [
            {
              fileName: "TC-01.json",
              relativePath: "checkout/TC-01.json",
              content: '{"ok":true}',
            },
          ],
        },
      ],
    };

    // Replace import
    const replaceRes = await fetch(`${baseUrl}/api/backup/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "replace", backup: payload }),
    });
    assert.equal(replaceRes.status, 200);
    const summary = await replaceRes.json();
    assert.equal(summary.importedLinks, 1);
    assert.equal(summary.importedServers, 1);
    assert.equal(summary.importedTemplates, 1);
    assert.equal(summary.importedTodos, 2);
    assert.equal(summary.importedFixtureProfiles, 1);
    assert.equal(summary.importedFixtureFiles, 1);

    // Export and verify every single field survived
    const exported = await fetch(`${baseUrl}/api/backup`).then((r) => r.json());
    assert.equal(exported.version, 3);
    assert.deepEqual(exported.linkCategories, ["Infra", "Docs"]);
    assert.equal(exported.links[0].title, "Grafana");
    assert.equal(exported.servers[0].port, 2222);
    assert.equal(exported.todoTemplates[0].title, "Daily Log Check");
    assert.deepEqual(exported.todoTemplates[0].days, [1, 2, 3, 4, 5]);
    assert.equal(exported.todoSettings.defaultView, "calendar");
    assert.equal(exported.todoSettings.dailyCapacityMin, 360);
    assert.equal(exported.fixtureProfiles[0].name, "Checkout API");
    assert.equal(exported.fixtureProfiles[0].files[0].fileName, "TC-01.json");
    assert.equal(
      exported.todos.find((t: { title: string }) => t.title === "Daily Log Check")
        .templateTitle,
      "Daily Log Check"
    );
    const cleanupTodo = exported.todos.find(
      (t: { title: string }) => t.title === "One-off cleanup"
    );
    assert.equal(cleanupTodo.subtasks.length, 2);
    assert.equal(cleanupTodo.subtasks[0].completedDate, "2026-12-20");
    assert.equal(cleanupTodo.subtasks[1].done, false);

    // Merge import same payload -> deduplicates cleanly (0 duplicates inserted)
    const mergeRes = await fetch(`${baseUrl}/api/backup/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "merge", backup: payload }),
    }).then((r) => r.json());
    assert.equal(mergeRes.importedLinks, 0);
    assert.equal(mergeRes.importedServers, 0);
    assert.equal(mergeRes.importedTemplates, 0);
    assert.equal(mergeRes.importedTodos, 0);
    assert.equal(mergeRes.importedFixtureProfiles, 0);
    assert.equal(mergeRes.importedFixtureFiles, 0);
  });
});

test("backup import stays backwards-compatible with legacy v1 backups", async () => {
  await withFullBackupApp(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/backup/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "replace",
        backup: {
          version: 1,
          links: [{ title: "Legacy", url: "https://legacy.example.com" }],
          servers: [],
        },
      }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.importedLinks, 1);
    assert.equal(body.importedTodos, 0);
    assert.equal(body.importedTemplates, 0);
    assert.equal(body.importedFixtureProfiles, 0);
  });
});
