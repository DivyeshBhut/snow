import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import {
  decryptSecret,
  encryptSecret,
} from "../../apps/api/src/crypto.js";

test("encryptSecret caches the scrypt key derived from ENCRYPTION_KEY", () => {
  const originalScrypt = crypto.scryptSync;
  let calls = 0;
  crypto.scryptSync = ((...args: Parameters<typeof originalScrypt>) => {
    calls += 1;
    return originalScrypt(...args);
  }) as typeof originalScrypt;

  const previousKey = process.env.ENCRYPTION_KEY;
  process.env.ENCRYPTION_KEY = "cache-test-key";
  try {
    const first = encryptSecret("cached-secret");
    const second = encryptSecret("cached-secret");
    assert.equal(decryptSecret(first), "cached-secret");
    assert.equal(decryptSecret(second), "cached-secret");
    assert.equal(calls, 1);
  } finally {
    crypto.scryptSync = originalScrypt;
    if (previousKey === undefined) delete process.env.ENCRYPTION_KEY;
    else process.env.ENCRYPTION_KEY = previousKey;
  }
});
