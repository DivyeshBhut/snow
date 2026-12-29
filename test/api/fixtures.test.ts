import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { strToU8, zipSync } from "../../apps/api/node_modules/fflate/esm/index.mjs";
import express from "../../apps/api/node_modules/express/index.js";
import { closeDb, getDb, initDb } from "../../apps/api/src/db.js";
import fixturesRouter, {
  applyRequestIdTemplate,
  createFixturesRouter,
  extractFixturesFromZip,
  formatFetchError,
  summarizeHttpError,
} from "../../apps/api/src/routes/fixtures.js";

test("extractFixturesFromZip extracts .txt and .json files and skips __MACOSX", () => {
  const archive = zipSync({
    "fixtures/TC_01_login.txt": strToU8('{"ok":true}'),
    "fixtures/nested/TC_02_profile.json": strToU8('{"user":"alice"}'),
    "__MACOSX/fixtures/._TC_01_login.txt": strToU8("ignored"),
    "fixtures/readme.md": strToU8("ignored"),
  });

  const extracted = extractFixturesFromZip(archive);
  assert.deepEqual(
    extracted.map((item) => item.fileName),
    ["TC_01_login.txt", "TC_02_profile.json"]
  );
  assert.equal(extracted[0]?.content, '{"ok":true}');
});

