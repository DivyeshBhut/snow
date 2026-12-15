import assert from "node:assert/strict";
import test from "node:test";
import {
  isLinkId,
  isServerId,
  isServerRunId,
} from "../../apps/web/src/lib/ids.ts";
import { parseRunEvent } from "../../apps/web/src/lib/serverRunEvents.ts";

test("parseRunEvent validates NDJSON stream events as a discriminated union", () => {
  assert.deepEqual(
    parseRunEvent(JSON.stringify({ type: "stdout", data: "hello\n" })),
    { type: "stdout", data: "hello\n" }
  );
  assert.deepEqual(
    parseRunEvent(JSON.stringify({ type: "stderr", data: "warn\n" })),
    { type: "stderr", data: "warn\n" }
  );
  assert.deepEqual(
    parseRunEvent(JSON.stringify({ type: "exit", code: 0, signal: null })),
    { type: "exit", code: 0, signal: null }
  );
  assert.deepEqual(
    parseRunEvent(JSON.stringify({ type: "error", message: "timeout" })),
    { type: "error", message: "timeout" }
  );
});

test("parseRunEvent rejects malformed JSON and invalid event payloads", () => {
  assert.throws(() => parseRunEvent("{not-json"));
  assert.throws(() => parseRunEvent(JSON.stringify({ type: "unknown" })));
  assert.throws(() =>
    parseRunEvent(JSON.stringify({ type: "exit", code: "0", signal: null }))
  );
  assert.throws(() =>
    parseRunEvent(JSON.stringify({ type: "stdout", message: "wrong-field" }))
  );
});

test("web ID guards accept positive integers only", () => {
  assert.equal(isLinkId(1), true);
  assert.equal(isServerId(42), true);
  assert.equal(isServerRunId(7), true);

  assert.equal(isLinkId(0), false);
  assert.equal(isServerId(-1), false);
  assert.equal(isServerRunId(1.2), false);
});
