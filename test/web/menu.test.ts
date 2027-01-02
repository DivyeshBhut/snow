import assert from "node:assert/strict";
import test from "node:test";
import {
  isActiveMenu,
  parseMenuHash,
} from "../../apps/web/src/lib/menu.ts";

test("parseMenuHash resolves known pages and rejects unknown values", () => {
  assert.equal(parseMenuHash("#links"), "links");
  assert.equal(parseMenuHash("#servers"), null);
  assert.equal(parseMenuHash("#json-diff"), "json-diff");
  assert.equal(parseMenuHash("#todo"), "todo");
  assert.equal(parseMenuHash("#worklog"), "worklog");
  assert.equal(parseMenuHash("#settings"), "settings");
  assert.equal(parseMenuHash("servers"), null);
  assert.equal(parseMenuHash("#unknown"), null);
  assert.equal(parseMenuHash(""), null);
});

test("isActiveMenu guards arbitrary stored and hash values", () => {
  assert.equal(isActiveMenu("json-diff"), true);
  assert.equal(isActiveMenu("todo"), true);
  assert.equal(isActiveMenu("worklog"), true);
  assert.equal(isActiveMenu(null), false);
  assert.equal(isActiveMenu(undefined), false);
  assert.equal(isActiveMenu("tools"), false);
});
