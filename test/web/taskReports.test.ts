import assert from "node:assert/strict";
import test from "node:test";
import {
  buildReportCsv,
  buildReportData,
  formatReportText,
  getAvailableReportMonths,
  groupCompletedByDate,
} from "../../apps/web/src/lib/taskReports.ts";
import type { Task } from "../../apps/web/src/lib/tasksApi.ts";

function makeTask(overrides: Partial<Task> & Pick<Task, "id" | "title">): Task {
  return {
    description: "",
    status: "todo",
    priority: "medium",
    tags: [],
    dueLabel: "2026-12-29",
    pinned: false,
    estimateMin: null,
    sortOrder: 0,
    templateId: null,
    reminderTime: null,
    completedDate: null,
    subtasks: [],
    createdAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  } as Task;
}

const sampleTasks: Task[] = [
  makeTask({
    id: 1,
    title: "Ship Reports view",
    description: "Clean single-column summary\nSecond line",
    status: "done",
    completedDate: "2026-12-29",
    subtasks: [
      { id: 10, todoId: 1, title: "Design sheet", done: true, completedDate: "2026-12-28", sortOrder: 0 },
      { id: 11, todoId: 1, title: "Add CSV export", done: true, completedDate: "2026-12-29", sortOrder: 1 },
    ],
  }),
  makeTask({
    id: 2,
    title: "Pay electricity bill",
    status: "done",
    completedDate: "2026-12-27",
  }),
  makeTask({
    id: 3,
    title: "TypeScript Deep Dive",
    description: "Course notes",
    status: "todo",
    dueLabel: "Later",
    subtasks: [
      { id: 20, todoId: 3, title: "Part 1 - Generics", done: true, completedDate: "2026-12-20", sortOrder: 0 },
      { id: 21, todoId: 3, title: "Part 2 - Narrowing", done: true, completedDate: "2026-11-28", sortOrder: 1 },
      { id: 22, todoId: 3, title: "Part 3 - Conditional", done: false, completedDate: null, sortOrder: 2 },
    ],
  }),
];

test("getAvailableReportMonths collects done task and dated step months descending", () => {
  const months = getAvailableReportMonths(sampleTasks, "2026-12-29");
  assert.deepEqual(months, ["2026-12", "2026-11"]);
});

test("buildReportData splits completed tasks and ongoing steps in ascending order", () => {
  const report = buildReportData(sampleTasks, "2026-12", "2026-12-29");
  assert.equal(report.tasks.length, 2);
  assert.equal(report.tasks[0]?.title, "Pay electricity bill");
  assert.equal(report.tasks[1]?.title, "Ship Reports view");
  assert.equal(report.ongoing.length, 1);
  assert.equal(report.ongoing[0]?.title, "TypeScript Deep Dive");
  assert.equal(report.ongoing[0]?.doneTotal, 2);
  assert.equal(report.ongoing[0]?.totalSteps, 3);
  assert.equal(report.ongoing[0]?.stepsInPeriod.length, 1);
  assert.equal(report.ongoing[0]?.stepsInPeriod[0]?.title, "Part 1 - Generics");

  const groups = groupCompletedByDate([
    ...report.tasks,
    {
      ...report.tasks[1]!,
      key: "task-99",
      id: 99,
      title: "Second task same day",
    },
  ]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0]?.items.length, 1);
  assert.equal(groups[1]?.items.length, 2);
});

test("formatReportText excludes hidden items and toggles notes and intro", () => {
  const report = buildReportData(sampleTasks, "2026-12", "2026-12-29");
  const excluded = new Set(["task-2"]);

  const plainNoNotes = formatReportText(
    report,
    excluded,
    "plain",
    false,
    "Quick update for Dec."
  );
  assert.ok(plainNoNotes.includes("Quick update for Dec."));
  assert.ok(plainNoNotes.includes("Ship Reports view"));
  assert.ok(!plainNoNotes.includes("Pay electricity bill"));
  assert.ok(!plainNoNotes.includes("Note: Clean single-column summary"));
  assert.ok(plainNoNotes.includes("TypeScript Deep Dive (2/3 steps)"));

  const mdWithNotes = formatReportText(report, excluded, "markdown", true);
  assert.ok(mdWithNotes.includes("## "));
  assert.ok(mdWithNotes.includes("### Completed tasks"));
  assert.ok(mdWithNotes.includes("Note: Clean single-column summary"));
});

test("buildReportCsv respects excluded items and notes toggle", () => {
  const report = buildReportData(sampleTasks, "2026-12", "2026-12-29");
  const excluded = new Set(["task-2"]);
  const csv = buildReportCsv(report, excluded, true);
  const lines = csv.split("\n");
  assert.equal(lines[0], "Date,Type,Task,Step / Detail,Progress,Notes");
  assert.equal(lines.length, 3); // header + 1 task + 1 ongoing step
  assert.ok(csv.includes("Ship Reports view"));
  assert.ok(!csv.includes("Pay electricity bill"));
  assert.ok(csv.includes("Clean single-column summary Second line"));
});
