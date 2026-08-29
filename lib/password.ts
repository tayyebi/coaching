/**
 * Password hashing, on `node:crypto` alone.
 *
 * bcrypt and argon2 are native modules: they would need a build toolchain in the Alpine
 * image and a rebuild on every Node bump. scrypt is memory-hard, ships with Node, and the
 * parameters below are the ones the Node docs recommend for interactive logins.
 *
 * The stored format carries its own parameters — `scrypt$N$r$p$salt$hash`, base64 — so the
 * cost can be raised later without invalidating hashes already in the database.
 */

import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";
import { promisify } from "node:util";

// The four-argument overload of `scrypt` is the one that takes options; `promisify`'s own
// inference picks the three-argument one, so the signature is spelled out here.
const scryptAsync = promisify<string, Buffer, number, ScryptOptions, Buffer>(scrypt);

const N = 16384;
const r = 8;
const p = 1;
const KEY_LENGTH = 64;

/** Rejected before hashing, so a too-short password never reaches the database. */
export const MIN_PASSWORD_LENGTH = 10;

export async function hashPassword(password: string): Promise<string> {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, KEY_LENGTH, { N, r, p, maxmem: 256 * N * r });
  return ["scrypt", N, r, p, salt.toString("base64"), key.toString("base64")].join("$");
}

/**
 * Constant-time by way of `timingSafeEqual`. Returns false rather than throwing on a
 * malformed or unknown-algorithm hash: a corrupt row must not become a 500 on the sign-in
 * page, and it must not become a successful login either.
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;

  const [, rawN, rawR, rawP, rawSalt, rawHash] = parts;
  const params = { N: Number(rawN), r: Number(rawR), p: Number(rawP) };
  if (!Number.isInteger(params.N) || !Number.isInteger(params.r) || !Number.isInteger(params.p)) {
    return false;
  }

  const expected = Buffer.from(rawHash, "base64");
  if (expected.length === 0) return false;

  try {
    const actual = await scryptAsync(password, Buffer.from(rawSalt, "base64"), expected.length, {
      ...params,
      // scrypt's default cap is below what N=16384 needs; raise it in step with the cost.
      maxmem: 256 * params.N * params.r,
    });
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
