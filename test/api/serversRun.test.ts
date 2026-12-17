import assert from "node:assert/strict";
import test from "node:test";
import express from "../../apps/api/node_modules/express/index.js";
import { pool } from "../../apps/api/src/db.js";
import backupRouter from "../../apps/api/src/routes/backup.js";
import serversRouter from "../../apps/api/src/routes/servers.js";

async function withTestApp(
  mount: (app: express.Express) => void,
  run: (baseUrl: string) => Promise<void>
): Promise<void> {
  const app = express();
  app.use(express.json());
  mount(app);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected TCP address from ephemeral test server");
    }
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

test("POST /api/servers/:id/run rejects a concurrent start while reserving", async () => {
  await withTestApp(
    (app) => app.use("/api/servers", serversRouter),
    async (baseUrl) => {
      const originalQuery = pool.query.bind(pool);
      let queryStarted!: () => void;
      const started = new Promise<void>((resolve) => {
        queryStarted = resolve;
      });
      let finishQuery!: (value: { rows: unknown[] }) => void;
      (pool as unknown as { query: () => Promise<{ rows: unknown[] }> }).query =
        () => {
          queryStarted();
          return new Promise((resolve) => {
            finishQuery = resolve;
          });
        };

      try {
        const firstRun = fetch(`${baseUrl}/api/servers/1/run`, {
          method: "POST",
        });
        await started;

        const secondRun = await fetch(`${baseUrl}/api/servers/1/run`, {
          method: "POST",
        });
        assert.equal(secondRun.status, 409);

        finishQuery({ rows: [] });
        const firstResponse = await firstRun;
        assert.equal(firstResponse.status, 404);
      } finally {
        (pool as unknown as { query: typeof originalQuery }).query =
          originalQuery;
      }
    }
  );
});

test("backup import batches inserts with unnest inside one transaction", async () => {
  const queries: { text: string; values?: unknown[] }[] = [];
  const fakeClient = {
    async query(text: string, values?: unknown[]) {
      queries.push({ text, values });
      if (text.includes("MAX(position)")) {
        return { rows: [{ next_pos: 0 }] };
      }
      return { rows: [] };
    },
    release() {},
  };
  const originalConnect = pool.connect.bind(pool);
  (pool as unknown as { connect: () => Promise<unknown> }).connect =
    async () => fakeClient;

  try {
    await withTestApp(
      (app) => app.use("/api/backup", backupRouter),
      async (baseUrl) => {
        const response = await fetch(`${baseUrl}/api/backup/import`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "merge",
            backup: {
              linkCategories: ["Tools"],
              links: [
                {
                  title: "One",
                  url: "https://one.example.com",
                  category: "Tools",
                },
                {
                  title: "Two",
                  url: "https://two.example.com",
                  category: "Tools",
                },
              ],
              servers: [
                {
                  name: "A",
                  host: "a.example.com",
                  port: 22,
                  username: "deploy",
                  commands: "uptime",
                },
                {
                  name: "B",
                  host: "b.example.com",
                  port: 22,
                  username: "deploy",
                  commands: "uptime",
                },
              ],
            },
          }),
        });
        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), {
          mode: "merge",
          importedLinks: 2,
          importedServers: 2,
        });
      }
    );
  } finally {
    (pool as unknown as { connect: typeof originalConnect }).connect =
      originalConnect;
  }

  const insertQueries = queries.filter((query) =>
    query.text.trimStart().startsWith("INSERT INTO")
  );
  assert.equal(insertQueries.length, 3);
  assert.ok(
    insertQueries.every((query) => query.text.includes("unnest(")),
    "expected every insert to use unnest"
  );
  const linkInsert = insertQueries.find((query) =>
    query.text.includes("INSERT INTO links")
  );
  assert.equal((linkInsert?.values?.[0] as string[]).length, 2);
  assert.ok(queries.some((query) => query.text === "BEGIN"));
  assert.ok(queries.some((query) => query.text === "COMMIT"));
});
