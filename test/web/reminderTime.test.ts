import assert from "node:assert/strict";
import test from "node:test";
import {
  formatReminderTime,
  parseReminderTime,
} from "../../apps/web/src/lib/reminderTime.ts";

test("parseReminderTime converts 24h values to 12h parts", () => {
  assert.deepEqual(parseReminderTime("00:00"), {
    hour: 12,
    minute: 0,
    period: "AM",
  });
  assert.deepEqual(parseReminderTime("09:05"), {
    hour: 9,
    minute: 5,
    period: "AM",
  });
  assert.deepEqual(parseReminderTime("12:30"), {
    hour: 12,
    minute: 30,
    period: "PM",
  });
  assert.deepEqual(parseReminderTime("23:59"), {
    hour: 11,
    minute: 59,
    period: "PM",
  });
  assert.equal(parseReminderTime(""), null);
  assert.equal(parseReminderTime("24:00"), null);
});

test("formatReminderTime converts 12h parts back to 24h values", () => {
  assert.equal(
    formatReminderTime({ hour: 12, minute: 0, period: "AM" }),
    "00:00"
  );
  assert.equal(
    formatReminderTime({ hour: 12, minute: 30, period: "PM" }),
    "12:30"
  );
  assert.equal(
    formatReminderTime({ hour: 9, minute: 5, period: "PM" }),
    "21:05"
  );
  assert.equal(
    formatReminderTime({ hour: 11, minute: 59, period: "PM" }),
    "23:59"
  );
});
