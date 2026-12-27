import assert from "node:assert/strict";
import test from "node:test";
import { getDueReminder } from "../../apps/web/src/lib/todoReminders.ts";

const baseTodo = {
  id: 7,
  title: "Meet",
  status: "todo",
  dueLabel: "2026-12-28",
  reminderTime: "09:30",
};

test("getDueReminder fires inside the 15 minute window once per task time", () => {
  const due = getDueReminder(
    baseTodo,
    new Date(2026, 11, 28, 9, 35, 0)
  );
  assert.deepEqual(due, {
    key: "7:2026-12-28:09:30",
    title: "Meet",
    time: "09:30",
  });
  assert.equal(
    getDueReminder(baseTodo, new Date(2026, 11, 28, 9, 29, 0)),
    null
  );
  assert.equal(
    getDueReminder(baseTodo, new Date(2026, 11, 28, 9, 46, 0)),
    null
  );
  assert.equal(
    getDueReminder(
      { ...baseTodo, status: "done" },
      new Date(2026, 11, 28, 9, 35, 0)
    ),
    null
  );
});

test("getDueReminder does not fire when the reminder toggle is off", () => {
  const now = new Date(2026, 11, 28, 9, 35, 0);
  assert.equal(
    getDueReminder({ ...baseTodo, reminderEnabled: false }, now),
    null
  );
  assert.equal(
    getDueReminder({ ...baseTodo, reminderEnabled: true }, now)?.key,
    "7:2026-12-28:09:30"
  );
});

test("getDueReminder resolves Today and Tomorrow due labels", () => {
  const now = new Date(2026, 11, 27, 18, 0, 0);
  assert.equal(
    getDueReminder(
      { ...baseTodo, dueLabel: "Today", reminderTime: "17:55" },
      now
    )?.key,
    "7:2026-12-27:17:55"
  );
  assert.equal(
    getDueReminder(
      { ...baseTodo, dueLabel: "Tomorrow", reminderTime: "17:55" },
      now
    ),
    null
  );
  assert.equal(
    getDueReminder({ ...baseTodo, reminderTime: null }, now),
    null
  );
});
