import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { Injectable } from "@nestjs/common";

const SCRYPT_N = 16_384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const SALT_BYTES = 16;
const DUMMY_SALT = randomBytes(SALT_BYTES).toString("hex");

function deriveScrypt(
  password: string,
  salt: string,
  n: number,
  r: number,
  p: number,
  keylen: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      Buffer.from(salt, "hex"),
      keylen,
      { N: n, r, p, maxmem: 64 * 1024 * 1024 },
      (err, derivedKey) => {
        if (err) {
          reject(err);
          return;
        }
        resolve(derivedKey);
      },
    );
  });
}

@Injectable()
export class PasswordService {
  async hash(password: string): Promise<string> {
    const salt = randomBytes(SALT_BYTES).toString("hex");
    const derivedKey = await deriveScrypt(
      password,
      salt,
      SCRYPT_N,
      SCRYPT_R,
      SCRYPT_P,
      SCRYPT_KEYLEN,
    );
    return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derivedKey.toString("hex")}`;
  }

  async verify(password: string, storedHash: string): Promise<boolean> {
    const parts = storedHash.split("$");
    if (parts.length !== 6 || parts[0] !== "scrypt") {
      return false;
    }

    const [, nStr, rStr, pStr, salt, hashHex] = parts;
    if (!nStr || !rStr || !pStr || !salt || !hashHex) {
      return false;
    }

    const n = Number.parseInt(nStr, 10);
    const r = Number.parseInt(rStr, 10);
    const p = Number.parseInt(pStr, 10);

    if (!Number.isFinite(n) || !Number.isFinite(r) || !Number.isFinite(p)) {
      return false;
    }

    const expected = Buffer.from(hashHex, "hex");
    if (expected.length === 0) {
      return false;
    }

    try {
      const actual = await deriveScrypt(
        password,
        salt,
        n,
        r,
        p,
        expected.length,
      );
      if (actual.length !== expected.length) {
        return false;
      }
      return timingSafeEqual(actual, expected);
    } catch {
      return false;
    }
  }

  /**
   * Constant-work check used when a username does not exist on login
   * to mitigate timing-based username enumeration.
   */
  async verifyDummy(password: string): Promise<void> {
    await deriveScrypt(
      password,
      DUMMY_SALT,
      SCRYPT_N,
      SCRYPT_R,
      SCRYPT_P,
      SCRYPT_KEYLEN,
    );
  }

  sha256(value: string): string {
    return createHash("sha256").update(value).digest("hex");
  }
}
