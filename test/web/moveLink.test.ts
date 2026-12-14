import assert from "node:assert/strict";
import test from "node:test";
import { moveLink } from "../../apps/web/src/lib/moveLink";

const links = [
  { id: 1, category: "Work" },
  { id: 2, category: "Work" },
  { id: 3, category: "Work" },
];

test("moves a link before or after another link", () => {
  assert.deepEqual(
    moveLink(links, 3, 1, "before", "Work").map((link) => link.id),
    [3, 1, 2]
  );
  assert.deepEqual(
    moveLink(links, 1, 3, "after", "Work").map((link) => link.id),
    [2, 3, 1]
  );
});

test("moves a link to another category next to a target", () => {
  assert.deepEqual(
    moveLink(links, 1, 2, "after", "Learning").map((link) => ({
      id: link.id,
      category: link.category,
    })),
    [
      { id: 2, category: "Work" },
      { id: 1, category: "Learning" },
      { id: 3, category: "Work" },
    ]
  );
});

test("appends a link to the end of its category", () => {
  assert.deepEqual(
    moveLink(links, 1, null, "after", "Work").map((link) => link.id),
    [2, 3, 1]
  );

  const mixed = [
    { id: 1, category: "Work" },
    { id: 2, category: "Learning" },
    { id: 3, category: "Work" },
    { id: 4, category: "Learning" },
  ];
  assert.deepEqual(
    moveLink(mixed, 2, null, "after", "Learning").map((link) => link.id),
    [1, 3, 4, 2]
  );
});

test("ignores a drop on itself or an unknown target", () => {
  assert.equal(moveLink(links, 1, 1, "before", "Work"), links);
  assert.equal(moveLink(links, 1, 99, "before", "Work"), links);
});
