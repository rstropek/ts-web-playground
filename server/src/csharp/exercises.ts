// The exercises of the C# prototype. They are part of the source code instead of
// the database, so that the prototype can be removed without leaving a trace there.

const REPOSITORY = "https://raw.githubusercontent.com/rstropek/ts-web-playground/main/exercises_cs";

export type CSharpExercise = {
  /** Identifies the exercise in the progress that the browser stores. */
  id: string;
  /** Must match the title in the YAML file, otherwise saving to GitHub does not work. */
  title: string;
  yamlUrl: string;
};

export const csharpExercises: { category: string, exercises: CSharpExercise[] }[] = [
  {
    category: "Playground",
    exercises: [
      { id: "empty", title: "Empty C# Playground", yamlUrl: "/playground/csharp/samples/empty.yaml" },
    ],
  },
  {
    category: "Loops",
    exercises: [
      { id: "christmas-tree", title: "Christmas Tree", yamlUrl: `${REPOSITORY}/0050-Loops/christmas-tree.yaml` },
      { id: "guess-the-number", title: "Guess the Number", yamlUrl: `${REPOSITORY}/0050-Loops/guess-the-number.yaml` },
    ],
  },
  {
    category: "Strings",
    exercises: [
      { id: "secret-messages", title: "Secret Messages", yamlUrl: `${REPOSITORY}/0060-Strings/secret-messages.yaml` },
    ],
  },
  {
    category: "Methods",
    exercises: [
      { id: "credit-card-checker", title: "Credit Card Checker", yamlUrl: `${REPOSITORY}/0070-Methods/credit-card-checker.yaml` },
    ],
  },
  {
    category: "Records",
    exercises: [
      { id: "grades", title: "Grades", yamlUrl: `${REPOSITORY}/0110-Records/grades.yaml` },
    ],
  },
];
