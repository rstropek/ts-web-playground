import express from "express";
import logger from "../helpers/logging.js";
import { getNoveduOrigin } from "./config.js";
import type { GetNoveduToken } from "./token.js";

export const NOVEDU_ACTIVITIES_PATH = "/api/novedu-activities";

const REQUEST_TIMEOUT_MS = 15_000;

type Failure = "login-needed" | "key-only" | "no-novedu-account" | "not-found" | "unavailable";
type NoveduAnswer = { status: "ready"; body: unknown } | { status: Failure };

export interface NoveduActivitiesRouterOptions {
  getToken: GetNoveduToken;
  fetch?: typeof globalThis.fetch;
}

/**
 * Lets students who are logged in with the school account choose a Novedu activity
 * instead of pasting an API key. Like the key check, every outcome is a 200 with a
 * status that tells the Agent tab what to show.
 *
 * Needs the session. Mount it before the global body parsers: it only reads JSON, so
 * a form on another website cannot request a key in a student's name.
 */
export function createNoveduActivitiesRouter(options: NoveduActivitiesRouterOptions): express.Router {
  const router = express.Router();
  const fetch = options.fetch ?? globalThis.fetch;

  router.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  // Never hands out keys: the browser gets only the one for the chosen activity.
  router.get("/", async (req, res) => {
    const answer = await askNovedu(req);
    if (answer.status !== "ready") {
      res.json(answer);
      return;
    }
    if (!Array.isArray(answer.body)) {
      res.json({ status: "unavailable" });
      return;
    }
    res.json({
      status: "ready",
      activities: answer.body.map(({ code, title }) => ({ code, title })),
    });
  });

  // For a listed activity Novedu returns the existing key. For a new code it creates
  // one, and from then on the teacher sees the student's name.
  router.post("/", express.json({ limit: "1kb" }), async (req, res) => {
    const code: unknown = req.body?.code;
    if (typeof code !== "string") {
      res.status(400).json({ error: "An activity code is required." });
      return;
    }

    const answer = await askNovedu(req, code);
    if (answer.status !== "ready") {
      res.json(answer);
      return;
    }
    const { apiKey, title } = (answer.body ?? {}) as { apiKey?: unknown; title?: unknown };
    res.json(typeof apiKey === "string" ? { status: "ready", apiKey, title } : { status: "unavailable" });
  });

  // "Logout Agent". A school login to the playground is not affected.
  router.delete("/", (req, res) => {
    delete req.session.agentUserId;
    res.status(204).end();
  });

  async function askNovedu(req: express.Request, code?: string): Promise<NoveduAnswer> {
    const { loginMethod } = req.session;
    // A TAN login carries the same user ID as the student's school login, but it is
    // no proof of the school account.
    if (loginMethod === "tan") return { status: "key-only" };
    const userId = loginMethod === "school" ? req.session.userId : req.session.agentUserId;
    if (!userId) return { status: "login-needed" };

    try {
      const token = await options.getToken(userId);
      if (!token) return { status: "login-needed" };

      const response = await fetch(`${getNoveduOrigin()}/api/coding/activities`, {
        method: code === undefined ? "GET" : "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        ...(code === undefined ? {} : { body: JSON.stringify({ code }) }),
        redirect: "error",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (response.ok) return { status: "ready", body: await response.json() };

      switch (response.status) {
        case 401:
          logger.warn("Novedu did not accept the playground's token");
          return { status: "login-needed" };
        case 403:
          return { status: "no-novedu-account" };
        case 404:
          if (code !== undefined) return { status: "not-found" };
      }
      logger.warn({ status: response.status }, "Novedu could not answer the activities request");
    } catch (error) {
      // Only the name: messages of auth and network errors can carry request details.
      logger.warn({ error: error instanceof Error ? error.name : typeof error }, "Could not reach Novedu or Entra");
    }
    return { status: "unavailable" };
  }

  return router;
}
