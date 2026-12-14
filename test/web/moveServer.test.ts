import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Server } from "../../apps/web/src/lib/serversApi";
import { moveServer } from "../../apps/web/src/lib/moveServer";

function s(id: number): Server {
  return {
    id,
    name: `Server ${id}`,
    host: `10.0.0.${id}`,
    port: 22,
    username: "deploy",
    hasPassword: false,
    identityFile: "",
    commands: "uptime",
    createdAt: "2026-01-01T00:00:00Z",
  };
}

const ids = (list: Server[]) => list.map((item) => item.id);

describe("moveServer", () => {
  it("moves a server down before or after a target", () => {
    const list = [s(1), s(2), s(3), s(4)];
    assert.deepEqual(ids(moveServer(list, 1, 3, "before")), [2, 1, 3, 4]);
    assert.deepEqual(ids(moveServer(list, 1, 3, "after")), [2, 3, 1, 4]);
  });

  it("moves a server up before or after a target", () => {
    const list = [s(1), s(2), s(3), s(4)];
    assert.deepEqual(ids(moveServer(list, 4, 2, "before")), [1, 4, 2, 3]);
    assert.deepEqual(ids(moveServer(list, 4, 2, "after")), [1, 2, 4, 3]);
  });

  it("returns the original array when IDs match or are missing", () => {
    const list = [s(1), s(2)];
    assert.equal(moveServer(list, 1, 1, "before"), list);
    assert.equal(moveServer(list, 99, 1, "before"), list);
    assert.equal(moveServer(list, 1, 99, "after"), list);
  });
});