test("fixtures routes store profiles, extract zip fixtures, and compare against endpoint", async () => {
  initDb(":memory:");

  const mockEndpoint = http.createServer((req, res) => {
    if (req.url === "/api/result/REQ-42") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, id: "REQ-42" }));
      return;
    }
    res.writeHead(404);
    res.end("Not found");
  });

  await new Promise<void>((resolve) =>
    mockEndpoint.listen(0, "127.0.0.1", resolve)
  );
  const mockAddr = mockEndpoint.address();
  if (!mockAddr || typeof mockAddr === "string") {
    throw new Error("Expected mock endpoint TCP port");
  }

  const app = express();
  app.use(express.json({ limit: "30mb" }));
  app.use("/api/fixtures", fixturesRouter);
  const apiServer = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => apiServer.once("listening", resolve));
  const apiAddr = apiServer.address();
  if (!apiAddr || typeof apiAddr === "string") {
    throw new Error("Expected API TCP port");
  }

  try {
    const baseUrl = `http://127.0.0.1:${apiAddr.port}`;
    const createRes = await fetch(`${baseUrl}/api/fixtures/profiles`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Feature 1",
        method: "GET",
        urlTemplate: `http://127.0.0.1:${mockAddr.port}/api/result/{{requestId}}`,
        headers: { "x-test": "1" },
      }),
    });
    assert.equal(createRes.status, 201);
    const profile = (await createRes.json()) as { id: number };
    const storedProfile = getDb()
      .prepare("SELECT headers_json FROM fixture_profiles WHERE id = ?")
      .get(profile.id) as { headers_json: string } | undefined;
    assert.ok(storedProfile?.headers_json.startsWith("enc:v1:"));

    const zipBytes = zipSync({
      "TC_01_valid.txt": strToU8('{"ok":true,"id":"REQ-42"}'),
    });
    const uploadRes = await fetch(
      `${baseUrl}/api/fixtures/profiles/${profile.id}/zip`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: "fixtures.zip",
          base64: Buffer.from(zipBytes).toString("base64"),
        }),
      }
    );
    assert.equal(uploadRes.status, 200);
    const uploaded = (await uploadRes.json()) as {
      importedCount: number;
      files: Array<{ id: number; fileName: string }>;
    };
    assert.equal(uploaded.importedCount, 1);

    const compareRes = await fetch(`${baseUrl}/api/fixtures/compare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        profileId: profile.id,
        fileId: uploaded.files[0]?.id,
        requestId: "REQ-42",
      }),
    });
    assert.equal(compareRes.status, 200);
    const compared = (await compareRes.json()) as {
      expectedText: string;
      actualText: string;
      fileName: string;
    };
    assert.equal(compared.fileName, "TC_01_valid.txt");
    assert.equal(compared.expectedText, '{"ok":true,"id":"REQ-42"}');
    assert.equal(compared.actualText, '{"ok":true,"id":"REQ-42"}');
  } finally {
    await new Promise<void>((resolve) => apiServer.close(() => resolve()));
    await new Promise<void>((resolve) => mockEndpoint.close(() => resolve()));
    closeDb();
  }
});

test("applyRequestIdTemplate supports single/double braces and case variants", () => {
  assert.equal(
    applyRequestIdTemplate("https://api.test/v1/{{requestId}}", "REQ-1"),
    "https://api.test/v1/REQ-1"
  );
  assert.equal(
    applyRequestIdTemplate("https://api.test/v1/{requestID}", "REQ-1"),
    "https://api.test/v1/REQ-1"
  );
  assert.equal(
    applyRequestIdTemplate("https://api.test/v1/{{request_id}}", "REQ-1"),
    "https://api.test/v1/REQ-1"
  );
  assert.equal(
    applyRequestIdTemplate("https://api.test/v1/{request-id}", "REQ-1"),
    "https://api.test/v1/REQ-1"
  );
});

test("summarizeHttpError formats HTML, JSON, and plain text errors without dumping raw markup", () => {
  const htmlWithTitle = summarizeHttpError({
    status: 404,
    statusText: "Not Found",
    body: "<!DOCTYPE html><html><head><title>404 Page Missing</title></head><body><div>Huge markup</div></body></html>",
    contentType: "text/html; charset=utf-8",
    url: "https://internal.example.com/api/result/123?apiKey=secret",
  });
  assert.equal(
    htmlWithTitle,
    "HTTP 404 Not Found from https://internal.example.com/api/result/123: 404 Page Missing"
  );
  assert.ok(!htmlWithTitle.includes("secret"));
  assert.ok(!htmlWithTitle.includes("<html"));

  const htmlWithoutTitle = summarizeHttpError({
    status: 502,
    statusText: "Bad Gateway",
    body: "<!doctype html><html><body>gateway error</body></html>",
    contentType: "text/html",
    url: "https://internal.example.com/api/v1",
  });
  assert.equal(
    htmlWithoutTitle,
    "HTTP 502 Bad Gateway from https://internal.example.com/api/v1 (HTML response)"
  );

  const jsonErr = summarizeHttpError({
    status: 401,
    statusText: "Unauthorized",
    body: JSON.stringify({ message: "Invalid bearer token" }),
    contentType: "application/json",
    url: "https://internal.example.com/api/v1",
  });
  assert.equal(
    jsonErr,
    "HTTP 401 Unauthorized from https://internal.example.com/api/v1: Invalid bearer token"
  );
});

test("formatFetchError surfaces err.cause and redacts query strings", () => {
  const tlsErr = new TypeError("fetch failed", {
    cause: Object.assign(new Error("unable to verify the first certificate"), {
      code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
    }),
  });
  const msg = formatFetchError(
    tlsErr,
    "https://work.internal/api/check/42?token=supersecret"
  );
  assert.match(msg, /UNABLE_TO_VERIFY_LEAF_SIGNATURE/);
  assert.ok(!msg.includes("supersecret"));

  const timeoutErr = new Error("aborted");
  timeoutErr.name = "AbortError";
  assert.equal(
    formatFetchError(timeoutErr, "https://work.internal/api/check/42"),
    "Request timed out after 30s (https://work.internal/api/check/42)"
  );
});

test("createFixturesRouter uses the injected fetcher for outbound requests", async () => {
  initDb(":memory:");
  let seenUrl = "";
  const router = createFixturesRouter(async (input) => {
    seenUrl = typeof input === "string" ? input : input.toString();
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });

  const app = express();
  app.use(express.json({ limit: "30mb" }));
  app.use("/api/fixtures", router);
  const apiServer = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => apiServer.once("listening", resolve));
  const apiAddr = apiServer.address();
  if (!apiAddr || typeof apiAddr === "string") {
    throw new Error("Expected API TCP port");
  }

  try {
    const baseUrl = `http://127.0.0.1:${apiAddr.port}`;
    const createRes = await fetch(`${baseUrl}/api/fixtures/profiles`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Work API",
        method: "GET",
        urlTemplate: "https://work.internal/result/{{requestId}}",
        headers: {},
      }),
    });
    const profile = (await createRes.json()) as { id: number };
    const zipBytes = zipSync({ "TC_01.txt": strToU8('{"ok":true}') });
    const uploadRes = await fetch(
      `${baseUrl}/api/fixtures/profiles/${profile.id}/zip`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: "tc.zip",
          base64: Buffer.from(zipBytes).toString("base64"),
        }),
      }
    );
    const uploaded = (await uploadRes.json()) as { files: Array<{ id: number }> };

    const compareRes = await fetch(`${baseUrl}/api/fixtures/compare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        profileId: profile.id,
        fileId: uploaded.files[0]?.id,
        requestId: "REQ 99",
      }),
    });
    assert.equal(compareRes.status, 200);
    assert.equal(seenUrl, "https://work.internal/result/REQ%2099");
  } finally {
    await new Promise<void>((resolve) => apiServer.close(() => resolve()));
    closeDb();
  }
});
