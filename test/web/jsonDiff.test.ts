import assert from "node:assert/strict";
import test from "node:test";
import {
  canonicalizeJson,
  diffJson,
  diffJsonLines,
  diffLines,
  inlineDiff,
} from "../../apps/web/src/lib/jsonDiff";

test("identical documents produce no differences", () => {
  assert.deepEqual(
    diffJson(
      { name: "Utility", items: [1, 2], nested: { enabled: true } },
      { name: "Utility", items: [1, 2], nested: { enabled: true } }
    ),
    []
  );
});

test("added, removed, and changed leaves are reported", () => {
  const diff = diffJson(
    {
      name: "Utility",
      version: 1,
      obsolete: true,
      settings: { theme: "light" },
    },
    {
      name: "Utility",
      version: 2,
      settings: { theme: "dark" },
      features: ["json-diff"],
    }
  );

  assert.deepEqual(diff, [
    { path: "$.version", kind: "changed", before: 1, after: 2 },
    { path: "$.obsolete", kind: "removed", before: true },
    {
      path: "$.settings.theme",
      kind: "changed",
      before: "light",
      after: "dark",
    },
    { path: "$.features", kind: "added", after: ["json-diff"] },
  ]);
});

test("arrays compare by index", () => {
  assert.deepEqual(diffJson({ items: [1, 2, 3] }, { items: [1, 4] }), [
    { path: "$.items[1]", kind: "changed", before: 2, after: 4 },
    { path: "$.items[2]", kind: "removed", before: 3 },
  ]);
});

test("a type change is reported as one entry", () => {
  assert.deepEqual(diffJson({ value: { a: 1 } }, { value: "text" }), [
    {
      path: "$.value",
      kind: "changed",
      before: { a: 1 },
      after: "text",
    },
  ]);
});

test("paths quote keys that are not identifiers", () => {
  assert.deepEqual(diffJson({ "a-b": 1 }, { "a-b": 2 }), [
    { path: '$["a-b"]', kind: "changed", before: 1, after: 2 },
  ]);
});

test("keys sort recursively for stable display", () => {
  assert.deepEqual(canonicalizeJson({ b: 1, a: { d: 2, c: [3, { f: 4, e: 5 }] } }), {
    a: { c: [3, { e: 5, f: 4 }], d: 2 },
    b: 1,
  });
});

test("line diff pairs changed lines", () => {
  assert.deepEqual(diffLines(["a", "b", "c"], ["a", "x", "c"]), [
    { kind: "equal", left: 0, right: 0 },
    { kind: "changed", left: 1, right: 1 },
    { kind: "equal", left: 2, right: 2 },
  ]);
});

test("line diff reports added and removed lines", () => {
  assert.deepEqual(diffLines(["a", "c"], ["a", "b", "c"]), [
    { kind: "equal", left: 0, right: 0 },
    { kind: "added", left: null, right: 1 },
    { kind: "equal", left: 1, right: 2 },
  ]);
  assert.deepEqual(diffLines(["a", "b", "c"], ["a", "c"]), [
    { kind: "equal", left: 0, right: 0 },
    { kind: "removed", left: 1, right: null },
    { kind: "equal", left: 2, right: 1 },
  ]);
});

test("line diff ignores moved trailing commas", () => {
  assert.deepEqual(diffLines(['  "notes"'], ['  "notes",', '  "json-diff"']), [
    { kind: "equal", left: 0, right: 0 },
    { kind: "added", left: null, right: 1 },
  ]);
});

test("line diff aligns replacement blocks", () => {
  assert.deepEqual(diffLines(["a", "b", "c", "d"], ["a", "x", "y", "d"]), [
    { kind: "equal", left: 0, right: 0 },
    { kind: "changed", left: 1, right: 1 },
    { kind: "changed", left: 2, right: 2 },
    { kind: "equal", left: 3, right: 3 },
  ]);
});

test("inline diff isolates the changed value", () => {
  assert.deepEqual(inlineDiff('  "version": 1,', '  "version": 2,'), {
    prefix: '  "version": ',
    before: "1",
    after: "2",
    suffix: ",",
  });
  assert.deepEqual(inlineDiff('  "name": "Utility"', '  "name": "Utility"'), {
    prefix: '  "name": "Utility"',
    before: "",
    after: "",
    suffix: "",
  });
});

test("json line view sorts keys and marks changed lines", () => {
  const rows = diffJsonLines({ b: true, a: 1 }, { a: 2, b: true });
  assert.ok(rows);
  assert.equal(rows[1]?.kind, "changed");
  assert.deepEqual(rows[1]?.left, { number: 2, text: '  "a": 1,' });
  assert.deepEqual(rows[1]?.right, { number: 2, text: '  "a": 2,' });
  assert.deepEqual(rows[1]?.inline, {
    prefix: '  "a": ',
    before: "1",
    after: "2",
    suffix: ",",
  });
});

test("json line view reports no changes for reordered keys", () => {
  const rows = diffJsonLines({ b: true, a: 1 }, { a: 1, b: true });
  assert.ok(rows);
  assert.equal(
    rows.every((row) => row.kind === "equal"),
    true
  );
});

test("diffJsonLines handles 4000+ line JSONs with scattered edits", () => {
  const left = Array.from({ length: 1000 }, (_, i) => ({
    id: i,
    value: `item-${i}`,
  }));
  const right = left.map((entry, i) =>
    i % 100 === 0 ? { ...entry, value: `updated-${i}` } : entry
  );
  const rows = diffJsonLines(left, right);
  assert.ok(rows);
  assert.ok(rows.length >= 4000);
  const changed = rows.filter((row) => row.kind === "changed");
  assert.equal(changed.length, 10);
});

test("diffJson returns a discriminated union with kind-specific values", () => {
  const entries = diffJson(
    { removedKey: 1, changedKey: "old" },
    { addedKey: 2, changedKey: "new" }
  );

  const summary = entries.map((entry) => {
    switch (entry.kind) {
      case "added":
        return `${entry.path}:+${String(entry.after)}`;
      case "removed":
        return `${entry.path}:-${String(entry.before)}`;
      case "changed":
        return `${entry.path}:${String(entry.before)}->${String(entry.after)}`;
    }
  });

  assert.deepEqual(summary, [
    "$.removedKey:-1",
    "$.changedKey:old->new",
    "$.addedKey:+2",
  ]);
});
