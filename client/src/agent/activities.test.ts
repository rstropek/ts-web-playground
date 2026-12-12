import { afterEach, describe, expect, it, vi } from "vitest";
import { loadActivities, parseActivityCode } from "./activities";

describe("parseActivityCode", () => {
  it.each([
    ["cs-arrays", "cs-arrays"],
    ["  CS-Arrays ", "cs-arrays"],
    ["https://app.novedu.at/cs-arrays", "cs-arrays"],
    ["https://app.novedu.at/cs-arrays/?from=mail", "cs-arrays"],
  ])("reads %j", (input, code) => {
    expect(parseActivityCode(input)).toBe(code);
  });

  it.each(["", "two words", "a".repeat(33), "https://example.com/cs-arrays", "https://novedu.at.example.com/x", "https://app.novedu.at/codes/x"])(
    "rejects %j",
    (input) => {
      expect(parseActivityCode(input)).toBeUndefined();
    },
  );
});

describe("loadActivities", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ["the index page of the standalone client", new Response("<!doctype html>", { headers: { "Content-Type": "text/html" } }), "key-only"],
    ["a failing server", new Response(null, { status: 500 }), "unavailable"],
    ["the server's answer", Response.json({ status: "login-needed" }), "login-needed"],
  ])("understands %s", async (_label, response, status) => {
    vi.stubGlobal("fetch", async () => response);
    expect(await loadActivities()).toEqual({ status });
  });

  it("survives a lost connection", async () => {
    vi.stubGlobal("fetch", async () => { throw new TypeError("offline"); });
    expect(await loadActivities()).toEqual({ status: "unavailable" });
  });
});
