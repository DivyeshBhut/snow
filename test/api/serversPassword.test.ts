import assert from "node:assert/strict";
import test from "node:test";
import {
  decryptSecret,
  encryptSecret,
  resolveNextPassword,
  toPasswordChange,
} from "../../apps/api/src/crypto.js";

process.env.ENCRYPTION_KEY = "unit-test-encryption-key";

test("encryptSecret and decryptSecret round-trip non-empty strings with unique IVs", () => {
  const first = encryptSecret("s3cr3t-pass!");
  const second = encryptSecret("s3cr3t-pass!");

  assert.ok(first.startsWith("enc:v1:"));
  assert.notEqual(first, second);
  assert.equal(decryptSecret(first), "s3cr3t-pass!");
  assert.equal(decryptSecret(second), "s3cr3t-pass!");
});

test("empty and legacy plaintext values are handled cleanly", () => {
  assert.equal(encryptSecret(""), "");
  assert.equal(decryptSecret(""), "");
  assert.equal(decryptSecret("legacy-plain-password"), "legacy-plain-password");
});

test("decryptSecret rejects tampered ciphertext", () => {
  const encrypted = encryptSecret("hello");
  const parts = encrypted.split(":");
  const last = parts[4] ?? "";
  const flipped = `${last.slice(0, -1)}${last.endsWith("A") ? "B" : "A"}`;
  const tampered = [...parts.slice(0, 4), flipped].join(":");

  assert.throws(() => decryptSecret(tampered));
});

test("resolveNextPassword preserves, replaces, or clears password accurately", () => {
  assert.equal(resolveNextPassword({}), null);
  assert.equal(resolveNextPassword({ password: "" }), null);
  assert.equal(resolveNextPassword({ clearPassword: true }), "");
  assert.equal(
    resolveNextPassword({ password: "new-password", clearPassword: true }),
    ""
  );

  const updated = resolveNextPassword({ password: "new-password" });
  assert.ok(typeof updated === "string" && updated.startsWith("enc:v1:"));
  assert.equal(decryptSecret(updated), "new-password");
});

test("toPasswordChange normalizes inputs into a discriminated union", () => {
  assert.deepEqual(toPasswordChange({}), { kind: "preserve" });
  assert.deepEqual(toPasswordChange({ password: "" }), { kind: "preserve" });
  assert.deepEqual(
    toPasswordChange({ password: "secret", clearPassword: true }),
    { kind: "clear" }
  );
  assert.deepEqual(toPasswordChange({ password: "secret" }), {
    kind: "replace",
    password: "secret",
  });
});
