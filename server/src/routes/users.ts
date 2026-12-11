import express from "express";
import { Database } from "@azure/cosmos";
import { getAllUsers, getUserById, regenerateUserTans, updateUser } from "../data/users.js";
import { Octokit } from "@octokit/rest";
import { createRepository } from "../helpers/github.js";
import { isAuthenticated } from "../helpers/authHelper.js";
import logger from "../helpers/logging.js";

export function createUserRoutes(cosmosDb: Database, ghPat: string, tanKey: Buffer): express.Router {
  const router = express.Router();

  router.get("/", async (req, res) => {
    const searchQuery = req.query.search?.toString();
    const users = await getAllUsers(cosmosDb, searchQuery);

    res.render("users", { layout: 'adminLayout.hbs', users, searchQuery });
  });

  router.get("/:userId", async (req, res) => {
    const userId = req.params.userId;
    const user = await getUserById(cosmosDb, userId);
    if (!user) {
      res.status(404).send();
      return;
    }

    res.render("user-details", { layout: 'adminLayout.hbs', user });
  });

  router.post("/action", async (req, res) => {
    const { action } = req.body;
    switch (action) {
      case "generateTans":
        const userIds: string[] = [];
        for (const cb in req.body) {
          if (cb.startsWith("select-") && req.body[cb] === "on") {
            userIds.push(cb.substring(7));
          }
        }

        const users = await regenerateUserTans(cosmosDb, tanKey, userIds);
        res.render("users-tans", { layout: 'tanLayout.hbs', users });
        break;
      default:
        res.status(400).send("Invalid action");
        break;
    }
  });

  router.post("/:userId", async (req, res) => {
    const userId = req.params.userId;
    const { 
      operation,
      firstName, 
      lastName, 
      accountName, 
      class: userClass,
      repository
    } = req.body;

    const user = await getUserById(cosmosDb, userId);
    if (!user) {
      res.status(404).send();
      return;
    }

    user.repository = repository;
    if (operation === "generate") {
      const repoName = await createRepository(ghPat, process.env.GH_ORG!);
      if (repoName) {
        user.repository = repoName;
      }
    }

    user.firstName = firstName;
    user.lastName = lastName;
    user.accountName = accountName;
    user.class = userClass;
    await updateUser(cosmosDb, user);

    if (operation === "generate") {
      res.redirect(`/users/${userId}`);
    } else {
      res.redirect("/users");
    }
  });

  return router;
}

export function createMeRoute(cosmosDb: Database): express.RequestHandler {
  return async(req: express.Request, res: express.Response) => {
    res.set("Cache-Control", "private, no-store");
    logger.info(req.session.firstName);
    if (!isAuthenticated(req.session) || req.session.userId === "~~anonymous~~") {
      res.status(403 /* Forbidden */)
        .send({
          userId: req.session.userId,
          firstName: req.session.firstName,
          lastName: req.session.lastName,
          accountName: req.session.accountName,
          isAdmin: req.session.isAdmin,
        });
      return;
    }

    const user = await getUserById(cosmosDb, req.session.userId!);
    if (!user) {
      res.status(404 /* Not Found */).send({ userId: req.session.userId });
      return;
    }

    res.send({
      userId: req.session.userId,
      firstName: req.session.firstName,
      repository: user.repository,
    });
  }
}
