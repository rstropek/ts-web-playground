import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import type { Database } from "@azure/cosmos";
import express from "express";
import { expect, it, vi } from "vitest";
import { getUserById } from "../data/users.js";
import { saveFile } from "../helpers/github.js";
import { csharpExercises } from "./exercises.js";
import { createCSharpRoutes } from "./routes.js";

vi.mock("../data/users.js", () => ({ getUserById: vi.fn() }));
vi.mock("../helpers/github.js", () => ({ saveFile: vi.fn() }));

const exercises = csharpExercises.flatMap((category) => category.exercises);

it.each(exercises)("finds the file of $title, with the same title", ({ title, yamlUrl }) => {
  const path = yamlUrl
    .replace("/playground/csharp/", "client/csharp/public/")
    .replace("https://raw.githubusercontent.com/rstropek/ts-web-playground/main/", "");
  expect(readFileSync(new URL(`../../../${path}`, import.meta.url), "utf-8")).toContain(`title: "${title}"`);
});

it("saves known exercises in the C# folder of the student's repository", async () => {
  vi.mocked(getUserById).mockResolvedValue({ repository: "repo-of-anna" } as Awaited<ReturnType<typeof getUserById>>);
  const app = express();
  app.use(express.json(), (req, _res, next) => {
    req.session = { userId: "anna" } as typeof req.session;
    next();
  });
  app.use("/csharp", createCSharpRoutes({} as Database, "pat"));
  const server = app.listen(0);

  try {
    const save = (title: string) => fetch(`http://localhost:${(server.address() as AddressInfo).port}/csharp/save`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, fileName: "Program.cs", content: "// code" }),
    });

    expect((await save("Unknown")).status).toBe(404);
    expect(saveFile).not.toHaveBeenCalled();

    expect((await save("Christmas Tree")).status).toBe(200);
    expect(saveFile).toHaveBeenCalledWith(
      "pat", process.env.GH_ORG, "repo-of-anna", "csharp/christmas_tree/Program.cs", "// code", "C#",
    );
  } finally {
    server.close();
  }
});
