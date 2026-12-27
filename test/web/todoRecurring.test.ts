import assert from "node:assert/strict";
import test from "node:test";
import { getRecurringOccurrencesForDay } from "../../apps/web/src/lib/todoRecurring.ts";

const meet = {
  id: 1,
  days: [1, 2, 3, 4, 5, 6],
  enabled: true,
};

test("recurring templates show on scheduled future days until materialized", () => {
  const today = "2026-12-27";
  assert.deepEqual(
    getRecurringOccurrencesForDay(
      [meet],
      "2026-12-29",
      2,
      new Set(),
      today
    ).map((t) => t.id),
    [1]
  );
  assert.deepEqual(
    getRecurringOccurrencesForDay(
      [meet],
      "2026-12-29",
      2,
      new Set(["1:2026-12-29"]),
      today
    ),
    []
  );
  assert.deepEqual(
    getRecurringOccurrencesForDay([meet], "2026-12-27", 0, new Set(), today),
    []
  );
  assert.deepEqual(
    getRecurringOccurrencesForDay(
      [{ ...meet, enabled: false }],
      "2026-12-29",
      2,
      new Set(),
      today
    ),
    []
  );
  assert.deepEqual(
    getRecurringOccurrencesForDay(
      [meet],
      "2026-12-26",
      6,
      new Set(),
      today
    ),
    []
  );
});
