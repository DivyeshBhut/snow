import assert from "node:assert/strict";
import test from "node:test";
import {
  formatDuration,
  parseDurationMinutes,
} from "../../apps/web/src/lib/duration.ts";

test("formatDuration formats minutes cleanly into m, h, and h m", () => {
  assert.equal(formatDuration(0), "");
  assert.equal(formatDuration(-10), "");
  assert.equal(formatDuration(15), "15m");
  assert.equal(formatDuration(60), "1h");
  assert.equal(formatDuration(90), "1h 30m");
  assert.equal(formatDuration(125), "2h 5m");
});

test("parseDurationMinutes parses flexible human durations and enforces bounds", () => {
  assert.equal(parseDurationMinutes(""), null);
  assert.equal(parseDurationMinutes("   "), null);
  assert.equal(parseDurationMinutes("45"), 45);
  assert.equal(parseDurationMinutes("15m"), 15);
  assert.equal(parseDurationMinutes("2h"), 120);
  assert.equal(parseDurationMinutes("1h 30m"), 90);
  assert.equal(parseDurationMinutes("1h30m"), 90);
  assert.equal(parseDurationMinutes("1.5h"), 90);
  assert.equal(parseDurationMinutes("1 hr 20 min"), 80);

  // Out of bounds or malformed
  assert.equal(parseDurationMinutes("0"), null);
  assert.equal(parseDurationMinutes("0m"), null);
  assert.equal(parseDurationMinutes("25h"), null);
  assert.equal(parseDurationMinutes("abc"), null);
  assert.equal(parseDurationMinutes("1d"), null);
});
