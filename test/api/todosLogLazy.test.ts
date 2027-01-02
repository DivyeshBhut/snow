import assert from "node:assert/strict";
import test from "node:test";
import express from "../../apps/api/node_modules/express/index.js";
import { closeDb, initDb } from "../../apps/api/src/db.js";
import todosRouter from "../../apps/api/src/routes/todos.js";

async function withTodosApp(
  run: (baseUrl: string) => Promise<void>
): Promise<void> {
  initDb(":memory:");
  const app = express();
  app.use(express.json());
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

test("todos scope=open and lazy logbook summary/month endpoints work accurately", async () => {
  await withTodosApp(async (baseUrl) => {
    const post = (body: object) =>
      fetch(`${baseUrl}/api/todos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }).then((r) => r.json());

    const openTask = await post({
      title: "Course",
      dueLabel: "2027-01-02",
      status: "todo",
    });
    const step = await fetch(`${baseUrl}/api/todos/${openTask.id}/subtasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Module 1" }),
    }).then((r) => r.json());

    await fetch(`${baseUrl}/api/todos/${openTask.id}/subtasks/${step.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ done: true, completedDate: "2026-12-15" }),
    });

    await post({
      title: "Done Dec",
      status: "done",
      completedDate: "2026-12-20",
    });
    await post({
      title: "Done Nov",
      status: "done",
      completedDate: "2026-11-10",
    });

    // scope=open excludes completed tasks
    const openRows = await fetch(`${baseUrl}/api/todos?scope=open`).then((r) =>
      r.json()
    );
    assert.equal(openRows.length, 1);
    assert.equal(openRows[0].title, "Course");

    // summary aggregates both done tasks and done subtasks on open tasks
    const summary = await fetch(`${baseUrl}/api/todos/log/summary`).then((r) =>
      r.json()
    );
    assert.equal(summary.totalCount, 3);
    assert.deepEqual(summary.months, [
      { monthKey: "2026-12", count: 2 },
      { monthKey: "2026-11", count: 1 },
    ]);

    // month query returns only that month
    const dec = await fetch(`${baseUrl}/api/todos/log?month=2026-12`).then(
      (r) => r.json()
    );
    assert.equal(dec.tasks.length, 1);
    assert.equal(dec.tasks[0].title, "Done Dec");
    assert.equal(dec.steps.length, 1);
    assert.equal(dec.steps[0].stepTitle, "Module 1");

    // invalid month rejected
    const bad = await fetch(`${baseUrl}/api/todos/log?month=bad`);
    assert.equal(bad.status, 400);
  });
});
