import assert from "node:assert/strict";
import test from "node:test";
import { executeSshScript } from "../../apps/api/src/sshRunner.js";

test("executeSshScript settles cleanly with an error when SSH binary is missing", async () => {
  const prevBin = process.env.SSH_BIN;
  process.env.SSH_BIN = "__nonexistent_utility_ssh_bin__";

  try {
    const handle = executeSshScript({
      host: "127.0.0.1",
      port: 22,
      username: "deploy",
      identityFile: "",
      script: "echo hi\n",
      timeoutMs: 5000,
      onChunk: () => {},
    });

    const result = await handle.done;
    assert.equal(result.code, -1);
    assert.equal(result.timedOut, false);
    assert.equal(result.aborted, false);
    assert.ok(typeof result.error === "string" && result.error.length > 0);
  } finally {
    if (prevBin === undefined) delete process.env.SSH_BIN;
    else process.env.SSH_BIN = prevBin;
  }
});

test("executeSshScript abort marks result as aborted and resolves cleanly", async () => {
  const prevBin = process.env.SSH_BIN;
  process.env.SSH_BIN = process.execPath;

  try {
    const handle = executeSshScript({
      host: "127.0.0.1",
      port: 22,
      username: "deploy",
      identityFile: "",
      script: "echo hi\n",
      timeoutMs: 5000,
      onChunk: () => {},
    });

    handle.abort();
    const result = await handle.done;
    assert.equal(result.aborted, true);
    assert.equal(result.timedOut, false);
  } finally {
    if (prevBin === undefined) delete process.env.SSH_BIN;
    else process.env.SSH_BIN = prevBin;
  }
});
