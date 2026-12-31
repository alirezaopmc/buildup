import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ENCRYPTION_VERSION = "v1";
const ALGORITHM = "aes-256-gcm";
const IV_LENGTH_BYTES = 12;
const KEY_LENGTH_HEX = 64;

function parseHexKey(hexKey: string): Buffer {
  const trimmed = hexKey.trim();
  if (!/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    throw new Error(
      `SECRETS_ENCRYPTION_KEY must be a ${KEY_LENGTH_HEX}-character hex string (32 bytes).`,
    );
  }
  return Buffer.from(trimmed, "hex");
}

export function encryptSecret(plaintext: string, hexKey: string): string {
  const key = parseHexKey(hexKey);
  const iv = randomBytes(IV_LENGTH_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${ENCRYPTION_VERSION}:${iv.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

export function decryptSecret(encoded: string, hexKey: string): string {
  const parts = encoded.split(":");
  if (parts.length !== 4 || parts[0] !== ENCRYPTION_VERSION) {
    throw new Error("Invalid encrypted secret format");
  }
  const [, ivB64, tagB64, dataB64] = parts;
  if (!ivB64 || !tagB64 || !dataB64) {
    throw new Error("Invalid encrypted secret components");
  }
  const key = parseHexKey(hexKey);
  const iv = Buffer.from(ivB64, "base64url");
  const tag = Buffer.from(tagB64, "base64url");
  const data = Buffer.from(dataB64, "base64url");
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
  return decrypted.toString("utf8");
}

export function maskApiKeyHint(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (trimmed.length >= 10) {
    return `${trimmed.slice(0, 3)}••••${trimmed.slice(-4)}`;
  }
  if (trimmed.length >= 4) {
    return `••••${trimmed.slice(-2)}`;
  }
  return "••••";
}
