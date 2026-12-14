import assert from "node:assert/strict";
import test from "node:test";
import { splitLines } from "../../apps/web/src/lib/ndjson";

test("splits complete lines and keeps the partial tail", () => {
  assert.deepEqual(
    splitLines('{"type":"stdout","data":"a"}\n{"type":"stdout","data":"b"}\n{"ty'),
    {
      lines: ['{"type":"stdout","data":"a"}', '{"type":"stdout","data":"b"}'],
      rest: '{"ty',
    }
  );
});

test("ignores blank lines", () => {
  assert.deepEqual(splitLines('{"a":1}\n\n\n'), {
    lines: ['{"a":1}'],
    rest: "",
  });
});
