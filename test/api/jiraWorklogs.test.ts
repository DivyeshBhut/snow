import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { startApiServer } from "../../apps/api/src/index.ts";
import {
  findMatchingWorklogId,
  formatJiraStarted,
} from "../../apps/api/src/services/jiraService.ts";

const TEST_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function jsonReq(
  url: string,
  method = "GET",
  body?: unknown
): Promise<{ status: number; json: unknown }> {
  return fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (res) => {
    const text = await res.text();
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    return { status: res.status, json };
  });
}

test("formatJiraStarted emits numeric timezone offset (never Z)", () => {
  const clock = new Date(2027, 0, 2, 11, 38, 45);
  assert.equal(
    formatJiraStarted("2027-01-02", clock, 330),
    "2027-01-02T11:38:00.000+0530"
  );
  assert.equal(
    formatJiraStarted("2027-01-02", clock, -300),
    "2027-01-02T11:38:00.000-0500"
  );
});

test("findMatchingWorklogId matches minute, seconds, and trimmed comment", () => {
  const match = findMatchingWorklogId(
    [
      {
        id: "wl_10",
        started: "2027-01-02T11:38:00.000+0530",
        timeSpentSeconds: 3600,
        comment: "Fixed bug",
      },
    ],
    {
      started: "2027-01-02T11:38:00.000+0530",
      seconds: 3600,
      comment: "  Fixed bug  ",
    }
  );
  assert.equal(match, "wl_10");
});

