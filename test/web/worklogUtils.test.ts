import assert from "node:assert/strict";
import test from "node:test";
import {
  formatDuration,
  parseDurationToSeconds,
} from "../../apps/web/src/lib/worklogUtils.ts";

test("parseDurationToSeconds parses common formats", () => {
  assert.equal(parseDurationToSeconds("1h 30m"), 5400);
  assert.equal(parseDurationToSeconds("1.5h"), 5400);
  assert.equal(parseDurationToSeconds("45m"), 2700);
  assert.equal(parseDurationToSeconds("2"), 7200);
  assert.equal(parseDurationToSeconds(""), null);
  assert.equal(parseDurationToSeconds("25h"), null);
});

test("formatDuration formats seconds cleanly", () => {
  assert.equal(formatDuration(5400), "1h 30m");
  assert.equal(formatDuration(3600), "1h");
  assert.equal(formatDuration(2700), "45m");
  assert.equal(formatDuration(0), "0m");
});
