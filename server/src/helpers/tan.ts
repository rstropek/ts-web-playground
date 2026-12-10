import crypto from "crypto";
import * as kv from "@azure/keyvault-secrets";
import logger from "./logging.js";

// TANs let students log in during exams on school computers without their Entra ID
// credentials. The TAN alone identifies the student, so it is stored as a keyed,
// deterministic hash (HMAC) that can be looked up directly. A salted hash like bcrypt
// would need the user name to find the record first.

// Avoids ambiguous characters like 0/O and 1/I.
export const TAN_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export const TAN_LENGTH = 8;

export function generateTan(): string {
  let tan = "";
  for (let i = 0; i < TAN_LENGTH; i++) {
    tan += TAN_ALPHABET.charAt(crypto.randomInt(TAN_ALPHABET.length));
  }

  return tan;
}

// Students type TANs by hand, so ignore case, spaces and dashes.
export function normalizeTan(input: string): string {
  return input.replace(/[\s-]/g, "").toUpperCase();
}

export function isWellFormedTan(tan: string): boolean {
  return tan.length === TAN_LENGTH && [...tan].every((c) => TAN_ALPHABET.includes(c));
}

export function deriveTanKey(secret: string): Buffer {
  // Domain-separated from the secret's other use (signing session cookies).
  return Buffer.from(crypto.hkdfSync("sha256", secret, "", "tsweb-tan-lookup", 32));
}

export function hashTan(tan: string, key: Buffer): string {
  return crypto.createHmac("sha256", key).update(normalizeTan(tan)).digest("hex");
}

// Reuses the session secret, so no extra Key Vault secret is needed. Rotating
// REDIS-SECRET invalidates TANs that have not been used yet.
export async function getTanKey(kvClient: kv.SecretClient): Promise<Buffer | undefined> {
  const secret = await kvClient.getSecret("REDIS-SECRET");
  if (!secret || !secret.value) {
    logger.error("Secret REDIS-SECRET not found in Key Vault");
    return;
  }

  return deriveTanKey(secret.value);
}

// Without a CAPTCHA, guessing TANs is limited server-side instead:
// - Every wrong TAN is answered only after a few seconds, which slows down humans
//   and naive scripts.
// - A delay alone does not stop parallel requests, so failed attempts are also
//   capped server-wide. This keeps a script at a few guesses per second at most
//   and stops it from causing Cosmos DB queries. It is global rather than per IP
//   because a whole class shares the school's IP address, and on Azure App Service
//   the client IP is only available from forwarded headers.
export const FAILED_TAN_DELAY_MIN_MS = 3000;
export const FAILED_TAN_DELAY_MAX_MS = 5000;

export function failedTanDelayMs(): number {
  return crypto.randomInt(FAILED_TAN_DELAY_MIN_MS, FAILED_TAN_DELAY_MAX_MS + 1);
}

export class TanAttemptLimiter {
  // Start times of attempts that are in flight or failed within the window.
  private attempts: number[] = [];

  constructor(
    private readonly maxAttempts: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  // Reserves an attempt before the TAN is checked, so parallel requests count too.
  // Returns undefined if the budget is used up, otherwise a handle for release().
  tryAcquire(): number | undefined {
    const now = this.now();
    this.attempts = this.attempts.filter((t) => now - t < this.windowMs);
    if (this.attempts.length >= this.maxAttempts) {
      return;
    }

    this.attempts.push(now);
    return now;
  }

  // Successful logins do not count against the budget, so a whole class can
  // log in at once.
  release(attempt: number): void {
    const index = this.attempts.indexOf(attempt);
    if (index >= 0) {
      this.attempts.splice(index, 1);
    }
  }
}
