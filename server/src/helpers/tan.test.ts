import { describe, expect, it } from "vitest";
import {
  deriveTanKey,
  FAILED_TAN_DELAY_MAX_MS,
  FAILED_TAN_DELAY_MIN_MS,
  failedTanDelayMs,
  generateTan,
  hashTan,
  isWellFormedTan,
  normalizeTan,
  TAN_ALPHABET,
  TAN_LENGTH,
  TanAttemptLimiter,
} from "./tan.js";

describe("TANs", () => {
  it("generates well-formed TANs from the unambiguous alphabet", () => {
    for (let i = 0; i < 100; i++) {
      const tan = generateTan();
      expect(tan).toHaveLength(TAN_LENGTH);
      expect([...tan].every((c) => TAN_ALPHABET.includes(c))).toBe(true);
      expect(isWellFormedTan(tan)).toBe(true);
    }
  });

  it("normalizes what students type", () => {
    expect(normalizeTan(" ab3d-ef7h ")).toBe("AB3DEF7H");
    expect(normalizeTan("ab3d ef7h")).toBe("AB3DEF7H");
  });

  it("rejects malformed input", () => {
    expect(isWellFormedTan("AB3DEF7")).toBe(false);
    expect(isWellFormedTan("AB3DEF7H9")).toBe(false);
    expect(isWellFormedTan("AB3DEF0H")).toBe(false);
    expect(isWellFormedTan("")).toBe(false);
  });

  it("hashes deterministically, ignoring case and spacing", () => {
    const key = deriveTanKey("session-secret");
    expect(hashTan("AB3DEF7H", key)).toBe(hashTan(" ab3d-ef7h", key));
    expect(hashTan("AB3DEF7H", key)).not.toBe(hashTan("AB3DEF7J", key));
  });

  it("depends on the key", () => {
    expect(hashTan("AB3DEF7H", deriveTanKey("one"))).not.toBe(hashTan("AB3DEF7H", deriveTanKey("two")));
  });
});

describe("failed TAN delay", () => {
  it("stays between 3 and 5 seconds", () => {
    for (let i = 0; i < 100; i++) {
      const delay = failedTanDelayMs();
      expect(delay).toBeGreaterThanOrEqual(FAILED_TAN_DELAY_MIN_MS);
      expect(delay).toBeLessThanOrEqual(FAILED_TAN_DELAY_MAX_MS);
    }
  });
});

describe("TAN attempt limiter", () => {
  it("blocks once the budget is used up within the window", () => {
    let now = 1000;
    const limiter = new TanAttemptLimiter(3, 60_000, () => now);
    expect(limiter.tryAcquire()).toBeDefined();
    expect(limiter.tryAcquire()).toBeDefined();
    expect(limiter.tryAcquire()).toBeDefined();
    expect(limiter.tryAcquire()).toBeUndefined();

    now += 59_999;
    expect(limiter.tryAcquire()).toBeUndefined();

    now += 1;
    expect(limiter.tryAcquire()).toBeDefined();
  });

  it("does not count released (successful) attempts", () => {
    const limiter = new TanAttemptLimiter(2, 60_000, () => 1000);
    for (let i = 0; i < 10; i++) {
      const attempt = limiter.tryAcquire();
      expect(attempt).toBeDefined();
      limiter.release(attempt!);
    }

    expect(limiter.tryAcquire()).toBeDefined();
    expect(limiter.tryAcquire()).toBeDefined();
    expect(limiter.tryAcquire()).toBeUndefined();
  });
});
