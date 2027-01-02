import assert from "node:assert/strict";
import test from "node:test";
import { importSchema } from "../../apps/api/src/routes/backup.js";

test("importSchema parses valid merge and replace payloads with defaults", () => {
  const parsed = importSchema.parse({
    backup: {
      links: [{ title: "Docs", url: "https://example.com" }],
      todos: [{ title: "Ship release", status: "done", completedDate: "2027-01-01" }],
    },
  });

  assert.equal(parsed.mode, "merge");
  assert.equal(parsed.backup.links[0]?.category, "General");
  assert.equal(parsed.backup.links[0]?.pinned, false);
  assert.equal(parsed.backup.todos?.[0]?.completedDate, "2027-01-01");
});

test("importSchema tolerates legacy servers, todoTemplates, and todoSettings", () => {
  const parsed = importSchema.safeParse({
    mode: "merge",
    backup: {
      version: 3,
      links: [{ title: "Legacy", url: "https://legacy.example.com" }],
      servers: [{ name: "Old SSH" }],
      todoTemplates: [{ title: "Old daily" }],
      todoSettings: { autoRollover: true },
    },
  });
  assert.equal(parsed.success, true);
});

test("importSchema rejects invalid URLs, dates, and fixture URLs", () => {
  assert.equal(
    importSchema.safeParse({
      mode: "replace",
      backup: { links: [{ title: "Bad", url: "not-a-url" }] },
    }).success,
    false
  );

  assert.equal(
    importSchema.safeParse({
      backup: {
        todos: [{ title: "Bad date", completedDate: "2027/01/01" }],
      },
    }).success,
    false
  );

  assert.equal(
    importSchema.safeParse({
      backup: {
        fixtureProfiles: [
          {
            name: "Bad URL",
            method: "GET",
            urlTemplate: "ftp://invalid.example.com",
          },
        ],
      },
    }).success,
    false
  );
});
