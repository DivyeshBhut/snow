import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import express from "../../apps/api/node_modules/express/index.js";
import { closeDb, initDb } from "../../apps/api/src/db.js";
import todosRouter from "../../apps/api/src/routes/todos.js";

async function withTodosServer(
  run: (baseUrl: string) => Promise<void>
): Promise<void> {
  initDb(":memory:");
  const app = express();
  app.use(express.json());
  app.use("/api/todos", todosRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  try {
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected TCP address from ephemeral test server");
    }
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    closeDb();
  }
}

test("todo settings, daily templates, deduplicated sync, rollover, and reorder", async () => {
  await withTodosServer(async (baseUrl) => {
    // 1. Settings round-trip
    const initialSettings = await fetch(`${baseUrl}/api/todos/settings`).then(
      (r) => r.json()
    );
    assert.equal(initialSettings.autoRollover, false);
    assert.equal(initialSettings.defaultView, "board");

    const updatedSettings = await fetch(`${baseUrl}/api/todos/settings`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        autoRollover: true,
        defaultView: "calendar",
        weekStart: "sunday",
        hideWeekends: true,
        dailyCapacityMin: 360,
        defaultPriority: "high",
        defaultEstimateMin: 30,
        notificationsEnabled: false,
      }),
    }).then((r) => r.json());
    assert.equal(updatedSettings.autoRollover, true);
    assert.equal(updatedSettings.defaultView, "calendar");
    assert.equal(updatedSettings.dailyCapacityMin, 360);
    assert.equal(updatedSettings.notificationsEnabled, false);

    // 2. Create daily template (every day)
    const tplRes = await fetch(`${baseUrl}/api/todos/templates`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Review staging logs",
        priority: "high",
        estimateMin: 15,
        days: [0, 1, 2, 3, 4, 5, 6],
        reminderTime: "09:15",
        reminderEnabled: false,
      }),
    });
    assert.equal(tplRes.status, 201);
    const tpl = await tplRes.json();
    assert.equal(tpl.reminderTime, "09:15");
    assert.equal(tpl.reminderEnabled, false);

    const missingReminderRes = await fetch(`${baseUrl}/api/todos`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Missing reminder time", reminderEnabled: true }),
    });
    assert.equal(missingReminderRes.status, 400);

    // 3. Sync daily twice on same date -> creates only once
    const firstSync = await fetch(`${baseUrl}/api/todos/sync-daily`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: "2026-12-27" }),
    }).then((r) => r.json());
    assert.equal(firstSync.createdCount, 1);

    const secondSync = await fetch(`${baseUrl}/api/todos/sync-daily`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: "2026-12-27" }),
    }).then((r) => r.json());
    assert.equal(secondSync.createdCount, 0);

    // 4. Create a past unfinished task & past done task, verify auto-rollover moves only unfinished
    const pastOpen = await fetch(`${baseUrl}/api/todos`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Past open task",
        dueLabel: "2026-12-25",
        status: "todo",
      }),
    }).then((r) => r.json());

    const pastDone = await fetch(`${baseUrl}/api/todos`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Past completed task",
        dueLabel: "2026-12-25",
        status: "done",
      }),
    }).then((r) => r.json());

    const rollSync = await fetch(`${baseUrl}/api/todos/sync-daily`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: "2026-12-27" }),
    }).then((r) => r.json());
    assert.equal(rollSync.rolledOverCount, 1);

    const todosAfterRoll = await fetch(`${baseUrl}/api/todos`).then((r) =>
      r.json()
    );
    assert.equal(
      todosAfterRoll.find((t: { id: number }) => t.id === pastOpen.id).dueLabel,
      "2026-12-27"
    );
    assert.equal(
      todosAfterRoll.find((t: { id: number }) => t.id === pastDone.id).dueLabel,
      "2026-12-25"
    );

    // 5. Reorder todos persists position across all items
    const syncedTodo = todosAfterRoll.find(
      (t: { title: string }) => t.title === "Review staging logs"
    );
    assert.equal(syncedTodo.reminderTime, "09:15");
    assert.equal(syncedTodo.reminderEnabled, false);
    const reorderRes = await fetch(`${baseUrl}/api/todos/reorder`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: [pastDone.id, pastOpen.id, syncedTodo.id] }),
    });
    assert.equal(reorderRes.status, 204);

    const todosReordered = await fetch(`${baseUrl}/api/todos`).then((r) =>
      r.json()
    );
    assert.equal(todosReordered[0].id, pastDone.id);
    assert.equal(todosReordered[1].id, pastOpen.id);
    assert.equal(todosReordered[2].id, syncedTodo.id);

    // 6. Edit, pause template, verify weekday filtering & streak calculation
    const patchedTodo = await fetch(`${baseUrl}/api/todos/${pastOpen.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Past open renamed",
        estimateMin: 90,
        reminderTime: "08:45",
        reminderEnabled: false,
      }),
    }).then((r) => r.json());
    assert.equal(patchedTodo.title, "Past open renamed");
    assert.equal(patchedTodo.estimateMin, 90);
    assert.equal(patchedTodo.reminderTime, "08:45");
    assert.equal(patchedTodo.reminderEnabled, false);

    // Pause template -> sync on another day should NOT create a task
    await fetch(`${baseUrl}/api/todos/templates/${tpl.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: false }),
    });
    const pausedSync = await fetch(`${baseUrl}/api/todos/sync-daily`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: "2026-12-28" }),
    }).then((r) => r.json());
    assert.equal(pausedSync.createdCount, 0);

    // Re-enable template, sync yesterday + today, mark both done -> streak = 2
    const now = new Date();
    const toIso = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
        d.getDate()
      ).padStart(2, "0")}`;
    const todayIso = toIso(now);
    const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    const yesterdayIso = toIso(yest);

    await fetch(`${baseUrl}/api/todos/templates/${tpl.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: true }),
    });
    await fetch(`${baseUrl}/api/todos/sync-daily`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: yesterdayIso }),
    });
    await fetch(`${baseUrl}/api/todos/sync-daily`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: todayIso }),
    });
    const allNow = await fetch(`${baseUrl}/api/todos`).then((r) => r.json());
    for (const item of allNow) {
      if (
        item.templateId === tpl.id &&
        (item.templateDate === yesterdayIso || item.templateDate === todayIso)
      ) {
        await fetch(`${baseUrl}/api/todos/${item.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "done" }),
        });
      }
    }
    const templatesWithStreak = await fetch(
      `${baseUrl}/api/todos/templates`
    ).then((r) => r.json());
    assert.equal(
      templatesWithStreak.find((t: { id: number }) => t.id === tpl.id).streak,
      2
    );

    // 7. Manual rollover endpoint + delete & 404 checks
    const staleOpen = await fetch(`${baseUrl}/api/todos`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Stale task",
        dueLabel: "2026-12-01",
        status: "in-progress",
      }),
    }).then((r) => r.json());
    const manualRoll = await fetch(`${baseUrl}/api/todos/rollover`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: todayIso }),
    }).then((r) => r.json());
    assert.equal(manualRoll.rolledOverCount >= 1, true);

    const delTodo = await fetch(`${baseUrl}/api/todos/${staleOpen.id}`, {
      method: "DELETE",
    });
    assert.equal(delTodo.status, 204);
    assert.equal(
      (
        await fetch(`${baseUrl}/api/todos/${staleOpen.id}`, {
          method: "DELETE",
        })
      ).status,
      404
    );

    // 8. Template delete works
    const delTpl = await fetch(`${baseUrl}/api/todos/templates/${tpl.id}`, {
      method: "DELETE",
    });
    assert.equal(delTpl.status, 204);
    assert.equal(
      (
        await fetch(`${baseUrl}/api/todos/templates/${tpl.id}`, {
          method: "DELETE",
        })
      ).status,
      404
    );
  });
});

test("todo subtasks CRUD, dated completion, and completedDate lifecycle", async () => {
  await withTodosServer(async (baseUrl) => {
    const course = await fetch(`${baseUrl}/api/todos`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Complete TypeScript Course",
        dueLabel: "2026-12-29",
      }),
    }).then((r) => r.json());
    assert.equal(course.completedDate, null);
    assert.deepEqual(course.subtasks, []);

    const stepRes = await fetch(`${baseUrl}/api/todos/${course.id}/subtasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Part 1 — Generics" }),
    });
    assert.equal(stepRes.status, 201);
    const step = await stepRes.json();
    assert.equal(step.done, false);
    assert.equal(step.completedDate, null);

    // Toggle done with explicit past date
    const doneStep = await fetch(
      `${baseUrl}/api/todos/${course.id}/subtasks/${step.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ done: true, completedDate: "2026-12-09" }),
      }
    ).then((r) => r.json());
    assert.equal(doneStep.done, true);
    assert.equal(doneStep.completedDate, "2026-12-09");

    // Verify GET /api/todos returns the nested subtask with its date
    const allTodos = await fetch(`${baseUrl}/api/todos`).then((r) => r.json());
    const fetchedCourse = allTodos.find(
      (t: { id: number }) => t.id === course.id
    );
    assert.equal(fetchedCourse.subtasks.length, 1);
    assert.equal(fetchedCourse.subtasks[0].completedDate, "2026-12-09");

    // Uncheck step -> clears completedDate
    const undoneStep = await fetch(
      `${baseUrl}/api/todos/${course.id}/subtasks/${step.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ done: false }),
      }
    ).then((r) => r.json());
    assert.equal(undoneStep.done, false);
    assert.equal(undoneStep.completedDate, null);

    // Mark parent done -> auto-stamps completedDate; uncheck -> clears it
    const completedCourse = await fetch(`${baseUrl}/api/todos/${course.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "done" }),
    }).then((r) => r.json());
    assert.match(completedCourse.completedDate, /^\d{4}-\d{2}-\d{2}$/);

    const reopenedCourse = await fetch(`${baseUrl}/api/todos/${course.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "todo" }),
    }).then((r) => r.json());
    assert.equal(reopenedCourse.completedDate, null);

    // Delete subtask
    const delStep = await fetch(
      `${baseUrl}/api/todos/${course.id}/subtasks/${step.id}`,
      { method: "DELETE" }
    );
    assert.equal(delStep.status, 204);
    assert.equal(
      (
        await fetch(`${baseUrl}/api/todos/${course.id}/subtasks/${step.id}`, {
          method: "DELETE",
        })
      ).status,
      404
    );

    // Invalid subtask ID returns 400
    assert.equal(
      (
        await fetch(`${baseUrl}/api/todos/${course.id}/subtasks/abc`, {
          method: "DELETE",
        })
      ).status,
      400
    );
  });
});