test("done tasks flow into worklogs + push handling against fake Jira server", async () => {
  const calls: Array<{ method: string; url: string; headers: http.IncomingHttpHeaders; body: string }> = [];
  let mode: "ok" | "auth401" | "bad400" | "dup500" = "ok";

  const jiraServer = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      calls.push({
        method: req.method ?? "GET",
        url: req.url ?? "",
        headers: req.headers,
        body,
      });

      if (req.method === "GET" && req.url === "/rest/api/2/myself") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ displayName: "Dev User", emailAddress: "dev@co.test" }));
        return;
      }

      if (req.method === "GET" && req.url?.startsWith("/rest/api/2/search")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            issues: [
              {
                key: "WEB-9879",
                fields: { summary: "Fix login redirect", status: { name: "In Progress" } },
              },
              {
                key: "SNOW-142",
                fields: { summary: "API auth hardening", status: { name: "Open" } },
              },
            ],
          })
        );
        return;
      }

      if (req.method === "GET" && req.url?.endsWith("/worklog")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        if (mode === "dup500") {
          const lastPost = [...calls].reverse().find((c) => c.method === "POST");
          const parsed = lastPost
            ? (JSON.parse(lastPost.body) as {
                started: string;
                timeSpentSeconds: number;
                comment: string;
              })
            : null;
          res.end(
            JSON.stringify({
              worklogs: parsed
                ? [
                    {
                      id: "wl_dedup_99",
                      started: parsed.started,
                      timeSpentSeconds: parsed.timeSpentSeconds,
                      comment: parsed.comment,
                    },
                  ]
                : [],
            })
          );
          return;
        }
        res.end(JSON.stringify({ worklogs: [] }));
        return;
      }

      if (req.method === "POST" && req.url?.endsWith("/worklog")) {
        if (mode === "auth401") {
          res.writeHead(401, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ errorMessages: ["Unauthorized token"] }));
          return;
        }
        if (mode === "bad400") {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ errorMessages: ["Issue is closed"] }));
          return;
        }
        if (mode === "dup500") {
          res.writeHead(500, { "Content-Type": "text/plain" });
          res.end("Internal Error after write");
          return;
        }
        res.writeHead(201, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: "wl_201" }));
        return;
      }

      res.writeHead(404);
      res.end();
    });
  });

  await new Promise<void>((resolve) => jiraServer.listen(0, "127.0.0.1", resolve));
  const jiraPort = (jiraServer.address() as AddressInfo).port;
  const jiraBaseUrl = `http://127.0.0.1:${jiraPort}`;

  const api = await startApiServer({
    port: 0,
    dbPath: ":memory:",
    encryptionKeyHex: TEST_KEY,
  });
  const base = `http://127.0.0.1:${api.port}`;

  try {
    // Save Jira settings; token must never be returned
    const saved = await jsonReq(`${base}/api/jira/settings`, "PUT", {
      baseUrl: jiraBaseUrl,
      email: "dev@co.test",
      apiToken: "super-secret-token",
    });
    assert.equal(saved.status, 200);
    assert.equal((saved.json as { hasToken: boolean }).hasToken, true);
    assert.equal(JSON.stringify(saved.json).includes("super-secret-token"), false);

    // Test connection + verify Jira headers
    const tested = await jsonReq(`${base}/api/jira/test`, "POST", {});
    assert.equal(tested.status, 200);
    assert.equal((tested.json as { ok: boolean }).ok, true);
    const myselfCall = calls.find((c) => c.url === "/rest/api/2/myself")!;
    assert.equal(myselfCall.headers["x-atlassian-token"], "no-check");
    assert.equal(myselfCall.headers["user-agent"], "snow-app");

    // Sync assigned Jira issues + add custom pinned key
    const synced = await jsonReq(`${base}/api/jira/issues/sync`, "POST");
    assert.equal(synced.status, 200);
    assert.equal((synced.json as { syncedCount: number }).syncedCount, 2);

    const custom = await jsonReq(`${base}/api/jira/issues`, "POST", {
      key: "ops-77",
      summary: "Prod hotfix",
    });
    assert.equal(custom.status, 201);
    assert.equal((custom.json as { key: string; pinned: boolean }).key, "OPS-77");
    assert.equal((custom.json as { pinned: boolean }).pinned, true);

    const issuesList = (await jsonReq(`${base}/api/jira/issues`)).json as Array<{
      key: string;
      pinned: boolean;
    }>;
    assert.equal(issuesList[0]?.key, "OPS-77");
    assert.equal(issuesList.length, 3);

    // Create 3 tasks: one open (must NOT appear), two done (one without Jira key yet)
    await jsonReq(`${base}/api/todos`, "POST", {
      title: "Still open task",
      status: "todo",
      estimateMin: 60,
      jiraKey: "SNOW-100",
    });

    const t1 = (await jsonReq(`${base}/api/todos`, "POST", {
      title: "Auth hardening",
      description: "Added X-Snow-Token middleware",
      status: "done",
      completedDate: "2027-01-02",
      estimateMin: 60,
      jiraKey: "snow-142",
    })).json as { id: number; jiraKey: string };
    assert.equal(t1.jiraKey, "SNOW-142");

    const t2 = (await jsonReq(`${base}/api/todos`, "POST", {
      title: "Bug fix",
      status: "done",
      completedDate: "2027-01-02",
    })).json as { id: number };

    const t3 = (await jsonReq(`${base}/api/todos`, "POST", {
      title: "Review",
      status: "done",
      completedDate: "2027-01-02",
      estimateMin: 90,
      jiraKey: "SNOW-144",
    })).json as { id: number };

    // Done tasks appear automatically in /api/worklogs; open task does not
    const listRes = await jsonReq(`${base}/api/worklogs?date=2027-01-02`);
    assert.equal(listRes.status, 200);
    const dayItems = listRes.json as Array<{ id: number; issueKey: string; seconds: number; comment: string }>;
    assert.equal(dayItems.length, 3);
    assert.equal(dayItems.find((i) => i.id === t1.id)?.comment, "Added X-Snow-Token middleware");
    assert.equal(dayItems.find((i) => i.id === t2.id)?.issueKey, "");
    assert.equal(dayItems.find((i) => i.id === t2.id)?.seconds, 0);

    // Fill missing key & time via Worklog edit
    const edited = await jsonReq(`${base}/api/worklogs/${t2.id}`, "PUT", {
      issueKey: "snow-143",
      seconds: 1800,
      comment: "Fixed requestId",
    });
    assert.equal(edited.status, 200);
    assert.equal((edited.json as { issueKey: string; seconds: number }).issueKey, "SNOW-143");
    assert.equal((edited.json as { seconds: number }).seconds, 1800);

    // 201 push saves jiraWorklogId & blocks further edits
    mode = "ok";
    const push1 = await jsonReq(`${base}/api/worklogs/push`, "POST", { ids: [t1.id] });
    assert.equal(push1.status, 200);
    assert.equal((push1.json as { results: Array<{ status: string; jiraWorklogId: string }> }).results[0]?.status, "pushed");
    assert.equal((push1.json as { results: Array<{ jiraWorklogId: string }> }).results[0]?.jiraWorklogId, "wl_201");

    const postCall = calls.find((c) => c.method === "POST")!;
    const postedBody = JSON.parse(postCall.body) as Record<string, unknown>;
    assert.equal("remainingEstimate" in postedBody, false);
    assert.match(String(postedBody.started), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000[+-]\d{4}$/);

    const editPushed = await jsonReq(`${base}/api/worklogs/${t1.id}`, "PUT", {
      issueKey: "SNOW-142",
      seconds: 7200,
      comment: "Try edit",
    });
    assert.equal(editPushed.status, 409);

    // 401 stops whole batch immediately
    const beforeAuthPosts = calls.filter((c) => c.method === "POST").length;
    mode = "auth401";
    const pushAuth = await jsonReq(`${base}/api/worklogs/push`, "POST", {
      ids: [t2.id, t3.id],
    });
    assert.equal((pushAuth.json as { stoppedEarly: boolean }).stoppedEarly, true);
    assert.equal(calls.filter((c) => c.method === "POST").length - beforeAuthPosts, 1);

    // 400 marks row failed with Jira message
    mode = "bad400";
    const pushBad = await jsonReq(`${base}/api/worklogs/push`, "POST", { ids: [t2.id] });
    assert.equal((pushBad.json as { results: Array<{ status: string; error: string }> }).results[0]?.status, "failed");
    assert.match((pushBad.json as { results: Array<{ error: string }> }).results[0]?.error, /Issue is closed/);

    // 5xx with existing match deduplicates and marks pushed
    mode = "dup500";
    const pushDup = await jsonReq(`${base}/api/worklogs/push`, "POST", { ids: [t3.id] });
    assert.equal((pushDup.json as { results: Array<{ status: string; jiraWorklogId: string; deduplicated: boolean }> }).results[0]?.status, "pushed");
    assert.equal((pushDup.json as { results: Array<{ jiraWorklogId: string }> }).results[0]?.jiraWorklogId, "wl_dedup_99");
    assert.equal((pushDup.json as { results: Array<{ deduplicated: boolean }> }).results[0]?.deduplicated, true);
  } finally {
    await api.close();
    await new Promise<void>((resolve) => jiraServer.close(() => resolve()));
  }
});
