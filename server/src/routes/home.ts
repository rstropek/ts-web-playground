import express from "express";
import { ensureAuthenticated, isAuthenticated } from "../helpers/authHelper.js";
import { Database } from "@azure/cosmos";
import { getAllExercises } from "../data/exercises.js";
import { ExerciseWithId } from "../data/model.js";

const tanErrorMessages: Record<string, string> = {
  wrong: "This TAN is not valid. Please check it and try again, or ask your teacher.",
  busy: "Too many failed login attempts. Please wait a minute and try again.",
};

async function create(cosmosDb: Database): Promise<express.Router> {
  const router = express.Router();

  router.get("/", (req, res) => {
    if (isAuthenticated(req.session)) {
      return res.redirect("/main");
    }

    // The page also removes the agent's key from the browser (see home.hbs).
    delete req.session.agentUserId;
    res.render("home", { layout: 'homeLayout.hbs', tanError: tanErrorMessages[String(req.query.tanError)] });
  });

  router.get("/main", ensureAuthenticated, async (req, res) => {
    const exercises = await getAllExercises(cosmosDb, true);

    const categories = new Set(exercises.map(exercise => exercise.category ?? "Uncategorized"));
    const groupedExercises: { category: string, exercises: ExerciseWithId[] }[] = [];
    for (const c of categories) {
      groupedExercises.push({ category: c, exercises: exercises.filter(e => e.category === c) });
    }

    res.render("main", {
      firstName: req.session.firstName,
      isAdmin: req.session.isAdmin,
      groupedExercises,
      isDevelopment: process.env.NODE_ENV === "development",
      playgroundPath: "/playground",
    });
  });

  return router;
}

export default create;
