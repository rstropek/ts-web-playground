import express from "express";
import type { SessionData } from "express-session";
import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createNoveduActivitiesRouter, NOVEDU_ACTIVITIES_PATH } from "./activities.js";

vi.mock("../helpers/logging.js", () => ({ default: { warn: vi.fn() } }));

const school = { loginMethod: "school", userId: "oid.tenant" } as const;
const arrays = { code: "cs-arrays", title: "Arrays", apiKey: "nvk-secret", contextWindow: 1, maxTokens: 1 };
const servers: Server[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
});

describe("Novedu activities route", () => {
  it("lists activities without handing out their keys", async () => {
    const { url, novedu, getToken } = await startApp(school, Response.json([arrays]));

    const response = await fetch(url);
    const body = await response.text();

    expect(JSON.parse(body)).toEqual({ status: "ready", activities: [{ code: "cs-arrays", title: "Arrays" }] });
    expect(body).not.toContain("nvk-secret");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(getToken).toHaveBeenCalledWith("oid.tenant");
    expect(novedu).toHaveBeenCalledWith("https://app.novedu.at/api/coding/activities", expect.objectContaining({
      method: "GET",
      headers: expect.objectContaining({ Authorization: "Bearer entra-token" }),
    }));
  });

  it("returns the key and title of the chosen activity", async () => {
    const { url, novedu } = await startApp(school, Response.json(arrays));

    expect(await choose(url)).toEqual({ status: "ready", apiKey: "nvk-secret", title: "Arrays" });
    expect(novedu).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ code: "cs-arrays" }),
    }));
  });

  // A TAN session carries the user ID of the school login.
  it.each([
    [{ loginMethod: "tan", userId: "oid.tenant" }, "key-only"],
    [{ loginMethod: "tan", userId: "oid.tenant", agentUserId: "oid.tenant" }, "key-only"],
    [{ loginMethod: "anonymous", userId: "~~anonymous~~" }, "login-needed"],
    [{ userId: "oid.tenant" }, "login-needed"],
    [{}, "login-needed"],
  ] as [Partial<SessionData>, string][])("asks for no token with session %j", async (session, status) => {
    const { url, novedu, getToken } = await startApp(session, Response.json([arrays]));

    expect(await (await fetch(url)).json()).toEqual({ status });
    expect(await choose(url)).toEqual({ status });
    expect(getToken).not.toHaveBeenCalled();
    expect(novedu).not.toHaveBeenCalled();
  });

  it("uses a login that is only for the agent until the agent is logged out", async () => {
    const session: Partial<SessionData> = { loginMethod: "anonymous", userId: "~~anonymous~~", agentUserId: "oid.agent" };
    const { url, getToken } = await startApp(session, Response.json([arrays]));

    expect(await (await fetch(url)).json()).toMatchObject({ status: "ready" });
    expect(getToken).toHaveBeenCalledWith("oid.agent");

    await fetch(url, { method: "DELETE" });
    expect(await (await fetch(url)).json()).toEqual({ status: "login-needed" });
    expect(session.userId).toBe("~~anonymous~~");
  });

  it("asks for a new login when Entra gives no token", async () => {
    const { url, novedu } = await startApp(school, Response.json([arrays]), undefined);

    expect(await (await fetch(url)).json()).toEqual({ status: "login-needed" });
    expect(novedu).not.toHaveBeenCalled();
  });

  it.each([
    [401, "login-needed"],
    [403, "no-novedu-account"],
    [404, "not-found"],
    [503, "unavailable"],
  ])("maps Novedu's %i to %s", async (upstream, expected) => {
    const { url } = await startApp(school, Response.json({ message: "no" }, { status: upstream }));
    expect(await choose(url)).toEqual({ status: expected });
  });

  it("reports an unreachable Novedu", async () => {
    const { url } = await startApp(school, new TypeError("fetch failed"));
    expect(await (await fetch(url)).json()).toEqual({ status: "unavailable" });
  });

  it("ignores a form post from another website", async () => {
    const { url, novedu } = await startApp(school, Response.json(arrays));

    const response = await fetch(url, { method: "POST", body: new URLSearchParams({ code: "cs-arrays" }) });

    expect(response.status).toBe(400);
    expect(novedu).not.toHaveBeenCalled();
  });
});

async function choose(url: string) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: "cs-arrays" }),
  });
  return response.json();
}

async function startApp(session: Partial<SessionData>, answer: Response | Error, ...token: [undefined?]) {
  const novedu = vi.fn(async () => {
    if (answer instanceof Error) throw answer;
    return answer.clone();
  });
  const getToken = vi.fn(async () => (token.length ? undefined : "entra-token"));
  const app = express();
  app.use((req, _res, next) => {
    req.session = session as typeof req.session;
    next();
  });
  app.use(NOVEDU_ACTIVITIES_PATH, createNoveduActivitiesRouter({ getToken, fetch: novedu }));

  const server = createServer(app);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No port");
  return { url: `http://127.0.0.1:${address.port}${NOVEDU_ACTIVITIES_PATH}`, novedu, getToken };
}
