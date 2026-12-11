import express from "express";
import { Database } from "@azure/cosmos";
import { getAllExercises } from "../data/exercises.js";
import { getAllUsers } from "../data/users.js";

export function createAdminRoutes(cosmosDb: Database): express.Router {
  const router = express.Router();

  router.get("/", (_req, res) => {
    res.redirect("/admin/users");
  });

  router.get("/users", async (req, res) => {
    const searchQuery = req.query.search?.toString().trim();
    const users = await getAllUsers(cosmosDb, searchQuery);
    res.render("users", { layout: "adminLayout.hbs", usersTab: true, users, searchQuery });
  });

  router.get("/exercises", async (req, res) => {
    const searchQuery = req.query.search?.toString().trim();
    const exercises = await getAllExercises(cosmosDb, searchQuery);
    res.render("exercises", { layout: "adminLayout.hbs", exercisesTab: true, exercises, searchQuery });
  });

  return router;
}

export function redirectToAdminTab(tab: "users" | "exercises"): express.RequestHandler {
  return (req, res) => {
    const search = req.query.search?.toString();
    const query = search === undefined ? "" : `?${new URLSearchParams({ search })}`;
    res.redirect(`/admin/${tab}${query}`);
  };
}
