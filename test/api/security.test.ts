import assert from "node:assert/strict";
import test from "node:test";
import { startApiServer } from "../../apps/api/src/index.js";

test("local API enforces session auth token and rejects Origin: null", async () => {
  const token = "a".repeat(64);
  const handle = await startApiServer({
    host: "127.0.0.1",
    port: 0,
    dbPath: ":memory:",
    encryptionKeyHex: "b".repeat(64),
    authToken: token,
  });

  const baseUrl = `http://127.0.0.1:${handle.port}`;
  try {
    // Public health probe still responds
    const health = await fetch(`${baseUrl}/api/health`);
    assert.equal(health.status, 200);

    // Missing token -> 401
    const noToken = await fetch(`${baseUrl}/api/links`);
    assert.equal(noToken.status, 401);

    // Wrong token -> 401
    const badToken = await fetch(`${baseUrl}/api/links`, {
      headers: { "X-Snow-Token": "wrong-token" },
    });
    assert.equal(badToken.status, 401);

    // Valid token -> 200
    const okLinks = await fetch(`${baseUrl}/api/links`, {
      headers: { "X-Snow-Token": token },
    });
    assert.equal(okLinks.status, 200);

    // Valid token on /api/system -> 200
    const okSystem = await fetch(`${baseUrl}/api/system`, {
      headers: { "X-Snow-Token": token },
    });
    assert.equal(okSystem.status, 200);
    const sys = await okSystem.json();
    assert.equal(typeof sys.schemaVersion, "number");
    assert.equal(sys.counts.links, 0);

    // Origin: null must NOT receive Access-Control-Allow-Origin
    const nullOrigin = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: "null" },
    });
    assert.equal(nullOrigin.headers.get("access-control-allow-origin"), null);
  } finally {
    await handle.close();
  }
});
