import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildSshArgs, expandHome } from "../../apps/api/src/sshCommand.js";

test("builds a key-only ssh command without a tty", () => {
  assert.deepEqual(
    buildSshArgs({
      host: "example.com",
      port: 2222,
      username: "deploy",
      identityFile: "",
    }),
    [
      "-o",
      "BatchMode=yes",
      "-o",
      "ConnectTimeout=15",
      "-o",
      "ServerAliveInterval=30",
      "-T",
      "-p",
      "2222",
      "deploy@example.com",
      "bash -s",
    ]
  );
});

test("includes and expands the private key path", () => {
  const args = buildSshArgs({
    host: "example.com",
    port: 22,
    username: "deploy",
    identityFile: "~/.ssh/id_ed25519",
  });
  const keyIndex = args.indexOf("-i");

  assert.notEqual(keyIndex, -1);
  assert.equal(args[keyIndex + 1], path.join(os.homedir(), ".ssh", "id_ed25519"));
});

test("leaves absolute key paths unchanged", () => {
  const keyPath = path.join(os.tmpdir(), "utility-key");
  assert.equal(expandHome(keyPath), keyPath);
});
