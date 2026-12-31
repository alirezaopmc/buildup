import { createDecipheriv } from "node:crypto";

const ENCRYPTION_VERSION = "v1";
const ALGORITHM = "aes-256-gcm";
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
