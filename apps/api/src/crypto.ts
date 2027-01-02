import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const PREFIX = "enc:v1:";
const HEX_KEY_RE = /^[0-9a-f]{64}$/i;

function getKeyFilePath(): string {
  const custom = process.env.ENCRYPTION_KEY_FILE?.trim();
  return custom
    ? path.resolve(custom)
    : path.resolve(process.cwd(), ".encryption-key");
}

let cachedKey: Buffer | null = null;
let cachedEnvKey: { secret: string; key: Buffer } | null = null;

/**
 * Injects an in-memory 32-byte encryption key (e.g. unwrapped by Electron safeStorage)
 * so the API never reads or writes a plaintext key file in desktop mode.
 */
export function setEncryptionKeyHex(hex: string): void {
  const trimmed = hex.trim();
  if (!HEX_KEY_RE.test(trimmed)) {
    throw new Error("Expected 64-character hex encryption key");
  }
  cachedKey = Buffer.from(trimmed, "hex");
}

function getEncryptionKey(): Buffer {
  const envSecret = process.env.ENCRYPTION_KEY?.trim();
  if (envSecret) {
    if (cachedEnvKey?.secret === envSecret) return cachedEnvKey.key;
    const key = crypto.scryptSync(envSecret, "utility-server-secrets", 32);
    cachedEnvKey = { secret: envSecret, key };
    return key;
  }

  if (cachedKey) return cachedKey;

  const keyFile = getKeyFilePath();
  try {
    const raw = fs.readFileSync(keyFile, "utf8").trim();
    if (HEX_KEY_RE.test(raw)) {
      cachedKey = Buffer.from(raw, "hex");
      return cachedKey;
    }
  } catch {
    // Key file does not exist yet
  }

  const generated = crypto.randomBytes(32);
  fs.mkdirSync(path.dirname(keyFile), { recursive: true });
  fs.writeFileSync(keyFile, generated.toString("hex"), { mode: 0o600 });
  cachedKey = generated;
  return cachedKey;
}

export function encryptSecret(plaintext: string): string {
  if (!plaintext) return "";
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptSecret(stored: string): string {
  if (!stored) return "";
  if (!stored.startsWith(PREFIX)) return stored;

  const parts = stored.slice(PREFIX.length).split(":");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted secret format");
  }

  const [ivB64, tagB64, dataB64] = parts;
  if (!ivB64 || !tagB64 || !dataB64) {
    throw new Error("Invalid encrypted secret format");
  }
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getEncryptionKey(),
    Buffer.from(ivB64, "base64")
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}
