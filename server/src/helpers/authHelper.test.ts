import { describe, expect, it } from "vitest";
import { isPlaygroundPath } from "./authHelper.js";

describe("isPlaygroundPath", () => {
  it.each(["/playground", "/playground/", "/playground?exerciseUrl=x", "/playground/?exerciseUrl=x"])("accepts %s", (path) => {
    expect(isPlaygroundPath(path)).toBe(true);
  });

  it.each(["https://evil.example", "//evil.example/playground/", "/playgroundevil", "/admin", "", undefined, ["/playground"]])(
    "rejects %j",
    (path) => {
      expect(isPlaygroundPath(path)).toBe(false);
    },
  );
});
