import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import express from "../../apps/api/node_modules/express/index.js";
import { isLinkId, parseLinkId } from "../../apps/api/src/ids.js";
import linksRouter from "../../apps/api/src/routes/links.js";

test("API branded ID parsers validate positive integers strictly", () => {
  assert.equal(parseLinkId("42"), 42);
  assert.equal(parseLinkId("0"), null);
  assert.equal(parseLinkId("-3"), null);
  assert.equal(parseLinkId("12abc"), null);
  assert.equal(isLinkId(5), true);
  assert.equal(isLinkId(0), false);
});

async function withTestServer(
  run: (baseUrl: string) => Promise<void>
): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use("/api/links", linksRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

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

test("links routes reject invalid IDs and schemas at the boundary", async () => {
  await withTestServer(async (baseUrl) => {
    const badLinkPut = await fetch(`${baseUrl}/api/links/not-a-number`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Docs", url: "https://example.com" }),
    });
    assert.equal(badLinkPut.status, 400);

    const badLinkPost = await fetch(`${baseUrl}/api/links`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "", url: "https://example.com" }),
    });
    assert.equal(badLinkPost.status, 400);
  });
});
