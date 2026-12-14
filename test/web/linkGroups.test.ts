import assert from "node:assert/strict";
import test from "node:test";
import { groupByCategory, moveCategory } from "../../apps/web/src/lib/groupByCategory";

test("groups links by category in alphabetical order", () => {
  const links = [
    { id: 1, category: "Work" },
    { id: 2, category: "Learning" },
    { id: 3, category: "Work" },
  ];

  assert.deepEqual(groupByCategory(links), [
    { category: "Learning", items: [links[1]] },
    { category: "Work", items: [links[0], links[2]] },
  ]);
});

test("blank categories fall back to General", () => {
  const links = [
    { id: 1, category: "  " },
    { id: 2, category: "General" },
  ];

  assert.deepEqual(groupByCategory(links), [
    { category: "General", items: links },
  ]);
});

test("respects custom category order with alphabetical fallback for new categories", () => {
  const links = [
    { id: 1, category: "Alpha" },
    { id: 2, category: "Work" },
    { id: 3, category: "Mumbai" },
    { id: 4, category: "General" },
  ];

  assert.deepEqual(
    groupByCategory(links, ["Work", "General"]).map((g) => g.category),
    ["Work", "General", "Alpha", "Mumbai"]
  );
});

test("moves a category before or after another category", () => {
  assert.deepEqual(
    moveCategory(["General", "Mumbai", "Work"], "Work", "General", "before"),
    ["Work", "General", "Mumbai"]
  );
  assert.deepEqual(
    moveCategory(["General", "Mumbai", "Work"], "General", "Mumbai", "after"),
    ["Mumbai", "General", "Work"]
  );
});
