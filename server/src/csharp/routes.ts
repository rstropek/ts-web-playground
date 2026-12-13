import express from "express";
import { Database } from "@azure/cosmos";
import { getUserById } from "../data/users.js";
import { ensureAuthenticated, ensureAuthenticatedWithoutRedirect } from "../helpers/authHelper.js";
import { saveFile } from "../helpers/github.js";
import { titleToFolder } from "../routes/github.js";
import { csharpExercises } from "./exercises.js";

/** The C# counterparts of /main and /github/exercise/save. */
export function createCSharpRoutes(cosmosDb: Database, ghPat: string): express.Router {
  const router = express.Router();

  router.get("/", ensureAuthenticated, (req, res) => {
    res.render("main", {
      title: "C# Exercises",
      isAdmin: req.session.isAdmin,
      groupedExercises: csharpExercises,
      isDevelopment: process.env.NODE_ENV === "development",
      playgroundPath: "/playground/csharp/",
      progressKey: "ts-web-playground.csharp-progress.v1",
    });
  });

  router.post("/save", ensureAuthenticatedWithoutRedirect, async (req, res) => {
    const { title, fileName, content } = req.body;

    if (!csharpExercises.some(({ exercises }) => exercises.some((exercise) => exercise.title === title))) {
      res.status(404).send("Exercise not found");
      return;
    }

    const user = await getUserById(cosmosDb, req.session.userId!);
    if (!user?.repository) {
      res.status(404).send("No repository found for user");
      return;
    }

    // TypeScript exercises can have the same title, so C# has its own folder.
    const path = `csharp/${titleToFolder(title)}/${fileName}`;
    await saveFile(ghPat, process.env.GH_ORG!, user.repository, path, content, "C#");
    res.sendStatus(200);
  });

  return router;
}
