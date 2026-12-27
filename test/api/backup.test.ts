import assert from "node:assert/strict";
import test from "node:test";
import { importSchema } from "../../apps/api/src/routes/backup.js";

test("importSchema parses valid merge and replace payloads with defaults", () => {
  const parsed = importSchema.parse({
    backup: {
      links: [{ title: "Docs", url: "https://example.com" }],
      servers: [
        {
          name: "QA",
          host: "10.0.0.1",
          username: "deploy",
          commands: "uptime",
        },
      ],
    },
  });

  assert.equal(parsed.mode, "merge");
  assert.equal(parsed.backup.links[0]?.category, "General");
  assert.equal(parsed.backup.links[0]?.pinned, false);
  assert.equal(parsed.backup.servers[0]?.port, 22);
  assert.equal(parsed.backup.servers[0]?.identityFile, "");
});

test("importSchema rejects invalid URLs, hosts, ports, and empty commands", () => {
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
        servers: [
          {
            name: "Bad Host",
            host: "example.com;rm -rf /",
            username: "deploy",
            commands: "uptime",
          },
        ],
      },
    }).success,
    false
  );

  assert.equal(
    importSchema.safeParse({
      backup: {
        servers: [
          {
            name: "Bad Port",
            host: "10.0.0.1",
            port: 70000,
            username: "deploy",
            commands: "uptime",
          },
        ],
      },
    }).success,
    false
  );

  assert.equal(
    importSchema.safeParse({
      backup: {
        servers: [
          {
            name: "Empty Cmd",
            host: "10.0.0.1",
            username: "deploy",
            commands: "   ",
          },
        ],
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

  assert.equal(
    importSchema.safeParse({
      backup: {
        todoTemplates: [
          {
            title: "No days",
            days: [],
          },
        ],
      },
    }).success,
    false
  );
});
